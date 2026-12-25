import ts from 'typescript'
import { follow, methodsOf, programOf, programOfText, sitesOf, type Use } from './sourceScan'

// Finds every place in the page that changes something on the server (#1650), so that `writeSites.ts`
// cannot miss one.
//
// A function *writes* when it calls the browser's `fetch` with a method that is not plainly `GET`, sends
// anything but `GET` through `request`, or uses a function that writes. A component is where that ends.
// Every use of a writing function outside `api/` is a site: that is where an answer that never comes
// must be dealt with.

const RAW = new Set(['fetch', 'XMLHttpRequest', 'sendBeacon'])

export interface WriteScan {
  /** `<file> <function>: <what it uses>`; a second use in the same function ends in ` (2)`, and so on. */
  sites: string[]
  /** The sites that can wait for ever: a request behind them has neither a listener nor a deadline. */
  unbounded: string[]
}

function callOf(use: ts.Identifier): ts.CallExpression | null {
  const at = ts.isPropertyAccessExpression(use.parent) && use.parent.name === use ? use.parent : use
  return ts.isCallExpression(at.parent) && at.parent.expression === at ? at.parent : null
}

/** The value of an object literal's own property: `null` when it has none, `undefined` when that cannot be seen. */
function propertyOf(object: ts.Expression | undefined, name: string): ts.Node | null | undefined {
  if (object === undefined) return null
  if (!ts.isObjectLiteralExpression(object)) return undefined
  const found = object.properties.find((p) => p.name !== undefined && ts.isIdentifier(p.name) && p.name.text === name)
  if (found === undefined) return object.properties.some((p) => ts.isSpreadAssignment(p)) ? undefined : null
  return ts.isPropertyAssignment(found) ? found.initializer : found
}

/** A use that plainly only reads: a call that names `GET`, or a `fetch` with no other method. */
function readsOnly(use: ts.Identifier, checker: ts.TypeChecker): boolean {
  const call = callOf(use)
  if (call === null) return false
  if (use.text === 'fetch') {
    const method = propertyOf(call.arguments[1], 'method')
    return method === null || (method !== undefined && ts.isStringLiteral(method) && method.text === 'GET')
  }
  const [first] = call.arguments
  const methods = first === undefined ? null : methodsOf(first, checker)
  return methods !== null && methods.every((method) => method === 'GET')
}

/** Whether the call itself says what happens when no answer comes. */
function bounded({ of, node }: Use): boolean {
  const options = of === 'request' ? callOf(node)?.arguments[2] : undefined
  return options !== undefined && ['listener', 'timeoutMs'].some((name) => propertyOf(options, name))
}

export function scanWrites(program: ts.Program, root: string): WriteScan {
  const { uses, reached, reachedFrom } = follow(program, root, { raw: RAW, skip: readsOnly })
  const waiting = reachedFrom((use) => !bounded(use))
  const sites = sitesOf(uses.filter(({ of }) => typeof of === 'string' || reached.has(of)))
  const unbounded = sites.filter(({ use }) => (typeof use.of === 'string' ? !bounded(use) : waiting.has(use.of)))
  return { sites: sites.map(({ site }) => site).sort(), unbounded: unbounded.map(({ site }) => site).sort() }
}

export function scanWritesSource(root: string): WriteScan {
  return scanWrites(programOf(root), root)
}

/** The same scan over sources given as text, by their path in `src/`. */
export function scanWritesText(sources: Record<string, string>): WriteScan {
  return scanWrites(programOfText(sources, '/scan'), '/scan')
}

