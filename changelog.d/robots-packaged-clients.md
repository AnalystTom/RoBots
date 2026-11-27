### Added

- `bun run build:robots-mac --server=<machine>.<tailnet>.ts.net` builds "RoBots Team.app" (its own bundle id and profile folder, apart from other RoBots and OpenBot apps) that signs in to that RoBots server without any setting at start. Starting the app with `OPENBOT_AUTH_API_URL` still chooses another service. The app does not update itself from OpenBot releases.
