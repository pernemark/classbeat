import { appendFileSync } from 'node:fs'
import type { Reporter, TestCase, TestResult } from '@playwright/test/reporter'

/**
 * Writes when each failed test ran, one JSON object per line, to `E2E_FAILURE_TIMES`; CI prints the
 * service logs of those minutes (`scripts/e2e-failure-logs.mjs`, #1608). Only the title and the
 * times: never an error text, which can quote the page.
 */
export default class FailureTimes implements Reporter {
  onTestEnd(test: TestCase, result: TestResult): void {
    const file = process.env.E2E_FAILURE_TIMES
    if (file === undefined || file === '') return
    if (result.status === 'passed' || result.status === 'skipped') return
    const from = result.startTime.getTime()
    const title = `${test.location.file.split(/[\\/]/).at(-1) ?? ''} › ${test.title}`
    appendFileSync(file, `${JSON.stringify({ title, from, to: from + result.duration })}\n`)
  }

  /** Beside the list reporter, which prints. */
  printsToStdio(): boolean {
    return false
  }
}
