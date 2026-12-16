# Upstream branding removal: live proof

These checks ran on a Linux test machine against the built app (`bun run build` output of this branch at `ebd648289aa3c8479fa2127b5e859cde8aedba8f`). The desktop app ran under Xvfb with a throwaway profile, and the web client ran in headless Chromium. macOS was not tested.

Shared conditions:

- **Account:** a local copy of the account service (`scripts/e2e-local-auth-api.ts`). It was started from this branch, so it also served this branch's web client at `/app`. Sign-in used a new disposable `@example.test` address and the development sign-in code.
- **Provider:** the fake Codex CLI (`scripts/dev-automation/bench-fake-codex.ts`).
- **External links:** nothing was opened or posted. On desktop, a stub `xdg-open` placed first on `PATH` only recorded the URL it was given. In the web client, every navigation to another host was recorded and aborted before any request left the machine.

## Before and after

| | main (`0990831819`) | This branch |
|---|---|---|
| Web client sidebar | Card "Pull up a chair. … Join the community on Discord and X." with "Join the Discord" and X buttons (`01-before-main-web-sidebar.png`) | No community card, and no Discord or X text (`02-after-web-sidebar.png`) |

## Results on this branch

| Scenario | Result |
|---|---|
| Desktop sidebar after sign-in | No Discord or community text, and no `sidebar-community` element (`04-after-desktop-sidebar.png`). |
| Desktop Help menu | Three "What's new" items, then Full changelog, Guides, What are credits?, Report a problem. No Discord item (`05-after-desktop-help-menu.png`). |
| Desktop Help clicks, through the real handler | Full changelog: `https://github.com/AnalystTom/RoBots/releases`. Guides: `https://openbot.run/guides`. Report a problem: `https://github.com/AnalystTom/RoBots/issues/new?template=bug_report.yml&platform=Linux&…` (a prefilled form; nothing was submitted). |
| Desktop `feedback` destination (preload `openExternal`, real main-process handler) | Opens exactly `https://github.com/AnalystTom/RoBots/issues`, with no prefilled text. |
| Desktop `discord` and `message` destinations | Both are rejected with `Unknown external destination.`, and nothing is opened. |
| Web client sidebar after sign-in | No Discord, X or community text (`02-after-web-sidebar.png`). |
| Web client Help menu | The same items as desktop. No Discord item (`03-after-web-help-menu.png`). |
| Web client Help clicks | Report a problem: `https://github.com/AnalystTom/RoBots/issues/new?template=bug_report.yml&platform=Web+client`. Full changelog: `https://github.com/AnalystTom/RoBots/releases`. |
| Web client `feedback` destination | Not reachable from the web UI. Only Help menu links and provider setup links call `openWebDestination`, and none of them passes `feedback`. Not driven live. |
| Sample-prompt sender note | `bun scripts/journeys-e2e.ts --sample-prompt-only` passed on desktop, browser, phone and joined. The provider received `This message is from member <recorded sender id>.` and then the sample text. |
| `06-desktop-links.mp4` | 95 s screen recording of the desktop run: sign-in, sidebar, Help menu and the link checks. |

## Upstream destinations still in the desktop map

Every destination in the desktop `EXTERNAL_DESTINATIONS` map was opened once through the real handler, with the stub recording the URL. Except for Guides, these are not reachable from any visible UI. The social links are used only by the unimported `social-follow-prompt.tsx`. They are left unchanged for the owner to decide:

- `guides` → `https://openbot.run/guides`. This one is reachable from Help → Guides on desktop and web.
- `x` → `https://x.com/OpenBot_`; `threads`, `instagram`, `tiktok` → `@openbot.run`; `linkedin` → `company/openbot-si`; `reddit` → `r/OpenBot_`.
- `x-post`, `threads-post`, `reddit-post` (draft text names openbot.run); `linkedin-post`, `facebook-post` (share `https://openbot.run`).
- `hosted-server-contact` → `mailto:hello@openbot.run`.
- Not marked upstream by name, but probably upstream accounts: `facebook` → `profile.php?id=61595425259628`, and `grok-bot-export` → `https://x.ai/bot/pOUBH2kQK8CKvM7nW8stG`.
- `chrome-extension` (Chrome Web Store `…/openbot/…`) and `mac-screen-recording` were not opened. They launch Chrome or macOS settings instead of `xdg-open`.
