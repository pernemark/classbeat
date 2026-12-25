import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { RAW_REQUESTS, rawRequestsSource, rawRequestsText } from './rawRequests'

describe('the browser\u2019s own ways to send something are named only where they are allowed (#1650)', () => {
  it('nowhere else, and each allowed place still does', () => {
    expect(rawRequestsSource(join(import.meta.dirname, '..')), 'Send it through src/api/client.ts, so that `writeSites.ts` sees it').toEqual(
      Object.keys(RAW_REQUESTS).sort(),
    )
  })

  it.each([
    ['a Request handed to fetch', "export function New() { return fetch(new Request('/api/x', { method: 'POST' })) }", ['fetch', 'Request']],
    ['a Request made elsewhere', "export const New = new Request('/api/x', { method: 'POST' })", ['Request']],
    ['fetch as a text on window', "export function New() { return window['fetch']('/api/x', { method: 'POST' }) }", ['fetch']],
    ['fetch as a template text', 'export function New() { return window[`fetch`]("/api/x") }', ['fetch']],
    ['a name on window that cannot be seen', "export function New(p: { n: 'x' }) { return window[p.n]('/api/x') }", ['window[…]']],
    ['fetch on globalThis', "export function New() { return globalThis.fetch('/api/x', { method: 'POST' }) }", ['fetch']],
    ['fetch under another name', "export function New() { const go = fetch; return go('/api/x', { method: 'POST' }) }", ['fetch']],
    ['fetch taken out of window', "export function New() { const { fetch: go } = window; return go('/api/x') }", ['fetch']],
    ['fetch taken out of window by its own name', "export function New() { const { fetch } = window; return fetch('/api/x') }", ['fetch']],
    ['fetch handed on', "export function New(p: { use: (f: unknown) => null }) { return p.use(fetch) }", ['fetch']],
    ['fetch by reflection', "export function New() { return Reflect.get(window, 'fetch') }", ['fetch']],
    ['a form that posts by itself', "export function New() { return <form method=\"post\" action=\"/api/x\" /> }", ['<form action>', '<form method>']],
    ['a button that posts its form', "export function New() { return <button formMethod=\"post\" formAction=\"/api/x\" /> }", ['<button formAction>', '<button formMethod>']],
    ['a form sent by code', "export function New(p: { f: HTMLFormElement }) { p.f.submit(); return null }", ['submit()']],
    ['a beacon', "export function New() { return navigator.sendBeacon('/api/x') }", ['sendBeacon']],
    ['a beacon as a text', "export function New() { return navigator['sendBeacon']('/api/x') }", ['sendBeacon']],
    ['an XMLHttpRequest', "export function New() { return new XMLHttpRequest() }", ['XMLHttpRequest']],
  ])('finds %s', (_, text, names) => {
    expect(rawRequestsText({ 'components/New.tsx': text })).toEqual(names.map((name) => `components/New.tsx New: ${name}`).sort())
  })

  it('leaves a component of ours with such a name alone', () => {
    const text = 'function Request() { return null }\nexport function New() { return <Request /> }'
    expect(rawRequestsText({ 'components/New.tsx': text })).toEqual([])
  })

  it('leaves a form of ours and a word alone', () => {
    const text = "export function New(p: { go: () => void }) { return <form onSubmit={p.go} title=\"fetch it\"><input name=\"method\" /></form> }"
    expect(rawRequestsText({ 'components/New.tsx': text })).toEqual([])
  })
})
