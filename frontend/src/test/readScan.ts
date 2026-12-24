import { join, relative } from 'node:path'
import ts from 'typescript'

// Finds every place in the page that reads from the server (#1649), so that `readSites.ts` cannot
// miss one. It follows names with the TypeScript checker, not text: an import under another name, a
// function handed on (`useRead(getIdentities)`) and a lazily imported module are all found.
//
// A function *reads* when it calls the browser's own `fetch` (or another way in, `RAW`), sends a `GET`
// through `request`, or uses a function that reads. A component is where that ends: it shows the
// result. Every use of a reading function outside `api/` is a site, so a hook that reads is a site
// and so is each place that uses the hook: that is where a failure gets lost.

const RAW = new Set(['fetch', 'EventSource', 'WebSocket', 'XMLHttpRequest', 'sendBeacon'])

/** `api/client.ts`: how a request is sent, writes too. Its users are judged by the method they name. */
const TRANSPORT = new Set(['send', 'request', 'currentCsrfToken'])
const CLIENT = 'api/client.ts'

export interface Scan {
  /** `<file> <function>: <what it uses>`; a second use in the same function ends in ` (2)`, and so on. */
  sites: string[]
  /** Reading functions in `api/` that catch something: a failure may leave them as an answer. */
  catching: string[]
  /** Requests in `api/` that do not go through `request`, so nothing gives them a deadline by itself. */
  raw: string[]
}

type Owner = ts.Declaration & { name: ts.Identifier }

/** The function, constant or class at the top of the file that holds the node. */
function ownerOf(node: ts.Node): Owner | null {
  let owner: Owner | null = null
  for (let at: ts.Node = node; !ts.isSourceFile(at); at = at.parent) {
    if (!ts.isFunctionDeclaration(at) && !ts.isVariableDeclaration(at) && !ts.isClassDeclaration(at)) continue
    if (at.name !== undefined && ts.isIdentifier(at.name)) owner = at as Owner
  }
  return owner
}

function isName(node: ts.Identifier): boolean {
  const { parent } = node
  if (ts.isImportSpecifier(parent) || ts.isImportClause(parent) || ts.isNamespaceImport(parent)) return true
  if (ts.isExportSpecifier(parent) || ts.isTypeQueryNode(parent)) return true
  return (ts.isFunctionDeclaration(parent) || ts.isVariableDeclaration(parent)) && parent.name === node
}

const isComponent = (file: string, name: string) => file.endsWith('.tsx') && /^[A-Z][A-Za-z0-9]*[a-z]/.test(name)

const METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'])

/** The methods a first argument can be: its own text, or its parameter's type (`'POST' | 'DELETE'`); null when unseen. */
function methodsOf(argument: ts.Expression, checker: ts.TypeChecker): string[] | null {
  if (ts.isStringLiteral(argument)) return METHODS.has(argument.text) ? [argument.text] : null
  const declared = checker.getSymbolAtLocation(argument)?.valueDeclaration
  if (declared === undefined || !ts.isParameter(declared) || declared.type === undefined) return null
  const parts = ts.isUnionTypeNode(declared.type) ? [...declared.type.types] : [declared.type]
  const texts = parts.map((part) => (ts.isLiteralTypeNode(part) && ts.isStringLiteral(part.literal) ? part.literal.text : null))
  return texts.every((text) => text !== null && METHODS.has(text)) ? (texts as string[]) : null
}

/** A call that names its method, and never `GET`: a write, whatever else the function it calls can do. */
function writes(use: ts.Identifier, checker: ts.TypeChecker): boolean {
  const call = use.parent
  if (!ts.isCallExpression(call) || call.expression !== use) return false
  const [method] = call.arguments
  const methods = method === undefined ? null : methodsOf(method, checker)
  return methods !== null && !methods.includes('GET')
}

export function scanReads(program: ts.Program, root: string): Scan {
  const checker = program.getTypeChecker()
  const fileOf = (node: ts.Node) => relative(root, node.getSourceFile().fileName).replaceAll('\\', '/')
  const sources = program.getSourceFiles().filter((file) => !fileOf(file).startsWith('..') && !file.isDeclarationFile)
  const own = new Set(sources)

  const target = (id: ts.Identifier): ts.Symbol | undefined => {
    const found = ts.isShorthandPropertyAssignment(id.parent)
      ? checker.getShorthandAssignmentValueSymbol(id.parent)
      : checker.getSymbolAtLocation(id)
    return found !== undefined && found.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(found) : found
  }
  const ours = (symbol: ts.Symbol | undefined) => symbol?.declarations?.some((d) => own.has(d.getSourceFile())) === true

  interface Use {
    of: ts.Symbol | string
    in: Owner | null
    file: string
  }
  const uses: Use[] = []
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && !isName(node)) {
      const symbol = target(node)
      const file = fileOf(node)
      const owner = ownerOf(node)
      const inTransport = file === CLIENT && owner !== null && TRANSPORT.has(owner.name.text)
      if (!inTransport && !writes(node, checker)) {
        if (symbol !== undefined && ours(symbol)) {
          const at = symbol.declarations?.[0]
          const isRequest = at !== undefined && fileOf(at) === CLIENT && symbol.name === 'request'
          uses.push({ of: isRequest ? 'request' : symbol, in: owner, file })
        } else if (RAW.has(node.text)) uses.push({ of: node.text, in: owner, file })
      }
    }
    ts.forEachChild(node, visit)
  }
  sources.forEach(visit)

  const reading = new Set<ts.Symbol>()
  const reads = (use: Use) => typeof use.of === 'string' || reading.has(use.of)
  for (let before = -1; before !== reading.size; ) {
    before = reading.size
    for (const use of uses) {
      if (use.in === null || !reads(use) || isComponent(use.file, use.in.name.text)) continue
      const symbol = checker.getSymbolAtLocation(use.in.name)
      if (symbol !== undefined) reading.add(symbol)
    }
  }

  const seen = new Map<string, number>()
  const sites = uses
    .filter((use) => reads(use) && !use.file.startsWith('api/'))
    .map((use) => {
      const name = typeof use.of === 'string' ? use.of : use.of.name
      const site = `${use.file} ${use.in?.name.text ?? '(top)'}: ${name}`
      const nth = (seen.get(site) ?? 0) + 1
      seen.set(site, nth)
      return nth === 1 ? site : `${site} (${String(nth)})`
    })
  const catches = (node: ts.Node): boolean =>
    ts.isCatchClause(node) ||
    (ts.isPropertyAccessExpression(node) && node.name.text === 'catch') ||
    (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'then' && node.arguments.length > 1) ||
    ts.forEachChild(node, catches) === true
  const catching = [...reading]
    .flatMap((symbol) => symbol.declarations ?? [])
    .filter((d) => fileOf(d).startsWith('api/') && fileOf(d) !== CLIENT && catches(d))
    .map((d) => `${fileOf(d)} ${(d as Owner).name.text}`)
  const raw = uses.flatMap(({ of, in: owner, file }) =>
    typeof of === 'string' && of !== 'request' && file.startsWith('api/') ? [`${file} ${owner?.name.text ?? '(top)'}: ${of}`] : [],
  )
  return { sites: sites.sort(), catching: catching.sort(), raw: raw.sort() }
}

const OPTIONS: ts.CompilerOptions = {
  jsx: ts.JsxEmit.ReactJSX,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  target: ts.ScriptTarget.ES2023,
  allowImportingTsExtensions: true,
  noEmit: true,
  lib: ['lib.es2023.d.ts'], // for `Promise`, so a module loaded later is followed; nothing is type-checked
  types: [],
}

const SHIPPED = (file: string) => !/\.test\.tsx?$|\.d\.ts$/.test(file) && !/^(test|prerender)\//.test(file)

/** What runs in the browser: `src/` without its tests and the build-time prerender. */
export function scanSource(root: string): Scan {
  const files = ts.sys
    .readDirectory(root, ['.ts', '.tsx'])
    .filter((file) => SHIPPED(relative(root, file).replaceAll('\\', '/')))
  return scanReads(ts.createProgram(files, OPTIONS), root)
}

/** The same scan over sources given as text, by their path in `src/`. */
export function scanText(sources: Record<string, string>): Scan {
  const root = '/scan'
  const files = new Map(Object.entries(sources).map(([file, text]) => [join(root, file).replaceAll('\\', '/'), text]))
  const host = ts.createCompilerHost(OPTIONS)
  const library = host.getSourceFile.bind(host)
  host.getSourceFile = (name, version) => {
    const text = files.get(name)
    return text === undefined ? library(name, version) : ts.createSourceFile(name, text, version)
  }
  host.fileExists = (name) => files.has(name)
  host.readFile = (name) => files.get(name) ?? ts.sys.readFile(name)
  host.directoryExists = undefined
  return scanReads(ts.createProgram([...files.keys()], OPTIONS, host), root)
}
