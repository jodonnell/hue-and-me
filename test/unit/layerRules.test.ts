// @vitest-environment node
import { ESLint, type Linter } from 'eslint'

/*
 * Checks eslint.config.js against the "Layer rules" table in docs/hue-and-me-build-plan.md by linting
 * small in-memory sources placed in each src/ folder. The table is restated here on purpose, so
 * the test catches a config that drifts from the spec.
 */

type Layer = 'sim' | 'net' | 'save' | 'session' | 'render' | 'ui'

const LAYERS: readonly Layer[] = ['sim', 'net', 'save', 'session', 'render', 'ui']
const PACKAGES = ['react', 'pixi.js', 'three', 'peerjs'] as const
type Package = (typeof PACKAGES)[number]

const TABLE: Record<Layer, { mayImport: Layer[]; bannedPackages: Package[] }> = {
  sim: { mayImport: [], bannedPackages: ['react', 'pixi.js', 'three', 'peerjs'] },
  net: { mayImport: ['sim'], bannedPackages: ['react', 'pixi.js', 'three'] },
  save: { mayImport: ['sim'], bannedPackages: ['react', 'pixi.js', 'three', 'peerjs'] },
  session: {
    mayImport: ['sim', 'net', 'save'],
    bannedPackages: ['react', 'pixi.js', 'three', 'peerjs'],
  },
  render: { mayImport: ['sim'], bannedPackages: ['react', 'peerjs'] },
  ui: {
    mayImport: ['sim', 'net', 'save', 'session', 'render'],
    bannedPackages: ['pixi.js', 'three', 'peerjs'],
  },
}

/** Import specifiers for each package, including subpaths and sibling packages. */
const PACKAGE_SPECIFIERS: Record<Package, string[]> = {
  react: ['react', 'react/jsx-runtime', 'react-dom', 'react-dom/client'],
  'pixi.js': ['pixi.js', 'pixi.js/unsafe-eval', '@pixi/sound'],
  three: ['three', 'three/addons/environments/RoomEnvironment.js'],
  peerjs: ['peerjs'],
}

/** Probe files: directly in the layer folder, in a nested subfolder, and a plain .js file. */
function probeFiles(layer: Layer) {
  return [
    { path: `src/${layer}/probe.ts`, up: '../' },
    { path: `src/${layer}/nested/probe.ts`, up: '../../' },
    { path: `src/${layer}/probe.js`, up: '../' },
  ]
}

/** The three ways a source can import a module; each is checked by a different rule. */
const IMPORT_FORMS = {
  static: { rule: 'no-restricted-imports', write: (spec: string) => `import '${spec}'` },
  dynamic: {
    rule: 'no-restricted-syntax',
    write: (spec: string, index: number) => `export const v${index} = import('${spec}')`,
  },
  type: {
    rule: 'no-restricted-syntax',
    write: (spec: string, index: number) => `export type T${index} = typeof import('${spec}')`,
  },
} as const
type ImportForm = keyof typeof IMPORT_FORMS

/** Import forms valid in a probe file (no type positions in plain JavaScript). */
function formsFor(path: string): ImportForm[] {
  return path.endsWith('.ts') ? ['static', 'dynamic', 'type'] : ['static', 'dynamic']
}

/** Every way a probe file at the given depth can name another layer's folder. */
function layerSpecifiers(target: string, up: string): string[] {
  return [
    `@/src/${target}`,
    `@/src/${target}/thing`,
    `${up}${target}`,
    `${up}${target}/thing`,
    `${up}${target}/deep/thing.ts`,
    `./${up}${target}/thing`,
    `${up}../src/${target}/thing`,
  ]
}

const eslint = new ESLint()

/** Lints one source with each specifier on its own line and returns those reported. */
async function reportedImports(
  filePath: string,
  specifiers: string[],
  form: ImportForm = 'static'
): Promise<string[]> {
  const { rule, write } = IMPORT_FORMS[form]
  const source = specifiers.map((spec, index) => write(spec, index)).join('\n') + '\n'
  const [result] = await eslint.lintText(source, { filePath })
  const lines = new Set(
    result.messages
      .filter((message: Linter.LintMessage) => message.ruleId === rule)
      .map((message: Linter.LintMessage) => message.line)
  )
  return specifiers.filter((_, index) => lines.has(index + 1))
}

async function ruleIds(filePath: string, source: string): Promise<(string | null)[]> {
  const [result] = await eslint.lintText(source, { filePath })
  return result.messages.map((message: Linter.LintMessage) => message.ruleId)
}

describe('layer import rules', () => {
  // The first lint loads ESLint's config, its plugins and the TypeScript parser (TypeScript
  // itself): seconds of module loading on a busy machine. Done once here, with room for it, so
  // no single case below carries it.
  beforeAll(async () => {
    await eslint.lintText('export {}\n', { filePath: 'src/sim/probe.ts' })
  }, 60_000)

  describe.each(LAYERS)('src/%s/', (layer) => {
    const { mayImport, bannedPackages } = TABLE[layer]
    const forbiddenLayers = LAYERS.filter((other) => other !== layer && !mayImport.includes(other))
    const allowedPackages = PACKAGES.filter((pkg) => !bannedPackages.includes(pkg))

    const cases = probeFiles(layer).flatMap((probe) =>
      formsFor(probe.path).map((form) => ({ ...probe, form }))
    )

    it.each(cases)(
      'reports every forbidden $form import from $path',
      async ({ path, up, form }) => {
        const forbidden = [
          ...forbiddenLayers.flatMap((target) => layerSpecifiers(target, up)),
          ...layerSpecifiers('App', up),
          ...layerSpecifiers('main', up),
          `${up}App.tsx`,
          `@/src/main.tsx`,
          ...bannedPackages.flatMap((pkg) => PACKAGE_SPECIFIERS[pkg]),
        ]
        expect(await reportedImports(path, forbidden, form)).toEqual(forbidden)
      }
    )

    it.each(cases)('allows permitted $form imports from $path', async ({ path, up, form }) => {
      const allowed = [
        ...[layer, ...mayImport].flatMap((target) => layerSpecifiers(target, up)),
        './sibling',
        './sub/thing',
        ...allowedPackages.flatMap((pkg) => PACKAGE_SPECIFIERS[pkg]),
      ]
      expect(await reportedImports(path, allowed, form)).toEqual([])
    })

    it('also reports forbidden re-exports', async () => {
      const ids = await ruleIds(
        `src/${layer}/probe.ts`,
        "export * from '@/src/ui/x'\nexport { a } from '../ui/x'\nexport * from 'pixi.js'\n"
      )
      const expected = (layer === 'ui' ? 0 : 2) + (bannedPackages.includes('pixi.js') ? 1 : 0)
      expect(ids.filter((id) => id === 'no-restricted-imports')).toHaveLength(expected)
    })
  })

  it.each(['static', 'dynamic', 'type'] as const)(
    'refuses %s import paths that go down and back up or contain //',
    async (form) => {
      const unnormalized = [
        '../sim/../ui/x',
        '../sim/../../src/ui/x',
        '@/src/sim/../ui/x',
        '@/src//ui/x',
        '..//ui/x',
        './x/../y',
      ]
      expect(await reportedImports('src/net/probe.ts', unnormalized, form)).toEqual(unnormalized)
      const normal = ['./x', './x/y', './../sim/x', '../sim/x', '../../src/sim/x', '@/src/sim/x']
      expect(await reportedImports('src/net/probe.ts', normal, form)).toEqual([])
    }
  )

  it('leaves tests and the top-level app files unrestricted', async () => {
    const specifiers = ['@/src/ui/x', '../src/render/x', 'pixi.js', 'peerjs', 'react']
    expect(await reportedImports('test/unit/probe.test.ts', specifiers)).toEqual([])
    expect(await reportedImports('src/App.tsx', ['./ui/x', './render/x', 'pixi.js'])).toEqual([])
    expect(await reportedImports('src/App.tsx', ['./ui/x', 'pixi.js'], 'dynamic')).toEqual([])
  })
})

describe('sim purity and determinism rules', () => {
  const browserGlobals = [
    'window',
    'document',
    'localStorage',
    'sessionStorage',
    'requestAnimationFrame',
    'navigator',
    'location',
    'fetch',
    'setTimeout',
    'setInterval',
    'crypto',
    'performance',
    'console',
    'globalThis',
  ]
  const nondeterministic = ['Math.random()', 'Date.now()', 'performance.now()']

  it.each(browserGlobals)('reports the browser global %s in src/sim/', async (name) => {
    const ids = await ruleIds('src/sim/probe.ts', `export const value = ${name}\n`)
    expect(ids).toContain('no-restricted-globals')
  })

  it.each(nondeterministic)('reports %s in src/sim/', async (call) => {
    const ids = await ruleIds('src/sim/probe.ts', `export const value = ${call}\n`)
    expect(ids).toContain('no-restricted-properties')
  })

  it.each(['new Date()', 'Date()', 'String(Date())'])(
    'reports reading the clock with %s in src/sim/',
    async (expr) => {
      const ids = await ruleIds('src/sim/probe.ts', `export const value = ${expr}\n`)
      expect(ids).toContain('no-restricted-syntax')
    }
  )

  it.each(['probe.js', 'probe.mjs', 'probe.cjs', 'probe.jsx', 'probe.mts', 'probe.cts'])(
    'applies the sim rules to src/sim/%s',
    async (file) => {
      const source = 'export const w = window\nexport const r = Math.random()\n'
      const ids = await ruleIds(`src/sim/${file}`, source)
      expect(ids).toContain('no-restricted-globals')
      expect(ids).toContain('no-restricted-properties')
    }
  )

  it.each([
    '/// <reference lib="dom" />',
    '/// <reference types="node" />',
    '/// <reference path="../x.d.ts" />',
  ])('reports the triple-slash directive %s in src/sim/', async (directive) => {
    const ids = await ruleIds('src/sim/probe.ts', `${directive}\nexport const a = 1\n`)
    expect(ids).toContain('@typescript-eslint/triple-slash-reference')
  })

  it('does not restrict triple-slash directives outside sim', async () => {
    const source = '/// <reference lib="dom" />\nexport const a = 1\n'
    expect(await ruleIds('src/render/probe.ts', source)).toEqual([])
  })

  it('allows pure, deterministic code in src/sim/', async () => {
    const source = [
      'export const a = Math.floor(Math.max(1, 2))',
      'export const b = new Date(0).getTime()',
      'export const c = JSON.stringify({ a: [1, 2] })',
      'export const d = new Map<string, number>()',
      'export const e = Number.isInteger(3) && Array.isArray([])',
    ].join('\n')
    expect(await ruleIds('src/sim/probe.ts', source + '\n')).toEqual([])
  })

  it.each(['net', 'save', 'session', 'render', 'ui'])(
    'does not apply the sim-only rules to src/%s/',
    async (layer) => {
      const source = [...browserGlobals, ...nondeterministic, 'new Date()', 'Date()']
        .map((expr, index) => `export const v${index} = ${expr}`)
        .join('\n')
      expect(await ruleIds(`src/${layer}/probe.ts`, source + '\n')).toEqual([])
    }
  )
})
