// Tests what the E2E failure log prints and what it never prints. Run: node --test scripts/e2e-failure-logs.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mask, readLine, report } from './e2e-failure-logs.mjs'

const START = Date.parse('2026-12-23T00:06:19.000Z')
const END = START + 300_000
const failure = { title: 'a.spec.ts › a test', from: START, to: END }
const line = (at, fields, service = 'web-1') =>
  `${service}           | ${JSON.stringify({ ts: new Date(at).toISOString(), level: 'INFO', ...fields })}`
const access = (at, method, path, status = 200) =>
  line(at, { logger: 'classbeat.access', message: 'request', method, path, status, duration_ms: 12.3 })
const said = (message, extra = {}) => readLine(line(START, { logger: 'classbeat.auth.mfa', message, ...extra })).text
const printed = (...log) => report([failure], log.join('\n'))[0].lines

test('the requests of the failed test, in time order, from every service', () => {
  assert.deepEqual(
    printed(
      access(START - 60_000, 'GET', '/api/before'),
      access(START + 60_000, 'POST', '/api/auth/mfa/totp/start', 403),
      access(START + 1000, 'GET', '/api/auth/session'),
      line(START + 90_000, { logger: 'classbeat.jobs.runner', message: 'job done' }, 'worker-1'),
      access(END + 60_000, 'GET', '/api/after'),
    ),
    [
      '00:06:20.000 web-1 GET /api/auth/session 200 12.3ms',
      '00:07:19.000 web-1 POST /api/auth/mfa/totp/start 403 12.3ms',
      '00:07:49.000 worker-1 INFO classbeat.jobs.runner: job done',
    ],
  )
})

test('probes and static files are left out', () => {
  for (const path of ['/api/ready', '/assets/index-IKFNRRUT.js', '/img/og-share.jpg', '/theme-init.js']) {
    assert.equal(readLine(access(START, 'GET', path)), null, path)
  }
})

test('a long test keeps its start and its end', () => {
  const lines = printed(...Array.from({ length: 500 }, (_, i) => access(START + i * 100, 'GET', `/api/x`, 200 + i)))
  assert.equal(lines.length, 201)
  assert.match(lines[0], / 200 12/)
  assert.equal(lines[100], '... 300 lines left out ...')
  assert.match(lines[200], / 699 12/)
})

// Invented values with the shapes of the real ones. Two are joined here, or the secret scan takes the
// lines for real tokens.
const joined = (...parts) => parts.join('')
const SECRETS = {
  'TOTP secret': 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP',
  'TOTP secret with no digit': 'JBSWYDPEHPKPXPJBSWYDPEHPKPXPABCD',
  'TOTP code': '492817',
  'recovery code': 'ABCDE-FGHIJ',
  'recovery code without its dash': 'ABCDEFGHIJ',
  'session cookie': 'q3VtZ-9fKx_2LmPzR7tYwBnA1sD4gHjK',
  'hex token': joined('9f86d081', '884c7d65', '9a2feaa0', 'c55ad015'),
  'signed token': joined('eyJhbGci', 'OiJIUzI1NiJ9.', 'eyJzdWIi', 'OiJ1MSJ9.', 'c2lnbmF0dXJl'),
  'TOTP code in two groups': '492 817',
  'PascalCase run': 'AbcDefGhiJklMnoPqr',
  'lower-case run': 'qwhzkvbnmtrplkjhg',
  'short mixed run': 'a1b2c3d4e',
  address: 'ann.o+x@example.test',
}
for (const [name, value] of Object.entries(SECRETS)) {
  test(`a ${name} is masked in a message and a path, and never printed from another field`, () => {
    for (const text of [value, `x=${value}`, `"${value}"`, `code: ${value},`]) {
      assert.ok(!mask(text).includes(value), text)
      assert.ok(!said(`refused ${text}`).includes(value), text)
    }
    assert.ok(!readLine(access(START, 'GET', `/api/x/${value}/y?token=${value}`)).text.includes(value))
    assert.equal(said('refused', { detail: value, exc: value, url: value }), '00:06:19.000 web-1 INFO classbeat.auth.mfa: refused')
  })
}

test('no piece of a key or a recovery code written in letter groups is printed', () => {
  for (const text of ['JBSW YDPE HPKP XPAB', 'ABCDE FGHIJ']) assert.match(mask(text), /^(\[masked\] ?)+$/)
})

test('a line break or another control character starts no line and hides no value', () => {
  const breaks = ['\n', '\r', '\r\n', '\u2028', '\u0085', '\u001b', '\u0000', '\u200b']
  for (const b of breaks) {
    for (const text of [said(`x${b}::warning::y`), readLine(access(START, `GET${b}::error::`, `/api/a${b}::endgroup::`)).text]) {
      assert.doesNotMatch(text, /[\p{C}\u2028\u2029]/u)
      assert.match(text, /^00:06:19\.000 web-1 /)
    }
    assert.ok(!said(`key JBSWY3D${b}PEHPK3P${b}XPJBSWY`).match(/JBSWY|PEHPK|XPJB/), JSON.stringify(b))
    assert.ok(!said(`cookie q3VtZfKx${b}LmPzRtYw${b}nAsDgHjK`).match(/q3Vt|LmPz|nAsD/), JSON.stringify(b))
  }
  assert.ok(!said('x ###[add-mask]y').includes('##['))
})

test('the script prints each failure as one group, whatever its title holds', () => {
  const dir = mkdtempSync(join(tmpdir(), 'failure-logs-'))
  try {
    writeFileSync(join(dir, 'times'), `${JSON.stringify({ ...failure, title: 'a\n::warning::b %0A::error::c' })}\n`)
    writeFileSync(join(dir, 'log'), line(START, { logger: 'x', message: 'y\n::endgroup::\n::error::z' }))
    const out = execFileSync(process.execPath, ['scripts/e2e-failure-logs.mjs', join(dir, 'times'), join(dir, 'log')]).toString()
    const commands = out.split(/\r?\n/).filter((l) => l.trimStart().startsWith('::'))
    assert.equal(commands.length, 2, out)
    assert.match(commands[0], /^::group::Service logs during a::warning::b %250A::error::c /)
    assert.equal(commands[1], '::endgroup::')
  } finally {
    rmSync(dir, { recursive: true })
  }
})

test('words and ids that help stay readable', () => {
  const id = '3f2b8c1e-5a4d-4e6f-8a7b-9c0d1e2f3a4b'
  assert.equal(mask(`playlist covers unavailable: not_admitted PermissionError ${id}`), `playlist covers unavailable: not_admitted PermissionError ${id}`)
  assert.match(readLine(access(START, 'GET', `/api/classes/${id}`)).text, new RegExp(`/api/classes/${id} 200`))
})

test('lines that are not one of our JSON records are not printed', () => {
  for (const text of [
    'db-1  | 2026-12-23 00:06:20.777 UTC [1] ERROR:  duplicate key value',
    'db-1  | 2026-12-23 00:06:20.777 UTC [1] DETAIL:  Key (email)=(ann@example.test) already exists.',
    'web-1  | Traceback (most recent call last):',
    'web-1  | {"broken": ',
    'web-1  | {"message": "no time"}',
    '',
  ]) {
    assert.equal(readLine(text), null, text)
  }
})
