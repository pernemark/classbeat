import ts from 'typescript'
import { CLIENT, follow, methodsOf, programOf, programOfText, sitesOf, type Owner } from './sourceScan'

// Finds every place in the page that reads from the server (#1649), so that `readSites.ts` cannot
// miss one: an import under another name, a function handed on (`useRead(getIdentities)`) and a lazily
// imported module are all found (`sourceScan.ts`).
//
// A function *reads* when it calls the browser's own `fetch` (or another way in, `RAW`), sends a `GET`
// through `request`, or uses a function that reads. A component is where that ends: it shows the
// result. Every use of a reading function outside `api/` is a site, so a hook that reads is a site
// and so is each place that uses the hook: that is where a failure gets lost.

const RAW = new Set(['fetch', 'EventSource', 'WebSocket', 'XMLHttpRequest', 'sendBeacon'])

export interface Scan {
  /** `<file> <function>: <what it uses>`; a second use in the same function ends in ` (2)`, and so on. */
  sites: string[]
  /** Reading functions in `api/` that catch something: a failure may leave them as an answer. */
  catching: string[]
  /** Requests in `api/` that do not go through `request`, so nothing gives them a deadline by itself. */
  raw: string[]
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
  const { uses, reached, fileOf } = follow(program, root, { raw: RAW, skip: writes })
  const reads = uses.filter(({ of }) => typeof of === 'string' || reached.has(of))
  const catches = (node: ts.Node): boolean =>
    ts.isCatchClause(node) ||
    (ts.isPropertyAccessExpression(node) && node.name.text === 'catch') ||
    (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'then' && node.arguments.length > 1) ||
    ts.forEachChild(node, catches) === true
  const catching = [...reached]
    .flatMap((symbol) => symbol.declarations ?? [])
    .filter((d) => fileOf(d).startsWith('api/') && fileOf(d) !== CLIENT && catches(d))
    .map((d) => `${fileOf(d)} ${(d as Owner).name.text}`)
  const raw = uses.flatMap(({ of, in: owner, file }) =>
    typeof of === 'string' && of !== 'request' && file.startsWith('api/') ? [`${file} ${owner?.name.text ?? '(top)'}: ${of}`] : [],
  )
  return { sites: sitesOf(reads).map(({ site }) => site).sort(), catching: catching.sort(), raw: raw.sort() }
}

export function scanSource(root: string): Scan {
  return scanReads(programOf(root), root)
}

/** The same scan over sources given as text, by their path in `src/`. */
export function scanText(sources: Record<string, string>): Scan {
  return scanReads(programOfText(sources, '/scan'), '/scan')
}
