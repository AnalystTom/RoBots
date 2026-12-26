# First-run journeys

Run from the repository root on Linux with Bun and Node 24.

```sh
bun install --frozen-lockfile
bun run build
bun run test:e2e:replay
```

The replay command installs the locked journey dependencies, checks the journey types, and installs Chromium headless shell. Then it runs the journeys in an isolated network (`scripts/e2e/local-network.sh`): loopback and one host-local WebRTC address, with no external route. Chromium stops all open requests with `net::ERR_NETWORK_CHANGED` when a network interface of the computer changes, also requests to `127.0.0.1`. On a shared CI computer, Docker containers add and remove interfaces all the time, and a stopped request of the web client stops the page load. In the isolated network, the journeys do not see these changes. The journeys write their temporary files in memory, not on the disk: the temporary folder (`TMPDIR`, at most 2 GB) and `scripts/e2e/.e2e/results` (at most 1 GB) are private in-memory folders inside the isolated network. They hold the account database, the Electron and Chromium profiles and the raw Playwright output. On a shared CI computer with a full disk, database writes on the disk stalled for seconds. The journeys also run in their own process namespace: when they end, fail or are stopped, every process they started stops and the in-memory folders are freed. Write reports outside the temporary folder; the command refuses a report folder inside it. This requires Linux user, network, mount and process namespaces and `ip` from iproute2. It starts the local account service with a fresh database and starts Electron with a fresh profile and the fake Codex provider.

The browser journeys load the production build of the web client, the same files that `openbot.run/app` serves. The command builds it once with `bun run --cwd apps/auth-api build:web` and serves `apps/web/dist` with `wrangler dev` and `apps/web/wrangler.jsonc`, so the headers and page handling match production. The local account service sends `/app` and `/app-assets/` to that server, like the `openbot.run/app*` route. A reload then makes about 10 network requests instead of about 2,500 Vite development modules, so the journeys still pass on a busy CI computer. A sample run with `--sample-surface=desktop` or `--sample-surface=joined` skips the build. Electron uses Ozone headless. The command writes reports to `.openbot-build/e2e-journeys/`. Set `OPENBOT_E2E_OUTPUT` to change the report directory.

The journeys use a separate npm lockfile. The root Node type check uses the Bun lockfile and does not include this suite. To check only the journey types, run:

```sh
npm ci --prefix scripts/e2e --no-audit --no-fund
bun scripts/type-checker.ts --noEmit -p scripts/e2e/tsconfig.json
```

The sign-in test uses e2e recordings and locator assertions. The existing desktop tests use Playwright over CDP for Electron's `openbot-app://` renderer. The sample prompt journeys use the pinned e2e library with Playwright for standalone Electron, a joined Electron peer, desktop Chromium, and touch Chromium. The browser uses the local Signal service and desktop host. Every journey uses disposable accounts and development codes from the local service.

To check that the journeys do not see network changes, run them on a simulated busy computer: `bash scripts/e2e/busy-host-network.sh bun scripts/journeys-e2e.ts`. It adds and removes a network interface every second. Install the locked dependencies and Chromium before this check, and do not pass `--install-browser` or `--record`.

Add `--sample-prompt-only` to run only the sample journeys. Add `--repeat-sample-prompt` to run ten rounds without retries. The JSON reports record the visible user messages and the fake provider inputs.

Install the e2e package and sign in to Claude Code before you record the web steps. Recording needs the model service, so `--record` runs in the network of the computer.

```sh
npm ci --prefix scripts/e2e --no-audit --no-fund
bun scripts/journeys-e2e.ts --record --install-browser
bun run test:e2e:replay
```

The recording executor uses Haiku. The replay executor fails if a step needs a model. Commit changes to `.e2e/cache/` with the test that uses them.
