export interface BrandAllowance {
  id: string;
  reason: string;
  files: RegExp;
  text: RegExp;
}

export interface BrandExclusion {
  id: string;
  reason: string;
  files: RegExp;
}

export const USER_VISIBLE_ROOTS: readonly string[] = [
  "src",
  "packages",
  "apps",
  "resources",
  "marketplace",
  "remote/api/src",
  "build",
  "scripts/install-server.sh",
  "electron-builder.yml",
  "package.json",
  "docker",
  ".github/ISSUE_TEMPLATE",
  ".github/PULL_REQUEST_TEMPLATE.md",
  "README.md",
  "CONTRIBUTING.md",
  "SECURITY.md",
  "SUPPORT.md",
  "docs",
  "scripts/hosting",
];

export const BRAND_EXCLUSIONS: readonly BrandExclusion[] = [
  {
    id: "tests-and-fixtures",
    reason: "Tests, stories, wire fixtures and migrations never reach a user; fixtures and migrations are frozen.",
    files: /\.test\.(ts|tsx)$|(^|\/)(stories|fixtures|migrations)\/|\/(scripts|test|e2e)\/|-e2e\.ts$/,
  },
  {
    id: "vendored-code",
    reason: "Vendored third-party code and licenses keep their upstream text.",
    files: /^packages\/whatsapp\/|^build\/licenses\/|(^|\/)(vendor|node_modules)\//,
  },
  {
    id: "developer-docs",
    reason: "Developer documentation, agent instructions and release-note history of the upstream-synced repository.",
    files:
      /(^|\/)(AGENTS|CLAUDE|DESIGN|CHANGELOG)\.md$|^(?:[^/]+\/)+(?:README|CONTRIBUTING)\.md$|(^|\/)changelog\.d\/|^apps\/mobile\/CAMERA-PERFORMANCE\.md$/,
  },
  {
    id: "privacy-policy-upstream",
    reason:
      "The upstream OpenBot privacy policy: a legal document about the upstream operator. Renaming it would misstate who runs the service. RoBots needs its own policy, written by the owner.",
    files: /^PRIVACY\.md$/,
  },
  {
    id: "build-input-pins",
    reason:
      "Build-time native dependency pins: the remote desktop runtime lock and its installer. They pin upstream release assets and are build inputs like a package pin, not a user update channel. No RoBots-hosted copy exists yet; retarget them when RoBots publishes the runtime release.",
    files: /^(native-runtime\.lock\.json|scripts\/install-remote-desktop-runtime\.ts)$/,
  },
  {
    id: "nix-package",
    reason:
      "The Nix package installs upstream OpenBot release builds. No RoBots release is published to point it at; retarget it when a published release exists.",
    files: /^nix\//,
  },
  {
    id: "legal-pages-upstream",
    reason:
      "The legal pages (terms, privacy policy, DPA, CLA, commercial license) describe the upstream operator. The owner replaces them with RoBots pages, as for PRIVACY.md.",
    files:
      /^apps\/auth-api\/src\/(content\/(cla|commercial-license|dpa|privacy-policy|terms)\.tsx|components\/legal\/|routes\/(cla|commercial-license|commerciallicense|dpa|privacy-policy|privacy|terms)\.tsx)/,
  },
  {
    id: "slack-launch-checklist",
    reason:
      "The upstream launch checklist of the Slack app: app ids, review answers and launch steps. It is outside the shipped UI.",
    files: /^apps\/slack-app\/LAUNCH\.md$/,
  },
  {
    id: "published-marketplace-catalog",
    reason:
      "Team catalog data published to the marketplace. Rewording needs `bun run marketplace:build` and a publish, which is a deploy.",
    files: /^marketplace\/production-catalog\//,
  },
];

export const BRAND_ALLOWLIST: readonly BrandAllowance[] = [
  {
    id: "wire-headers",
    reason:
      "HTTP header names of the Team API, the account service, Signal, the site router and the browser client. Hosts and clients in the 60 day support window and the deployed services read them, so a rename breaks the wire protocol.",
    files: /./,
    text: /(?:X-|")OpenBot-(Logo-Version|Host-Token|Host-Id|Host|Hosting-Developer-Key|Protocol-Version|App-Version|Capabilities|Absent-Capabilities|Timestamp|Signature|Delivery-Id|Browser|Picture-Source|WebRTC-Session|Remote|Client-Kind|D1-Bookmark|Auth-Event-Stored?|Signal-Forward(?:-[A-Za-z]+)?|Handoff(?:-[A-Za-z]+)?|Page-Cache-(?:Control|Vary)|Cached-At|Block|Route|Reconnect|Google-(?:Daily-Units|Units-Today))\b/,
  },
  {
    id: "user-agent",
    reason: "User-Agent strings that third-party services receive. No user reads them.",
    files: /./,
    text: /"User-Agent"\s*:\s*"OpenBot[\w./-]*(?: \([^"]*\))?"|\$1 OpenBot\/\$\{appVersion\}/,
  },
  {
    id: "data-paths",
    reason:
      "Folders on disk: the user data folder of the packaged app (pinned to RoBots so existing profiles carry over), ~/OpenBot/Agents, ~/OpenBot/Shared, /opt/OpenBot, the macOS host manager folder, the Windows install folders. A rename would hide the data of an existing install, and migrations are irreversible.",
    files: /./,
    text: /OpenBot\/(?:Shared|Agents|Bots|Sites|Servers|HostManager|hosted|staged)|"OpenBot", "(?:automation|provider-runtimes|openbot-dev-instances|dev|Servers)"|join\((?:homedir\(\)|homePath|home), "OpenBot"\)|(?<![\w.:/-])\/opt\/OpenBot\b|Application Support\/OpenBot|\$(?:PROFILE|APPDATA)\\OpenBot\b|"~\/OpenBot|segment === "OpenBot"|~\/OpenBot|\.config\/OpenBot|\}\/OpenBot|USER_DATA_DIRECTORY_NAME = "OpenBot"|OpenBot\\\/Shared/,
  },
  {
    id: "native-module-names",
    reason:
      "Class, pod and package names of the native iOS and Android modules. They are internal ids; a rename makes a new native runtime version and breaks upstream syncs.",
    files: /^apps\/mobile\/(modules|plugins)\//,
    text: /OpenBot(?:AppGroup|AppIcon|AppLock|AppShortcuts|BackgroundRefresh|ComposerPaste|Intent|MessagingService|QuickActions|RemoteViewerProxy|ShareExtension|ShareFiles|ShareKeychainGroup|Shortcuts|Speech|ThemeSnapshot)\b|s\.(?:author|summary)\s*=\s*'[^']*OpenBot/,
  },
  {
    id: "slack-and-discord-handle",
    reason:
      "The Slack and Discord apps keep the registered name @OpenBot until RoBots registers its own apps. The text names the handle that people type.",
    files:
      /^src\/backend\/messaging\/(slack|discord)\/|^remote\/api\/src\/discord-|^packages\/i18n\/src\/messages\/[a-z]{2}(?:-Hant)?\/(connector|mobile\/server)\.ts$/,
    text: /@OpenBot|"OpenBot"/,
  },
  {
    id: "slack-app-manifests",
    reason:
      "The Slack app manifests of the app registered upstream. A RoBots Slack app needs a new registration in Slack, and until then the registered name stays.",
    files: /^apps\/slack-app\/(production|development)\/manifest\.json$/,
    text: /"(?:name|display_name)": "OpenBot(?: \(dev\))?"|Your OpenBot agents in Slack\. Mention @OpenBot or send it a direct message\./,
  },
  {
    id: "social-handles",
    reason:
      "Names of the upstream social accounts. The prompts that point users to them are removed from the app (REMOVED_SURFACES in scripts/robots-brand.ts).",
    files: /^packages\/ui\/src\/features\/social-follow\//,
    text: /handle: "(?:@|r\/)?OpenBot_?"/,
  },
  {
    id: "dev-profile-names",
    reason: "Names of developer profiles and instance folders (`OpenBot Dev`). They exist only in unpackaged builds.",
    files: /^src\/main\/development-(profile|runtime-directory)\.ts$/,
    text: /"OpenBot Dev(?: Test Client)?"|"OpenBot", "(?:openbot-dev-instances|dev)"/,
  },
  {
    id: "installer-data-folders",
    reason:
      "The Windows installer and the macOS and Linux host files look for the folders and file names of earlier installs. The macOS host manager and the AppArmor profile use the upstream install folder.",
    files: /^build\/(installer\.nsh|macos\/host-updates\/|linux\/openbot\.apparmor)/,
    text: /\$(?:PROFILE|APPDATA)\\OpenBot\b|(?<![\w.:/-])\/Library\/Application Support\/OpenBot\b|(?<![\w.:/-])opt\/OpenBot\b/,
  },
  {
    id: "internal-identifiers",
    reason:
      "Identifiers that no user reads: the Dynamic Island font family, the client hint for the account service, the Antigravity WSL distro name, the upstream repository constant of the comparison page.",
    files: /./,
    text: /OpenBot Greeting Emoji|LINK_CLIENT_HINT = "OpenBot"|WSL_DISTRO_NAME: "OpenBot"|\bOPENBOT\b = "https:\/\/github\.com|\$\{OPENBOT\}|url: OPENBOT/,
  },
  {
    id: "docs-install-names",
    reason:
      "Names that the installed app and its files keep. The release artifacts are RoBots-*. This allowance covers the app bundle (OpenBot.app), the host installer named OpenBot-Host-*, the data folders under the user, system and Windows roots, the user-agent token, the development profiles named in backticks, the wire headers and the OpenPanel analytics project. The host manager and the install scripts find them by these names until RoBots changes them.",
    files: /^(README\.md|CONTRIBUTING\.md|docs\/.*\.md)$/,
    text: /OpenBot\.app\b|OpenBot-Host-|__system__\/opt\/OpenBot\b|OpenBot\/(?=[`<])|(?<![\w.:/-])\/(?:opt|data)\/(?:\.config\/)?OpenBot\b|~\/OpenBot\b|\.config\/OpenBot\b|appData\/OpenBot\b|Application Support\/OpenBot\b|Caches\/OpenBot\b|Contents\/MacOS\/OpenBot\b|(?:%[A-Z]+%|\$env:[A-Z]+|[A-Z]:)\\+(?:Programs\\+)?OpenBot(?:\\+OpenBot)?\b|`OpenBot Dev[^`]*`|`X-OpenBot-\*`|Openbot OpenPanel\b/,
  },
  {
    id: "messaging-handles",
    reason:
      "The Slack and Discord app handle that people type. The registered apps keep the name @OpenBot until RoBots registers its own apps.",
    files: /^docs\/(messaging|architecture\/channels-and-messaging)\.md$/,
    text: /@OpenBot\b/,
  },
  {
    id: "install-script-variable",
    reason:
      "The shell variable that holds the path of the installed command-line tool in the server install script. No user reads it.",
    files: /^scripts\/install-server\.sh$/,
    text: /(?:^|\$)OPENBOT\b/,
  },
  {
    id: "firewall-chain",
    reason: "The iptables chain of the Docker instances firewall. It exists on installed hosts, and no user reads it.",
    files: /^(docker\/instances\/openbot-firewall|docs\/docker\.md)$/,
    text: /OPENBOT-EGRESS/,
  },
];
