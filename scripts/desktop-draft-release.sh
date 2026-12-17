#!/usr/bin/env bash
set -euo pipefail

usage() {
  echo "usage: scripts/desktop-draft-release.sh <windows|mac> <build|upload>" >&2
  exit 2
}

fail() {
  echo "$*" >&2
  exit 1
}

[ $# -eq 2 ] || usage
platform=$1
mode=$2
case "$platform" in windows | mac) ;; *) usage ;; esac
case "$mode" in build | upload) ;; *) usage ;; esac

repo=AnalystTom/RoBots
source_root=$(git rev-parse --show-toplevel)
sha=$(git -C "$source_root" rev-parse --verify 'HEAD^{commit}')
build_root="$source_root/.openbot-build/desktop-draft/$platform-${sha:0:12}"

clone_source() {
  rm -rf "$build_root"
  git clone --quiet --no-checkout --shared "$source_root" "$build_root"
  git -C "$build_root" checkout --quiet --detach "$sha"
}

read_metadata() {
  version=$(PKG="$build_root/package.json" node -p 'JSON.parse(require("fs").readFileSync(process.env.PKG, "utf8")).version ?? ""')
  product=$(sed -n 's/^productName: *//p' "$build_root/electron-builder.yml")
  [ -n "$version" ] || fail "no version in $build_root/package.json"
  [ -n "$product" ] || fail "no productName in $build_root/electron-builder.yml"
  version_tag="desktop-v$version-unsigned"
  commit_tag="desktop-v$version-${sha:0:7}-unsigned"
}

build_installers() (
  cd "$build_root"
  bun install --frozen-lockfile
  export CSC_IDENTITY_AUTO_DISCOVERY=false
  publish_flags=(
    --publish never
    --config.publish.provider=github
    --config.publish.owner=AnalystTom
    --config.publish.repo=RoBots
    --config.publish.releaseType=draft
  )
  case "$platform" in
    windows)
      edit_flag=()
      case "$(uname -s)" in
        MINGW* | MSYS* | CYGWIN*)
          win_sys32=$(cygpath -u "${SYSTEMROOT:-C:\\Windows}/System32" 2>/dev/null || true)
          [ -n "$win_sys32" ] && export PATH="$win_sys32:$PATH"
          ;;
        *) command -v wine >/dev/null || edit_flag=(--config.win.signAndEditExecutable=false) ;;
      esac
      bun run voice:prepare-runtime --platform=win32 --arch=x64
      bun scripts/prepare-remote-desktop-runtime.ts win32 x64
      bun run verify:remote-desktop-runtime --windows
      bun scripts/install-cua-driver.ts win32 x64
      bun run build
      bunx electron-builder --win nsis --x64 "${publish_flags[@]}" ${edit_flag[@]+"${edit_flag[@]}"}
      ;;
    mac)
      bun run build
      for arch in arm64 x64; do
        rm -rf build/remote-desktop-runtime/darwin .openbot-build/voice/runtime
        bun run voice:prepare-runtime --platform=darwin --arch="$arch"
        bun scripts/prepare-remote-desktop-runtime.ts darwin "$arch"
        bun run verify:remote-desktop-runtime --arch="$arch"
        bun scripts/install-cua-driver.ts darwin "$arch"
        bunx electron-builder --mac dmg zip "--$arch" "${publish_flags[@]}" \
          --config.mac.identity=null --config.mac.notarize=false
      done
      ;;
  esac
)

collect_artifacts() {
  case "$platform" in
    windows) patterns=('*.exe') ;;
    mac) patterns=('*-arm64.dmg' '*-arm64.zip' '*-x64.dmg' '*-x64.zip') ;;
  esac
  artifacts=()
  local pattern file
  local -a matches
  for pattern in "${patterns[@]}"; do
    matches=()
    while IFS= read -r file; do matches+=("$file"); done < <(find "$build_root/dist" -maxdepth 1 -type f -name "$pattern")
    [ ${#matches[@]} -eq 1 ] || fail "expected one $pattern in $build_root/dist, found ${#matches[@]}"
    artifacts+=("${matches[0]}")
  done
}

draft_state() {
  local filter
  filter=".[] | select(.tag_name == \"$1\") | \"\(.draft) \(.target_commitish)\""
  gh api --paginate "repos/$repo/releases" -q "$filter"
}

draft_of_sha() {
  local is_draft target
  read -r is_draft target <<<"$1"
  [ "$is_draft" = true ] && [ "$target" = "$sha" ]
}

ensure_tag_for_sha() {
  local notes="Unsigned $product $version installers. Built from commit $sha. Draft: not published."
  local state
  state=$(draft_state "$1") || fail "cannot read the releases of $repo"
  if [ -z "$state" ]; then
    gh release create "$1" -R "$repo" --draft --latest=false --target "$sha" --title "$product $version (${sha:0:7}, unsigned, draft)" --notes "$notes" || true
    local attempt
    for attempt in 1 2 3 4 5; do
      state=$(draft_state "$1") || fail "cannot read the releases of $repo"
      [ -n "$state" ] && break
      sleep "$attempt"
    done
    [ -n "$state" ] || fail "cannot create draft $1"
  fi
  draft_of_sha "$state"
}

ensure_draft() {
  tag=$version_tag
  if ! ensure_tag_for_sha "$tag"; then
    tag=$commit_tag
    ensure_tag_for_sha "$tag" || fail "release $tag is not a draft of $sha; rerun the upload"
  fi
}

upload_draft() {
  [ -f "$build_root/package.json" ] || fail "no $platform build for $sha; run the build mode first"
  read_metadata
  collect_artifacts
  ensure_draft
  gh release upload "$tag" -R "$repo" --clobber "${artifacts[@]}"
  gh release view "$tag" -R "$repo" --json url,isDraft,assets -q '{url,isDraft,assets:[.assets[]|{name,size}]}'
}

if [ "$mode" = upload ]; then
  upload_draft
  exit 0
fi

clone_source
read_metadata
build_installers
collect_artifacts

echo "built from $sha ($product $version):"
ls -l "${artifacts[@]}"
sha256sum "${artifacts[@]}" 2>/dev/null || shasum -a 256 "${artifacts[@]}"
