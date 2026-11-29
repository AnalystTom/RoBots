# Desktop draft releases

The workflows `Desktop draft (windows)` and `Desktop draft (mac)` build unsigned installers and attach them to a DRAFT GitHub release on `AnalystTom/robots-openbot`. They never publish, never mark a release latest, and never upload to the upstream OpenBot release or update channels. The build downloads pinned, sha-checked build inputs from upstream sources (npm, GitHub and Hugging Face): the voice runtime and models, the cua-driver asset and the remote-desktop runtime listed in `native-runtime.lock.json`. None of them is a RoBots release or update channel.

## Rules

- Windows: NSIS `.exe` x64, built on `bigmachine1` (`[self-hosted, ci-linux]`).
- macOS: arm64 and x64 `.dmg` and `.zip`, unsigned, no notarisation, no signing keys. Built only on the self-hosted Mac (`[self-hosted, macOS, ARM64, ci-macos]`). No GitHub-hosted runners.
- Each job has two steps. `build` runs with no token in its environment. `upload` is the only step with `GH_TOKEN`, and it only runs `gh release` on the files the build made.
- Each platform has its own concurrency group (`desktop-draft-mac`, `desktop-draft-windows`). A queued Mac run never blocks Windows.
- The build always uses the commit that is checked out (`HEAD`).
- Drafts are keyed by commit. The draft `desktop-v<version>-unsigned` is used when it does not exist or is a draft of this commit. Otherwise the run uses `desktop-v<version>-<shortsha>-unsigned`. Two runs for the same commit reuse one draft. A run never changes a draft built from another commit, and never touches a published release.
- Draft builds override the publish block of `electron-builder.yml` on the command line (provider `github`, owner `AnalystTom`, repo `robots-openbot`, release type `draft`), so the installers never point at the upstream update feed. `electron-builder.yml` is unchanged.
- The product name comes from `electron-builder.yml` (`productName`). It is `OpenBot` until the RoBots rebrand PR (https://github.com/AnalystTom/robots-openbot/pull/9) merges. Build new drafts from main only after the rebrand PR merges; until then use the `robots/brand` line.
- To sign-and-edit the Windows `.exe` with Wine, put `wine` on `PATH`. Without Wine the script builds with `--config.win.signAndEditExecutable=false`.
- The remote desktop runtime archive extracts with read-only modes, so the installer makes its extracted tree user-writable (`chmod -R u+rwX`, scoped to the temporary extraction) and asserts it. On native Windows hosts this step is skipped because file modes do not apply; every build path runs on Linux.
- The script fails before any build command if `package.json` has no version or `electron-builder.yml` has no `productName`.
- The upload fails unless the build produced the full set: one `.exe` on Windows; one `arm64` and one `x64` `.dmg` and `.zip` on macOS.
- Each macOS arch is built from its own runtime. Before each arch the script clears `build/remote-desktop-runtime/darwin` and `.openbot-build/voice/runtime`, prepares that arch's voice runtime (`voice:prepare-runtime --platform=darwin --arch=<arch>`) and remote-desktop runtime, and verifies the remote-desktop runtime with `--arch=<arch>`. Each `.dmg` and `.zip` therefore carries only its own runtimes.
- The Windows build prepares the win32 x64 voice runtime (`--platform=win32 --arch=x64`), so the `.exe` carries the Windows DLLs. The Linux build host's `.so` files are never packed into it.

## Mac runner: registration

The owner does these steps. The Mac download stays held until the runner shows Idle.

Labels: `self-hosted`, `macOS`, `ARM64` (GitHub adds these three) and `ci-macos` (you add it). `ci-macos` is the Mac match of `ci-linux`. The proposal for the macOS label set is [AnalystTom/ci PR #1](https://github.com/AnalystTom/ci/pull/1), which adds it to the README "Runner label" section. This repo does not edit `ci`.

### 1. Prepare the Mac

1. Install Xcode command line tools: `xcode-select --install`.
2. Install Bun 1.4.2 and Node. The workflow runs `setup-bun`, which installs both if they are missing.
3. Keep at least 30 GB free. The build is heavy.
4. Install `gh`. The upload step passes the workflow token to it.

### 2. Download the runner

1. Open https://github.com/AnalystTom/robots-openbot/settings/actions/runners/new?os=macos&arch=arm64
2. Run the three commands shown: `mkdir actions-runner && cd actions-runner`, the `curl` download, and `tar xzf`.
3. The page shows a short-lived token. Copy it for step 3.

### 3. Configure with the labels

```bash
./config.sh --url https://github.com/AnalystTom/robots-openbot \
  --token <TOKEN> \
  --name mac-robots-openbot \
  --labels ci-macos \
  --work _work
```

Do not add other labels. Press Enter for the default runner group.

### 4. Run as a service

```bash
./svc.sh install
./svc.sh start
./svc.sh status
```

The service starts when the owner logs in.

### 5. Verify it shows Idle

1. Open https://github.com/AnalystTom/robots-openbot/settings/actions/runners
2. `mac-robots-openbot` must show **Idle**, with labels `self-hosted`, `macOS`, `ARM64`, `ci-macos`.
3. Or run: `gh api repos/AnalystTom/robots-openbot/actions/runners --jq '.runners[]|{name,status,busy,labels:[.labels[].name]}'`

### 6. Record it in the ci fleet (on bigmachine1)

The fleet manifest reads `~/actions-runners` on bigmachine1, so a runner on the Mac is not in it. Run this step only if the fleet should list the Mac:

```bash
cd ~/DEV/ci
node bin/fleet.mjs snapshot
git diff runners/fleet.json
node bin/fleet.mjs check
```

`snapshot` lists only runners in `~/actions-runners` on bigmachine1, so it does not add the Mac. To list the Mac, add its entry by hand (`dir`, `repo`, `name`, `labels`) and teach `check` to skip the directory test. That change belongs to the `ci` repo.

### 7. Release the hold

After step 5, run the workflow: Actions > "Desktop draft (mac)" > Run workflow. It builds arm64 and x64 `.dmg` and `.zip`, unsigned, and attaches them to the DRAFT release. It does not publish.

## Run the release script locally

```bash
scripts/desktop-draft-release.sh mac build    # build into .openbot-build/desktop-draft, prints artifacts and SHA-256
scripts/desktop-draft-release.sh mac upload   # attach the built installers to the draft (needs a prior build)
```

Replace `mac` with `windows` for the `.exe`. The `upload` mode needs `gh` authenticated for `AnalystTom/robots-openbot`.

`scripts/desktop-draft-check.ts` (`bun run check:desktop-draft`) parses both workflows and checks the runners, the concurrency groups and that only the upload step has a token. It then runs the script against fake `gh`, `bun` and `bunx` binaries. It asserts the `gh` calls, the publish overrides, that upload never builds, the race between two creates, and that an empty version stops the build. It runs the release script in a throwaway clone under `.openbot-build/`, which it removes afterwards, so a real build in `.openbot-build/desktop-draft` is never touched.
