import { describe, expect, it } from 'vitest'
import { withoutComments } from './withoutComments'

// Every case has a value that must survive: a guard that reads the result has to find it.
const PLANTED = 'bg-heat'

describe('withoutComments', () => {
  it.each([
    ['a path with /* in a string, and a later comment', 'a.ts', `const route = '/admin/*'\nconst x = '${PLANTED}'\n/* end */\n`],
    ['// in a string', 'a.ts', `const x = 'see //cdn ${PLANTED}'\n`],
    ['a URL', 'a.ts', `const u = 'https://example.test/*'; const x = '${PLANTED}' /* c */\n`],
    ['a template string', 'a.ts', `const t = \`/* \${a} // ${PLANTED}\`\n/* c */\n`],
    ['a regular expression', 'a.ts', `const r = /\\/*[a-z]+/g; const x = '${PLANTED}'; const s = /x*//* c */\n`],
    ['JSX text', 'a.tsx', `export const A = () => <p>/* not a comment ${PLANTED} // nor this */</p>\n`],
    ['JSX text that starts like a line comment', 'a.tsx', `export const A = () => <a>// ${PLANTED}</a>\n`],
    ['a JSX attribute after a path', 'a.tsx', `export const A = () => <><Route path="/admin/*" /><p className="${PLANTED}" />{/* c */}</>\n`],
    ['a CSS string', 'a.css', `.a::after { content: '/*'; }\n.b { @apply ${PLANTED}; }\n/* c */\n`],
    ['a CSS url', 'a.css', `.a { background: url(https://x.test/*.png); }\n.${PLANTED} {}\n/* c */\n`],
    ['a Python file, which is not stripped', 'a.py', `X = "# /* ${PLANTED}"\n`],
  ])('keeps what follows %s', (_name, file, source) => {
    expect(withoutComments(file, source)).toContain(PLANTED)
  })

  it.each([
    ['a line comment', 'a.ts', `const x = 1 // ${PLANTED}\n`],
    ['a block comment', 'a.ts', `/* ${PLANTED} */\nconst x = 1\n`],
    ['a doc comment', 'a.ts', `/** ${PLANTED} */\nexport function f() {}\n`],
    ['a comment inside JSX braces', 'a.tsx', `export const A = () => <p>{/* ${PLANTED} */}</p>\n`],
    ['a comment at the end of the file', 'a.ts', `const x = 1\n// ${PLANTED}`],
    ['a CSS comment', 'a.css', `/* ${PLANTED} */\n.a {}\n`],
  ])('blanks %s and keeps the lines', (_name, file, source) => {
    const out = withoutComments(file, source)
    expect(out).not.toContain(PLANTED)
    expect(out.split('\n')).toHaveLength(source.split('\n').length)
  })
})
