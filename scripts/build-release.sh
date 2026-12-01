#!/usr/bin/env bash
# Builds all apps and writes a self-contained release to release/, packed as
# padvinder-release.tar.gz. Everything a server needs is inside; it installs nothing. Needs
# Docker (sentry-cli injects the debug IDs). release/sourcemaps holds the source maps of the
# server bundles and of the mobile and portal builds, for Sentry (scripts/upload-sourcemaps.sh);
# nothing serves or runs them.
#
#   scripts/build-release.sh                 refuse to build from a dirty working tree
#   scripts/build-release.sh --allow-dirty   build anyway (local testing only)
#
# Start a release from inside the release directory (variables already set in the
# environment win over both files):
#
#   node --env-file=release.env --env-file=<secrets env> api/dist/migrate.js migrations
#   node --env-file=release.env --env-file=<secrets env> api/dist/main.js
#   node --env-file=release.env --env-file=<secrets env> worker/dist/main.js
set -euo pipefail

fail() {
  echo "build-release: $*" >&2
  exit 1
}

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
release="$root/release"
tarball="$root/padvinder-release.tar.gz"

allow_dirty=""
case "${1:-}" in
  "") ;;
  --allow-dirty) allow_dirty=1 ;;
  *) fail "unknown argument '$1'. Usage: scripts/build-release.sh [--allow-dirty]" ;;
esac

cd "$root"

# The release names its commit, so that commit must describe its content.
if [[ -n "$(git status --porcelain)" ]]; then
  if [[ -n "$allow_dirty" ]]; then
    echo "build-release: the working tree has uncommitted changes; building anyway (--allow-dirty)"
  else
    fail "the working tree has uncommitted changes. Commit them, or pass --allow-dirty for a local test."
  fi
fi
commit="$(git rev-parse HEAD)"

echo "build-release: removing the old release"
rm -rf "$release" "$tarball"

echo "build-release: building all apps"
# GIT_COMMIT goes into the browser bundles as Sentry's release.
GIT_COMMIT="$commit" pnpm build || fail "pnpm build failed."

echo "build-release: copying the API and the worker with their production dependencies"
# Copies each package's files ("files": ["dist"]) and installs only its "dependencies"; the
# @padvinder/* packages are bundled into dist. node_modules links are relative, so the
# directory can move.
pnpm --filter @padvinder/api deploy --prod "$release/api" || fail "pnpm deploy of the API failed."
pnpm --filter @padvinder/worker deploy --prod "$release/worker" ||
  fail "pnpm deploy of the worker failed."

echo "build-release: copying the mobile and portal builds and the migrations"
cp -R "$root/apps/mobile/dist" "$release/mobile"
cp -R "$root/apps/portal/dist" "$release/portal"
cp -R "$root/packages/db/drizzle" "$release/migrations"

# The directories whose bundles run: on the server (api, worker) and in the browser (mobile,
# portal). Each pair is the directory inside the release and its name under release/sourcemaps.
served_dirs=(api/dist mobile portal worker/dist)
map_names=(api mobile portal worker)

echo "build-release: injecting Sentry debug IDs into the bundles"
# Writes a debug ID into each bundle and its map, so Sentry finds the map of a stack frame
# without a release name or a path. Needs Docker, no token. A script without a map is left as it
# is: the service worker (sw.js, workbox-*.js) runs no Sentry, and the PWA's precache manifest
# was made before this step. The other bundles' file names keep their content hashes; their
# content changes the same way in every build of the same commit.
ignore_args=()
inject_paths=()
for dir in "${served_dirs[@]}"; do
  inject_paths+=("release/$dir")
  while IFS= read -r -d '' script; do
    [[ -f "$script.map" ]] || ignore_args+=(--ignore "$(basename "$script")")
  done < <(find "$release/$dir" -type f -name '*.js' -print0)
done
"$root/scripts/sentry-cli.sh" sourcemaps inject ${ignore_args[@]+"${ignore_args[@]}"} \
  "${inject_paths[@]}" || fail "injecting the Sentry debug IDs failed."

echo "build-release: moving the source maps to release/sourcemaps"
# The Deploy workflow uploads release/sourcemaps to Sentry; neither the servers nor the browsers
# get the maps. Sentry needs each map together with its bundle, so the bundle is copied next to it.
for i in "${!served_dirs[@]}"; do
  dir="${served_dirs[$i]}"
  served="$release/$dir"
  maps="$release/sourcemaps/${map_names[$i]}"
  count=0
  while IFS= read -r -d '' map; do
    relative="${map#"$served/"}"
    bundle="${relative%.map}"
    [[ -f "$served/$bundle" ]] || fail "release/$dir/$relative has no bundle $bundle next to it."
    # The browser SDK itself mentions _sentryDebugIds, so the ID comment is what shows the
    # injection; the map must carry the same ID.
    debug_id="$(sed -n 's|^//# debugId=||p' "$served/$bundle" | tail -n 1)"
    if [[ -z "$debug_id" ]] || ! grep -q "_sentryDebugIds" "$served/$bundle"; then
      fail "release/$dir/$bundle has no Sentry debug ID after injecting."
    fi
    grep -q "\"debugId\":\"$debug_id\"" "$map" ||
      fail "release/$dir/$relative does not carry the debug ID of its bundle."
    mkdir -p "$maps/$(dirname "$relative")"
    mv "$map" "$maps/$relative"
    cp "$served/$bundle" "$maps/$bundle"
    # The copy keeps its reference to the map; the bundle that runs would point at nothing.
    # (The Vite builds make hidden maps, without a reference.)
    sed -i.bak '/^\/\/# sourceMappingURL=/d' "$served/$bundle"
    rm "$served/$bundle.bak"
    count=$((count + 1))
  done < <(find "$served" -type f -name '*.map' -print0)
  [[ "$count" -gt 0 ]] || fail "release/$dir holds no source maps; the build should make them."
  leftover="$(find "$served" -name '*.map' -print -quit)"
  [[ -z "$leftover" ]] || fail "a source map is still in the release: ${leftover#"$root/"}"
  # MapLibre's worker is copied as it is published (the map imports it with ?url), with a
  # reference to a map that is not in the build. A page with a map serves it; drop the reference.
  while IFS= read -r -d '' worker; do
    sed -i.bak '/^\/\/# sourceMappingURL=/d' "$worker"
    rm "$worker.bak"
  done < <(find "$served" -type f -name 'maplibre-gl-worker-*.mjs' -print0)
  referencing="$(grep -rlE '^//# sourceMappingURL=|/\*# sourceMappingURL=' "$served" | head -n 1 || true)"
  [[ -z "$referencing" ]] ||
    fail "a served file still references a source map: ${referencing#"$root/"}"
done

# An absolute link would point outside the release once it is copied to a server.
absolute_link="$(find "$release" -type l -lname '/*' -print -quit)"
[[ -z "$absolute_link" ]] || fail "the release contains an absolute symlink: $absolute_link"

echo "build-release: writing release.env and release.json"
# Relative directories resolve against the working directory: the release directory.
cat >"$release/release.env" <<EOF
GIT_COMMIT=$commit
MOBILE_DIST_DIR=mobile
PORTAL_DIST_DIR=portal
EOF
# appVersion is the version the mobile build used: the environment, then .env.local and .env,
# as Vite reads them, then the version in apps/mobile/package.json; empty counts as unset.
RELEASE_ROOT="$root" RELEASE_COMMIT="$commit" node --input-type=module -e '
  import { readFileSync, writeFileSync } from "node:fs";
  import { pathToFileURL } from "node:url";
  const root = process.env.RELEASE_ROOT;
  const { loadRootEnv } = await import(pathToFileURL(`${root}/scripts/load-env.ts`).href);
  loadRootEnv();
  const mobile = JSON.parse(readFileSync(`${root}/apps/mobile/package.json`, "utf8"));
  const release = {
    commit: process.env.RELEASE_COMMIT,
    appVersion: process.env.PADVINDER_APP_VERSION || mobile.version,
    build: process.env.PADVINDER_BUILD_NUMBER || "local",
    builtAt: new Date().toISOString(),
  };
  writeFileSync(`${root}/release/release.json`, JSON.stringify(release, null, 2) + "\n");
'

echo "build-release: packing $(basename "$tarball")"
# tar keeps pnpm's relative symlinks. COPYFILE_DISABLE keeps macOS metadata files out.
COPYFILE_DISABLE=1 tar -czf "$tarball" -C "$root" release

echo "build-release: done: release/ is $(du -sh "$release" | awk '{print $1}'), $(basename "$tarball") is $(du -h "$tarball" | awk '{print $1}')"
