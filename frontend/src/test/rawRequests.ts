import { relative } from 'node:path'
import ts from 'typescript'
import { ownerOf, programOf, programOfText } from './sourceScan'

// Every place that names one of the browser's own ways to send something (#1650). `writeScan.ts` follows
// functions from `fetch` with a method; that cannot see a `new Request(...)`, `window['fetch']`, another
// name for `fetch`, a form that posts by itself or a beacon. So naming one of them at all is allowed only
// where `RAW_REQUESTS` says so, and everything else goes through `api/client.ts`.

/** Where they may be named, and why a write cannot slip through there. */
export const RAW_REQUESTS: Record<string, string> = {
  'api/client.ts fetchSessionJson: fetch': 'reads the session',
  'api/client.ts send: fetch': 'the one way out for a write; `writeScan.ts` follows it',
  'api/jobEvents.ts readJobEvents: fetch': 'reads the events of a job',
  'api/previewClips.ts askForClip: fetch': 'reads a clip of a song',
}

const NAMES = new Set(['fetch', 'fetchLater', 'Request', 'XMLHttpRequest', 'sendBeacon', 'EventSource', 'WebSocket', 'WebTransport'])
const GLOBALS = new Set(['window', 'globalThis', 'self', 'navigator', 'top', 'parent', 'frames'])
/** What makes a form or a button send by itself; a form of ours has only `onSubmit`. */
const FORM = new Set(['action', 'formAction', 'method', 'formMethod'])

const outside = (type: ts.Expression) => (ts.isIdentifier(type) ? type.text : '')

/** A function or class of ours that happens to have such a name. (A variable may hold the browser's own.) */
const isOurs = (node: ts.Node, checker: ts.TypeChecker) =>
  checker.getSymbolAtLocation(node)?.declarations?.some((d) => ts.isFunctionDeclaration(d) || ts.isClassDeclaration(d)) === true

function rawName(node: ts.Node, checker: ts.TypeChecker): string | null {
  // `window['fetch']`, `Reflect.get(window, 'fetch')`: the name as a text.
  if ((ts.isIdentifier(node) || ts.isStringLiteralLike(node)) && NAMES.has(node.text)) {
    return isOurs(node, checker) ? null : node.text
  }
  // `window[name]`: a name that cannot be seen.
  if (ts.isElementAccessExpression(node) && GLOBALS.has(outside(node.expression)) && !ts.isStringLiteralLike(node.argumentExpression)) {
    return `${outside(node.expression)}[…]`
  }
  if (ts.isJsxAttribute(node) && ts.isIdentifier(node.name) && FORM.has(node.name.text)) {
    const tag = node.parent.parent.tagName.getText()
    if (tag === 'form' || node.name.text.startsWith('form')) return `<${tag} ${node.name.text}>`
  }
  // `form.submit()` sends the form without its `onSubmit`.
  if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'submit') return 'submit()'
  return null
}

/** `<file> <function>: <name>`, once for each. */
function scan(program: ts.Program, root: string): string[] {
  const checker = program.getTypeChecker()
  const found = new Set<string>()
  for (const source of program.getSourceFiles()) {
    const file = relative(root, source.fileName).replaceAll('\\', '/')
    if (file.startsWith('..') || source.isDeclarationFile) continue
    const visit = (node: ts.Node): void => {
      const name = rawName(node, checker)
      if (name !== null) found.add(`${file} ${ownerOf(node)?.name.text ?? '(top)'}: ${name}`)
      ts.forEachChild(node, visit)
    }
    visit(source)
  }
  return [...found].sort()
}

export const rawRequestsSource = (root: string) => scan(programOf(root), root)
export const rawRequestsText = (sources: Record<string, string>) => scan(programOfText(sources, '/scan'), '/scan')
