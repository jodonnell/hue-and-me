import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath, URL } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

const packageJson = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8')
) as { version: string }

/**
 * Identifies one build: `<version>+<git short SHA>`, or a UTC date stamp when git isn't
 * available. Two players must have the same build to play together (src/net/config.ts).
 */
function buildId(): string {
  let stamp: string
  try {
    stamp = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim()
  } catch {
    stamp = ''
  }
  if (!stamp) stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)
  return `${packageJson.version}+${stamp}`
}

// https://vite.dev/config/
export default defineConfig(({ command }) => ({
  plugins: [react()],
  base: './',
  build: {
    rolldownOptions: {
      output: {
        // React in its own chunk: it changes less often than the game (browsers keep it cached
        // across deploys), and the entry stays under Vite's 500 kB warning. PixiJS is already
        // split off: only the lazily loaded game screens import it.
        codeSplitting: {
          groups: [
            { name: 'react', test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
          ],
        },
      },
    },
  },
  define: {
    // `vite dev` (and Vitest) use a fixed "dev" so dev servers on the same code always match.
    __APP_BUILD__: JSON.stringify(command === 'build' ? buildId() : 'dev'),
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('.', import.meta.url)),
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: './test/setupTests.ts',
    include: ['test/**/*.test.{ts,tsx}'],
  },
}))
