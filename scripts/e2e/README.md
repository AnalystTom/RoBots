# First-run journeys

Run from the repository root on Linux with Bun and Node 24.

```sh
bun install --frozen-lockfile
bun run build
bun run test:e2e:replay
```

The replay command installs the locked e2e package and Chromium headless shell. It starts the local account service with a fresh database and starts Electron with a fresh profile and the fake Codex provider. Electron uses Ozone headless. The command writes reports to `.openbot-build/e2e-journeys/`. Set `OPENBOT_E2E_OUTPUT` to change the report directory.

The web test uses e2e recordings and locator assertions. The desktop tests use Playwright over CDP for Electron's `openbot-app://` renderer. Both use synthetic accounts and development codes from the local service.

Install the e2e package and sign in to Claude Code before you record the web steps.

```sh
npm ci --prefix scripts/e2e --no-audit --no-fund
bun scripts/journeys-e2e.ts --record --install-browser
bun run test:e2e:replay
```

The recording executor uses Haiku. The replay executor fails if a step needs a model. Commit changes to `.e2e/cache/` with the test that uses them.
