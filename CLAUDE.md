# CLAUDE.md

Browser game template: React 19 + TypeScript + Vite 8, tested with Vitest + Testing Library (jsdom).

## Commands

- Package manager is **pnpm** (pinned via `packageManager`). Never use npm/yarn or create `package-lock.json`.
- `pnpm dev` — dev server at http://localhost:5173/
- `pnpm build` — typecheck (`tsc -b`) + production build
- `pnpm lint` / `pnpm test` / `pnpm format` (check) / `pnpm format:write`
- `pnpm run deploy` — builds and force-pushes to the `deploy` branch (GitHub Pages). Use `pnpm run deploy`, not `pnpm deploy` (that's a pnpm builtin). Only run when asked.

## Layout

- `src/` — app code (`main.tsx` entry, `App.tsx` root component)
- `test/unit/` — tests (`*.test.ts(x)`), setup in `test/setupTests.ts`
- `public/` — static files served as-is; `assets/` is overwritten by deploy
- `@/` import alias maps to the repo root

## Before finishing a change

Run `pnpm lint && pnpm test && pnpm build && pnpm format`.

## Notes

- TypeScript is held at 6.0.x: typescript-eslint doesn't support TS 7 yet.
- Vite `base` is `./` so the build works from a GitHub Pages subpath.
