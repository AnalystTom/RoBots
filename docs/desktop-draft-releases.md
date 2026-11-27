# Desktop draft releases

The workflows `Desktop draft (windows)` and `Desktop draft (mac)` build unsigned installers and attach them to a DRAFT GitHub release on `AnalystTom/robots-openbot`. They never publish, never mark a release latest, and never touch the upstream OpenBot release or update channels.

## Rules

- Windows: NSIS `.exe` x64, built on `bigmachine1` (`[self-hosted, ci-linux]`).
- macOS: arm64 and x64 `.dmg` and `.zip`, unsigned, no notarisation, no signing keys. Built only on the self-hosted Mac (`[self-hosted, macOS, ARM64, ci-macos]`). No GitHub-hosted runners.
- Both workflows use one concurrency group, `desktop-draft-release`, so they never write the same draft at once.
- The build always uses the commit that is checked out (`HEAD`). The workflow `ref` input selects that checkout.
- The GitHub token is removed before any build command runs. Only the upload uses it.
- One draft exists per version (`desktop-v<version>-unsigned`). A later run for the same commit adds its installers to that draft. A run for another commit fails and does not change the draft.
- The product name comes from `electron-builder.yml` (`productName`). It is `OpenBot` until the RoBots rebrand (`robots/brand`) merges. Installers built from `main` carry RoBots names only after that merge.
- `DESKTOP_DRAFT_WINE_DIR` (optional) puts a Wine install first on `PATH` and sets `WINEPREFIX` (default `~/.cache/desktop-draft-wine`). Set it on a Linux runner to sign-and-edit the `.exe` with Wine. Without Wine the script builds with `--config.win.signAndEditExecutable=false`.

## Mac runner: registration

The owner does these steps. The Mac download stays held until the runner shows Idle.

Labels: `self-hosted`, `macOS`, `ARM64` (GitHub adds these three) and `ci-macos` (you add it). `ci-macos` is the Mac match of `ci-linux`. The `ci` repo has no macOS label set today. The change to add it is routed separately to `AnalystTom/ci`; this repo does not edit `ci`.

### 1. Prepare the Mac

1. Install Xcode command line tools: `xcode-select --install`.
2. Install Bun 1.4.2 and Node. The workflow runs `setup-bun`, which installs both if they are missing.
3. Keep at least 30 GB free. The build is heavy.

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

The service starts at login and restarts after a reboot.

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
scripts/desktop-draft-release.sh mac            # build only, prints artifacts and SHA-256
scripts/desktop-draft-release.sh mac --upload   # build, then create or update the draft
```

Replace `mac` with `windows` for the `.exe`. The `--upload` path needs `gh` authenticated for `AnalystTom/robots-openbot`.

`scripts/desktop-draft-check.ts` (`bun run check:desktop-draft`) checks the workflow runners and concurrency group, and runs the release script against fake `gh`, `bun` and `bunx` binaries. It asserts the `gh` calls, that the build never sees `GH_TOKEN`, and that a draft from another commit is refused.
