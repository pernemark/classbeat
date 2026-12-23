// Prints the service logs of the minutes in which each E2E test failed (#1608), so a failure can be
// explained from the job log when the artifacts are lost.
//   node scripts/e2e-failure-logs.mjs <failure-times.jsonl> <stack.log>
// The first file is written by e2e/failure-times.ts. The second is the `docker compose logs` output
// that CI has already searched for secret values: this reads no other log, so nothing unsearched is
// printed. On top of that it is an allow-list. A request is its time, service, method, path (the
// access log has no query string), status and duration; any other line is its level, logger and
// message with anything that could be a key, a token, a code or an address masked. Fields beside
// the message, tracebacks and Postgres lines (they carry row values) are never printed.
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

/** Logged before the first or after the last moment of the test, but still about it. */
const MARGIN_MS = 5_000
/** Per failed test: the start and the end say the most. */
const HEAD = 100
const TAIL = 100
const QUIET_PATHS = /^\/(?:api\/(?:ready|health|live)|assets\/|img\/|fonts\/|favicon|theme-init\.js|locale-init\.js)/

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

/** `not_admitted`, `classbeat.auth.mfa`, `PermissionError`: words, not a random run. */
const WORDS = /^(?:(?:[a-z]{1,20}(?:[._/=-]|$))+|(?:[A-Z][a-z]{2,})+)$/

/** Masks addresses and every long run that is not a UUID or a plain word, and short codes. */
export function mask(text) {
  return text
    .replace(/[^\s@"'<>]+@[^\s@"'<>]+/g, '[address]')
    .replace(/[A-Za-z0-9+/_=.~%-]{10,}/g, (run) =>
      UUID.test(run) || WORDS.test(run) ? run : '[masked]',
    )
    .replace(/\b(?=[A-Z0-9-]*\d)[A-Z0-9]{4,}(?:-[A-Z0-9]{4,})*\b/g, '[masked]')
}

/** One log line as `{ at, text }`, or null when it is not to be printed. */
export function readLine(line) {
  const parts = /^(\S+)\s+\|\s(\{.*\})\s*$/.exec(line)
  if (parts === null) return null
  let entry
  try {
    entry = JSON.parse(parts[2])
  } catch {
    return null
  }
  const at = Date.parse(entry.ts)
  if (Number.isNaN(at)) return null
  const start = `${new Date(at).toISOString().slice(11, 23)} ${parts[1]}`
  if (entry.logger === 'classbeat.access') {
    const path = String(entry.path)
    if (QUIET_PATHS.test(path)) return null
    const shown = path.split('?')[0].split('/').map(mask).join('/')
    return { at, text: `${start} ${mask(String(entry.method))} ${shown} ${Number(entry.status)} ${Number(entry.duration_ms)}ms` }
  }
  return { at, text: `${start} ${mask(String(entry.level))} ${mask(String(entry.logger))}: ${mask(String(entry.message)).slice(0, 300)}` }
}

/** The lines to print for each failure, in time order. */
export function report(failures, log) {
  const lines = log
    .split('\n')
    .map(readLine)
    .filter((line) => line !== null)
    .sort((a, b) => a.at - b.at)
  return failures.map(({ title, from, to }) => {
    const during = lines.filter((line) => line.at >= from - MARGIN_MS && line.at <= to + MARGIN_MS).map((line) => line.text)
    const left = during.length - HEAD - TAIL
    return {
      title: `${title} (${new Date(from).toISOString()} to ${new Date(to).toISOString()})`,
      lines: left > 0 ? [...during.slice(0, HEAD), `... ${left} lines left out ...`, ...during.slice(-TAIL)] : during,
    }
  })
}

function main([timesFile, logFile]) {
  let times = ''
  try {
    times = readFileSync(timesFile, 'utf8')
  } catch {
    console.log('No failed test was recorded, so there are no logs to print for one.')
    return
  }
  const failures = times.split('\n').filter((line) => line !== '').map((line) => JSON.parse(line))
  console.log('A request with no line here was never received, or never answered: it is logged when it is answered.')
  for (const { title, lines } of report(failures, readFileSync(logFile, 'utf8'))) {
    // A title cannot start a workflow command of its own: it is one line after the command's `::`.
    console.log(`::group::Service logs during ${title.replace(/[\r\n]/g, ' ')}`)
    console.log(lines.join('\n') || 'nothing was logged')
    console.log('::endgroup::')
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2))
