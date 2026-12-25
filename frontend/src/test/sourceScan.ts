import { join, relative } from 'node:path'
import ts from 'typescript'

// What the scans of the page's requests share (`readScan.ts`, `writeScan.ts`): they follow names with
// the TypeScript checker, not text, so an import under another name, a function handed on and a module
// loaded later are all found.

/** `api/client.ts`: how a request is sent, reads and writes alike. Its users are judged by the method they name. */
export const TRANSPORT = new Set(['send', 'request', 'currentCsrfToken'])
export const CLIENT = 'api/client.ts'

export type Owner = ts.Declaration & { name: ts.Identifier }

/** The function, constant or class at the top of the file that holds the node. */
export function ownerOf(node: ts.Node): Owner | null {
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
export function methodsOf(argument: ts.Expression, checker: ts.TypeChecker): string[] | null {
  if (ts.isStringLiteral(argument)) return METHODS.has(argument.text) ? [argument.text] : null
  const declared = checker.getSymbolAtLocation(argument)?.valueDeclaration
  if (declared === undefined || !ts.isParameter(declared) || declared.type === undefined) return null
  const parts = ts.isUnionTypeNode(declared.type) ? [...declared.type.types] : [declared.type]
  const texts = parts.map((part) => (ts.isLiteralTypeNode(part) && ts.isStringLiteral(part.literal) ? part.literal.text : null))
  return texts.every((text) => text !== null && METHODS.has(text)) ? (texts as string[]) : null
}

/** One use of a name. `of` is `request`, a way in of the browser, or a function of our own. */
export interface Use {
  of: ts.Symbol | string
  in: Owner | null
  file: string
  node: ts.Identifier
}

export interface Follow {
  /** Names of the browser that start something by themselves. */
  raw: ReadonlySet<string>
  /** Whether this use of a name does not count, whatever the name can do. */
  skip: (use: ts.Identifier, checker: ts.TypeChecker) => boolean
}

export interface Followed {
  uses: Use[]
  /** Every function that starts one of the uses, by itself or through another; a component is where that ends. */
  reached: ReadonlySet<ts.Symbol>
  /** The same for some of the first uses only. */
  reachedFrom: (starts: (use: Use) => boolean) => ReadonlySet<ts.Symbol>
  fileOf: (node: ts.Node) => string
  symbolOf: (owner: Owner) => ts.Symbol | undefined
}

export function follow(program: ts.Program, root: string, { raw, skip }: Follow): Followed {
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

  const uses: Use[] = []
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && !isName(node)) {
      const symbol = target(node)
      const file = fileOf(node)
      const owner = ownerOf(node)
      const inTransport = file === CLIENT && owner !== null && TRANSPORT.has(owner.name.text)
      if (!inTransport && !skip(node, checker)) {
        if (symbol !== undefined && ours(symbol)) {
          const at = symbol.declarations?.[0]
          const isRequest = at !== undefined && fileOf(at) === CLIENT && symbol.name === 'request'
          uses.push({ of: isRequest ? 'request' : symbol, in: owner, file, node })
        } else if (raw.has(node.text)) uses.push({ of: node.text, in: owner, file, node })
      }
    }
    ts.forEachChild(node, visit)
  }
  sources.forEach(visit)

  const symbolOf = (owner: Owner) => checker.getSymbolAtLocation(owner.name)
  const reachedFrom = (starts: (use: Use) => boolean) => {
    const reached = new Set<ts.Symbol>()
    for (let before = -1; before !== reached.size; ) {
      before = reached.size
      for (const use of uses) {
        const goes = typeof use.of === 'string' ? starts(use) : reached.has(use.of)
        if (use.in === null || !goes || isComponent(use.file, use.in.name.text)) continue
        const symbol = symbolOf(use.in)
        if (symbol !== undefined) reached.add(symbol)
      }
    }
    return reached
  }
  return { uses, reached: reachedFrom(() => true), reachedFrom, fileOf, symbolOf }
}

/** `<file> <function>: <what it uses>` for each use outside `api/`; a second one in the same function ends in ` (2)`. */
export function sitesOf(uses: readonly Use[]): { site: string; use: Use }[] {
  const seen = new Map<string, number>()
  return uses
    .filter((use) => !use.file.startsWith('api/'))
    .map((use) => {
      const site = `${use.file} ${use.in?.name.text ?? '(top)'}: ${typeof use.of === 'string' ? use.of : use.of.name}`
      const nth = (seen.get(site) ?? 0) + 1
      seen.set(site, nth)
      return { site: nth === 1 ? site : `${site} (${String(nth)})`, use }
    })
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
export function programOf(root: string): ts.Program {
  const files = ts.sys
    .readDirectory(root, ['.ts', '.tsx'])
    .filter((file) => SHIPPED(relative(root, file).replaceAll('\\', '/')))
  return ts.createProgram(files, OPTIONS)
}

/** The same over sources given as text, by their path in `src/`. */
export function programOfText(sources: Record<string, string>, root: string): ts.Program {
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
  return ts.createProgram([...files.keys()], OPTIONS, host)
}
