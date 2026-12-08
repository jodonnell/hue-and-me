#!/bin/sh
# Builds the game and publishes it for GitHub Pages: force-pushes a `deploy` branch to origin
# whose one commit (on top of HEAD) is HEAD's tree plus the built site (index.html, favicon.svg,
# assets/ and .nojekyll) at its root. Pages serves that branch's root (Settings → Pages → Deploy
# from a branch → deploy, /). The build uses relative paths (Vite `base: './'`), so it works under
# any subpath.
#
# It never changes the working tree, the index or the current branch (it works from a detached
# HEAD or a worktree too): the deploy commit is built with a temporary index and pushed straight
# to origin. Run it as `pnpm run deploy` (not `pnpm deploy`, a pnpm builtin), from a clean working
# tree: the build is stamped with the commit's SHA, and both players need the same build.
set -eu

if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "deploy: commit or stash your changes first (the build is stamped with the commit's SHA)." >&2
  exit 1
fi

pnpm build
touch dist/.nojekyll

tmp=$(mktemp -d "${TMPDIR:-/tmp}/hue-deploy.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
trap 'exit 1' INT TERM
export GIT_INDEX_FILE="$tmp/index"

# HEAD's tree, without the source index.html and any old site files, plus everything in dist/
# (added by name: `add -A .` would also drop every source file that isn't in dist/).
git read-tree HEAD
git rm -r --cached --quiet --ignore-unmatch index.html favicon.svg assets .nojekyll
# shellcheck disable=SC2046 # dist/ holds a few plain names (index.html, assets, ...)
git --work-tree=dist add -f -- $(cd dist && ls -A)
tree=$(git write-tree)
commit=$(git commit-tree "$tree" -p HEAD -m "deploy commit")
unset GIT_INDEX_FILE

git push -f origin "$commit:refs/heads/deploy"
echo "deploy: pushed $commit to origin/deploy"
