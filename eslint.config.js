import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

/** Every source extension, so a .js or .mts file in a layer gets the same rules as .ts. */
const SOURCE_EXTENSIONS = '{ts,tsx,js,jsx,mjs,cjs,mts,cts}'

/*
 * Layer rules (see "Layer rules" in docs/hue-and-me-build-plan.md).
 *
 * Each src/ folder may import only the layers listed in `allows`; every other layer, the
 * top-level App/main files and the listed packages are reported. Static imports and re-exports
 * are checked by `no-restricted-imports`; dynamic `import()` and type-position `import('x')` are
 * checked by `no-restricted-syntax` with the same regexes. Paths are matched both through the
 * `@/src/...` alias and as relative paths (`../ui/x`, `../../src/ui/x`), so a subfolder inside a
 * layer must not reuse a layer's name. Paths that go down and back up (`../sim/../ui`) or contain
 * `//` are refused outright, since they could dodge the folder match.
 */
const LAYERS = {
  sim: { allows: [], bans: ['react', 'pixi.js', 'three', 'peerjs'] },
  net: { allows: ['sim'], bans: ['react', 'pixi.js', 'three'] },
  save: { allows: ['sim'], bans: ['react', 'pixi.js', 'three', 'peerjs'] },
  session: { allows: ['sim', 'net', 'save'], bans: ['react', 'pixi.js', 'three', 'peerjs'] },
  render: { allows: ['sim'], bans: ['react', 'peerjs'] },
  ui: { allows: ['sim', 'net', 'save', 'session', 'render'], bans: ['pixi.js', 'three', 'peerjs'] },
}

/** Import-source regexes for each banned package, including subpaths and sibling packages. */
const PACKAGE_PATTERNS = {
  react: '^react(?:-dom)?(?:/|$)',
  'pixi.js': '^(?:pixi\\.js(?:/|$)|@pixi/)',
  three: '^three(?:/|$)',
  peerjs: '^peerjs(?:/|$)',
}

/** Matches an import of `src/<target>` through the alias, a root path or a relative path. */
function srcImportRegex(targets) {
  return `^(?:@?/src/|(?:\\./)?(?:\\.\\./)+(?:src/)?)(?:${targets.join('|')})(?:/|\\.[cm]?[jt]sx?$|$)`
}

/** A `..` segment after a normal segment (`a/../b`), or an empty segment (`a//b`). */
const UNNORMALIZED_PATH = '(?:^|/)(?!\\.\\.?(?:/|$))[^/]+/\\.\\.(?:/|$)|//'

/** The forbidden import-source patterns for one layer, as `{ regex, message }`. */
function forbiddenImports(layer, { allows, bans }) {
  const forbidden = Object.keys(LAYERS).filter((name) => name !== layer && !allows.includes(name))
  const allowedText = allows.length > 0 ? allows.join(', ') : 'nothing outside itself'
  const patterns = bans.map((pkg) => ({
    regex: PACKAGE_PATTERNS[pkg],
    message: `src/${layer}/ must not import ${pkg} (Layer rules: ${layer} may import ${allowedText}).`,
  }))
  if (forbidden.length > 0) {
    patterns.push({
      regex: srcImportRegex(forbidden),
      message: `src/${layer}/ may import only ${allowedText} (Layer rules in docs/hue-and-me-build-plan.md).`,
    })
  }
  patterns.push(
    {
      regex: srcImportRegex(['App', 'main']),
      message: 'Layers must not import the top-level src/App.tsx or src/main.tsx.',
    },
    {
      regex: UNNORMALIZED_PATH,
      message:
        'Write import paths in normal form (no `x/../`, no `//`) so layer rules can check them.',
    }
  )
  return patterns
}

/**
 * esquery regex literals can't contain `/`, so slashes are written as `\x2F`, which the
 * resulting RegExp reads as the same character.
 */
function selectorRegex(regex) {
  return `/${regex.replaceAll('/', '\\x2F')}/`
}

/** `no-restricted-syntax` entries for dynamic `import()` and `import('x')` types. */
function importSyntaxRestrictions(patterns) {
  return patterns.flatMap(({ regex, message }) => [
    { selector: `ImportExpression[source.value=${selectorRegex(regex)}]`, message },
    { selector: `TSImportType[argument.literal.value=${selectorRegex(regex)}]`, message },
  ])
}

/** Clock reads that make the simulation nondeterministic (sim only). */
const SIM_SYNTAX_RESTRICTIONS = [
  {
    selector: "NewExpression[callee.name='Date'][arguments.length=0]",
    message: 'src/sim/ is deterministic: `new Date()` reads the clock; use the tick time.',
  },
  {
    selector: "CallExpression[callee.name='Date']",
    message: 'src/sim/ is deterministic: `Date()` reads the clock; use the tick time.',
  },
]

function layerRules(layer, spec) {
  const patterns = forbiddenImports(layer, spec)
  // Flat config replaces a rule's options per block, so every no-restricted-syntax entry for a
  // layer is built here in one list.
  const syntax = [
    ...importSyntaxRestrictions(patterns),
    ...(layer === 'sim' ? SIM_SYNTAX_RESTRICTIONS : []),
  ]
  return {
    files: [`src/${layer}/**/*.${SOURCE_EXTENSIONS}`],
    rules: {
      'no-restricted-imports': ['error', { patterns }],
      'no-restricted-syntax': ['error', ...syntax],
    },
  }
}

/** Browser-only globals (everything in `globals.browser` that is not an ECMAScript builtin). */
const ecmaGlobals = new Set(Object.keys(globals.es2025))
const browserOnlyGlobals = Object.keys(globals.browser).filter((name) => !ecmaGlobals.has(name))

const simPurityRules = {
  files: [`src/sim/**/*.${SOURCE_EXTENSIONS}`],
  languageOptions: {
    globals: globals.es2025,
  },
  rules: {
    // `/// <reference lib="dom" />` or `types="node"` would bring host types back into sim.
    '@typescript-eslint/triple-slash-reference': [
      'error',
      { lib: 'never', types: 'never', path: 'never' },
    ],
    'no-restricted-globals': [
      'error',
      ...browserOnlyGlobals.map((name) => ({
        name,
        message: `src/sim/ is pure: browser global "${name}" is not available. Pass data in as input.`,
      })),
      {
        name: 'globalThis',
        message: 'src/sim/ is pure: do not reach for host globals through globalThis.',
      },
    ],
    'no-restricted-properties': [
      'error',
      {
        object: 'Math',
        property: 'random',
        message: 'src/sim/ is deterministic: use the seeded RNG.',
      },
      {
        object: 'Date',
        property: 'now',
        message: 'src/sim/ is deterministic: use the simulation tick time.',
      },
      {
        object: 'performance',
        property: 'now',
        message: 'src/sim/ is deterministic: use the simulation tick time.',
      },
    ],
  },
}

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: [`**/*.${SOURCE_EXTENSIONS}`],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2020,
    },
  },
  {
    files: [`**/*.${SOURCE_EXTENSIONS}`],
    ignores: ['src/sim/**'],
    languageOptions: {
      globals: globals.browser,
    },
  },
  ...Object.entries(LAYERS).map(([layer, spec]) => layerRules(layer, spec)),
  simPurityRules,
])
