import ts from 'typescript'

// For the guards that read the sources (styles/lookNames, oldLook and tokens tests): the source with
// its comments blanked and nothing else. A comment is what the language says it is, so `/*` or `//`
// inside a string, a template, a regular expression, JSX text or a URL hides nothing. Line numbers
// stay. Other files (Python, HTML, SVG) are returned whole, which only makes a guard stricter.

const CSS_STRING_OR_COMMENT = /("(?:\\[\s\S]|[^"\\\n])*"|'(?:\\[\s\S]|[^'\\\n])*'|url\(\s*[^)"'\s][^)]*\))|\/\*[\s\S]*?\*\//g

const blank = (text: string): string => text.replace(/[^\n]/g, ' ')

/** What lies between the tokens of a script is comments and space only: keep the tokens. */
function script(name: string, source: string): string {
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, name.endsWith('.tsx') ? ts.ScriptKind.TSX : name.endsWith('.js') ? ts.ScriptKind.JS : ts.ScriptKind.TS)
  let out = ''
  let at = 0
  const visit = (node: ts.Node): void => {
    if (node.kind >= ts.SyntaxKind.FirstJSDocNode && node.kind <= ts.SyntaxKind.LastJSDocNode) return
    const children = node.getChildren(file)
    if (children.length > 0) {
      children.forEach(visit)
      return
    }
    // JSX text has no comments: all of it is what the page shows.
    const start = node.kind === ts.SyntaxKind.JsxText ? node.pos : node.getStart(file)
    if (node.end <= start || start < at) return
    out += blank(source.slice(at, start)) + source.slice(start, node.end)
    at = node.end
  }
  visit(file)
  return out + blank(source.slice(at))
}

export function withoutComments(name: string, source: string): string {
  if (/\.(tsx?|js)$/.test(name)) return script(name, source)
  if (name.endsWith('.css')) return source.replace(CSS_STRING_OR_COMMENT, (found, kept: string | undefined) => kept ?? blank(found))
  return source
}
