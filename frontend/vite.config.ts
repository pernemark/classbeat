import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { loadEnv } from 'vite'
import { defineConfig } from 'vitest/config'
import { fontPreload } from './scripts/fontPreload'

const DEFAULT_API_TARGET = 'http://localhost:8000'

// Where the dev server forwards /api. Override with API_PROXY_TARGET (shell or frontend/.env).
function apiProxyTarget(value: string | undefined): string {
  if (!value) return DEFAULT_API_TARGET
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new Error(`API_PROXY_TARGET must be an http(s) URL, got "${value}"`)
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`API_PROXY_TARGET must be an http(s) URL, got "${value}"`)
  }
  return value
}

// The Spotify logo files are never inlined as data: URIs: the CSP allows images from 'self' only.
// Every other asset keeps Vite's default rule (undefined).
export function inlineLimit(file: string): boolean | undefined {
  return file.replaceAll(String.fromCharCode(92), '/').includes('/src/assets/brand/') ? false : undefined
}

// CI only (#1600): the self-hosted runners are about 2.7 times slower than the fastest one. On vps-1 the
// first findBy of two test files ran past 5 s (both tests failed at 5.1 s; alone on a fast machine
// their tests take 0.9 s), and the slowest passing test took 4.2 s. So CI gives one wait 15 s and one
// test 45 s, three times the local limits, which stay as they are. An explicit per-call timeout wins.
const CI = !!process.env.CI

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  return {
    plugins: [react(), tailwindcss(), fontPreload()],
    build: { assetsInlineLimit: inlineLimit },
    server: {
      proxy: {
        '/api': { target: apiProxyTarget(env.API_PROXY_TARGET) },
        // The OpenID Connect provider's routes (ADR 0034): the consent page posts to /oidc.
        '/oidc': { target: apiProxyTarget(env.API_PROXY_TARGET) },
      },
    },
    test: {
      environment: 'jsdom',
      setupFiles: ['./src/test/setup.ts'],
      testTimeout: CI ? 45_000 : 15_000,
      // Testing Library's wait, read by src/test/setup.ts.
      env: { ASYNC_UTIL_TIMEOUT: CI ? '15000' : '5000' },
      unstubGlobals: true,
      restoreMocks: true,
    },
  }
})
