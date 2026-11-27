#!/usr/bin/env bash
set -euo pipefail

usage() {
  echo "usage: scripts/desktop-draft-release.sh <windows|mac> [--ref <git ref>] [--upload]" >&2
  exit 2
}

[ $# -ge 1 ] || usage
platform=$1
shift
case "$platform" in windows | mac) ;; *) usage ;; esac

ref=HEAD
upload=0
while [ $# -gt 0 ]; do
  case "$1" in
    --ref) ref=${2:?}; shift 2 ;;
    --upload) upload=1; shift ;;
    *) usage ;;
  esac
done

install_writable_tar_shim() {
  local shim_dir
  shim_dir=$(mktemp -d)
  cat > "$shim_dir/tar" <<'SHIM'
#!/usr/bin/env bash
/usr/bin/tar "$@" || exit $?
while [ $# -gt 0 ]; do
  if [ "$1" = -C ]; then chmod -R u+rwX "$2"; fi
  shift
done
SHIM
  chmod +x "$shim_dir/tar"
  export PATH="$shim_dir:$PATH"
}

prepare_runtime() {
  bun scripts/prepare-remote-desktop-runtime.ts "$1" "$2"
}

install_writable_tar_shim
export GITHUB_TOKEN=${GITHUB_TOKEN:-$(gh auth token)}
source_root=$(git rev-parse --show-toplevel)
sha=$(git -C "$source_root" rev-parse --verify "$ref^{commit}")
build_root="${DESKTOP_DRAFT_BUILD_ROOT:-$source_root/.openbot-build/desktop-draft}/$platform-${sha:0:12}"

rm -rf "$build_root"
git clone --quiet --no-checkout --shared "$source_root" "$build_root"
git -C "$build_root" checkout --quiet --detach "$sha"

version=$(sed -n 's/^  "version": "\(.*\)",/\1/p' "$build_root/package.json" | head -1)
product=$(sed -n 's/^productName: *//p' "$build_root/electron-builder.yml")
tag="desktop-v$version-unsigned"

(
  cd "$build_root"
  bun install --frozen-lockfile
  case "$platform" in
    windows)
      export CSC_IDENTITY_AUTO_DISCOVERY=false
      bun run voice:prepare-runtime
      prepare_runtime win32 x64
      bun run verify:remote-desktop-runtime --windows
      bun scripts/install-cua-driver.ts win32 x64
      bun run build
      edit_flag=()
      if [ -n "${DESKTOP_DRAFT_WINE_DIR:-}" ]; then
        export PATH="$DESKTOP_DRAFT_WINE_DIR/bin:$PATH" WINEPREFIX="${WINEPREFIX:-$HOME/.cache/desktop-draft-wine}" WINEDEBUG=-all
      fi
      command -v wine >/dev/null || edit_flag=(--config.win.signAndEditExecutable=false)
      bunx electron-builder --win nsis --x64 --publish never ${edit_flag[@]+"${edit_flag[@]}"}
      ;;
    mac)
      export CSC_IDENTITY_AUTO_DISCOVERY=false
      bun run voice:prepare-runtime
      bun run build
      for arch in arm64 x64; do
        prepare_runtime darwin "$arch"
        bun run verify:remote-desktop-runtime
        bun scripts/install-cua-driver.ts darwin "$arch"
        bunx electron-builder --mac dmg zip "--$arch" --publish never \
          --config.mac.identity=null --config.mac.notarize=false
      done
      ;;
  esac
)

case "$platform" in
  windows) pattern='*.exe' ;;
  mac) pattern='*.dmg *.zip' ;;
esac
artifacts=()
for glob in $pattern; do
  while IFS= read -r file; do artifacts+=("$file"); done < <(find "$build_root/dist" -maxdepth 1 -type f -name "$glob" ! -name '*.blockmap' | sort)
done
[ ${#artifacts[@]} -gt 0 ] || { echo "no $platform installer in $build_root/dist" >&2; exit 1; }

echo "built from $sha ($product $version):"
ls -l "${artifacts[@]}"
sha256sum "${artifacts[@]}" 2>/dev/null || shasum -a 256 "${artifacts[@]}"

[ "$upload" = 1 ] || exit 0

repo=${DESKTOP_DRAFT_REPO:-AnalystTom/robots-openbot}
[ "$repo" = AnalystTom/robots-openbot ] || { echo "refusing to upload to $repo" >&2; exit 1; }
notes="Unsigned $product $version installers. Built from commit $sha. Draft: not published."
if gh release view "$tag" -R "$repo" >/dev/null 2>&1; then
  [ "$(gh release view "$tag" -R "$repo" --json isDraft -q .isDraft)" = true ] || { echo "release $tag is not a draft" >&2; exit 1; }
  gh release edit "$tag" -R "$repo" --draft --latest=false --notes "$notes"
else
  gh release create "$tag" -R "$repo" --draft --latest=false --target "$sha" --title "$product $version (unsigned, draft)" --notes "$notes"
fi
gh release upload "$tag" -R "$repo" --clobber "${artifacts[@]}"
gh release view "$tag" -R "$repo" --json url,isDraft,assets -q '{url,isDraft,assets:[.assets[]|{name,size}]}'
