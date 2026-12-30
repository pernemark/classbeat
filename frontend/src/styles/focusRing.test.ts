import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

// ADR 0043 section 2: the focus ring is 3 px. The site's own `:focus-visible` rule draws it (app.css);
// a ring a component draws itself (a tile whose radio is unseen) is 3 px too.
const root = join(import.meta.dirname, '..')

const THIN = /outline-(?:1|2)(?![\w-])|outline:\s*[12]px|outline-width:\s*[12]px/

const sources = readdirSync(root, { recursive: true, encoding: 'utf8' })
  .filter((file) => /\.(css|tsx?)$/.test(file) && !/\.test\.tsx?$/.test(file))
  .map((file) => [relative(root, join(root, file)), readFileSync(join(root, file), 'utf8')] as const)

describe('the focus ring', () => {
  it('finds a thinner ring', () => {
    for (const planted of ['focus-visible:outline-2', 'has-focus-visible:outline-1', 'outline: 2px solid']) expect(planted).toMatch(THIN)
    for (const fine of ['outline-3', 'outline-offset-2', 'outline: 3px solid']) expect(fine).not.toMatch(THIN)
  })

  it('is drawn 3 px everywhere', () => {
    expect(sources.length).toBeGreaterThan(100)
    expect(sources.filter(([, text]) => THIN.test(text)).map(([file]) => file)).toEqual([])
    expect(readFileSync(join(root, 'styles', 'app.css'), 'utf8')).toMatch(/:focus-visible \{\s*outline: 3px solid var\(--cb-focus\);/)
  })
})
