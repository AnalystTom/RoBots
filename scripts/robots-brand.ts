import { spawnSync } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { ROBOTS_COLORS, ROBOTS_VARIANT_ANTENNA, robotsMonoMarkSvg } from "@openbot/brand/robots-mark";
import { APP_LOGO_COLOR_HEX, DEFAULT_APP_LOGO_COLOR } from "@openbot/contracts/app-logo-color";
import { createOpenBotLogger } from "@openbot/logging";
import { brandProblems, scanVisibleBrand, writeBrandReport } from "./robots-brand-guard";
import {
  ADAPTIVE_FOREGROUND,
  BRAND_NAME,
  CODE_FILE,
  DESKTOP_ICON,
  type ExplicitEdit,
  FULL_BLEED_ICON,
  icnsFile,
  icoFile,
  iconSvg,
  isEnglishText,
  MACOS_ICON,
  MARK_ONLY,
  type PlannedFile,
  png,
  ROOT,
  rebrandProse,
  renamed,
  renderSvg,
  replaced,
  robotsRepositoryUrls,
  type TextScope,
  UPSTREAM_NAME,
  UPSTREAM_REPOSITORY,
} from "./robots-brand-overlay";
import { planSiteAssets, SITE_EXPLICIT_EDITS, SITE_TEXT_SCOPES } from "./robots-brand-site";

const CATALOG_DIRECTORY = "packages/i18n/src/messages";
const CATALOG_LOCALES = [
  "ar",
  "de",
  "en",
  "es",
  "fr",
  "he",
  "it",
  "ja",
  "ko",
  "nl",
  "pl",
  "pt",
  "ru",
  "th",
  "tr",
  "zh",
  "zh-Hant",
];
const WEAR_SOURCE = "apps/mobile/wear/src/main/java/run/openbot/mobile/wear";
const logger = createOpenBotLogger("robots-brand");

const DEV_HOST_NAME = "RoBots Dev Host";
const APP_ICON_PREVIEW_MARK = "apps/mobile/assets/icons/app-icon-preview-mark.png";

const EXPLICIT_EDITS: readonly ExplicitEdit[] = [
  renamed("package.json", `"productName": "OpenBot",`),
  renamed("electron-builder.yml", "productName: OpenBot"),
  renamed("electron-builder.yml", "  - name: OpenBot invitations"),
  renamed("build/installer.nsh", `"URL:OpenBot invitations"`),
  renamed("apps/mobile/app.json", `"name": "OpenBot",`),
  renamed("src/main/index.ts", `app.setName("OpenBot");`),
  renamed("src/main/index.ts", `new Notification({ title: "OpenBot", body: translate("notification.welcome") })`),
  renamed(
    "src/main/ipc/notification-handlers.ts",
    `new Notification({ title: "OpenBot", body: translate("notification.test") })`,
  ),
  renamed("src/main/linux-desktop-entry.ts", `"Name=OpenBot",`),
  renamed("src/main/host-service.ts", `this.configure({ serverName: "OpenBot" }, true)`),
  renamed("src/main/mobile-connect-host.ts", `host.configure({ serverName: "OpenBot" })`),
  renamed("src/main/server-mode.ts", `const DEFAULT_SERVER_NAME = "OpenBot";`),
  replaced("src/main/development-remote-bootstrap.ts", `"OpenBot Local Dev Host"`, `"${DEV_HOST_NAME}"`),
  replaced("scripts/workflow-canvas-pictures-perf-e2e.ts", `"OpenBot Local Dev Host"`, `"${DEV_HOST_NAME}"`),
  replaced("scripts/workflow-duplicate-references-e2e.ts", `"OpenBot Local Dev Host"`, `"${DEV_HOST_NAME}"`),
  renamed("scripts/seed-dev-state.ts", `team.configureWithAccount("OpenBot Dev Team", owner)`),
  ...[
    "src/renderer/src/features/onboarding/SetupReadError.tsx",
    "src/renderer/src/features/server-setup/ServerSetupScreen.tsx",
    "src/renderer/src/features/web-client/WebExtensionConnect.tsx",
    "src/renderer/src/features/web-client/WebPhoneAppScreen.tsx",
    "packages/ui/src/features/account/AccountLogin.tsx",
    "packages/ui/src/features/account/LanguageWheel.tsx",
    "packages/ui/src/features/updates/UpdateRequiredScreen.tsx",
    "apps/browser-extension/src/SignInScreen.tsx",
    "apps/mobile/src/features/settings/screens/about-settings-screen.tsx",
  ].map((file) => renamed(file, `const PRODUCT_NAME = "OpenBot";`)),
  renamed(
    "src/renderer/src/features/computer-use/ComputerUsePermissionHelp.tsx",
    `const OPENBOT_APP_NAME = "OpenBot";`,
  ),
  renamed("src/renderer/src/features/server-setup/ServerSetupScreen.tsx", `const DEFAULT_SERVER_NAME = "OpenBot";`),
  renamed("src/renderer/src/features/servers/hosted-server-name.ts", `export const FALLBACK_SERVER_NAME = "OpenBot";`),
  renamed("src/renderer/src/platform.tsx", `name: "OpenBot",`),
  renamed("src/renderer/src/features/web-client/WebWorkspace.tsx", `const WEB_APP_INFO: AppInfo = { name: "OpenBot",`),
  renamed(
    "src/renderer/src/features/web-client/WebWorkspace.tsx",
    `serverName={workspace.state.host?.name ?? "OpenBot"}`,
  ),
  renamed("src/renderer/src/features/agent-templates/agent-template-card.tsx", `context.fillText("OpenBot",`),
  renamed("packages/ui/src/user-avatar.tsx", `|| "OpenBot";`),
  renamed("packages/contracts/src/ipc-workflows.ts", `openbot: "OpenBot",`),
  renamed(
    "apps/mobile/src/features/workspace/context/mobile-workspace-context.tsx",
    `  name: "OpenBot",\n  logoKey: null,`,
  ),
  renamed(
    "apps/mobile/modules/android-notifications/android/src/main/java/run/openbot/mobile/notifications/OpenBotMessagingService.kt",
    `private const val APP_NAME = "OpenBot"`,
  ),
  renamed("src/backend/mcp-oauth-provider.ts", `const MCP_CLIENT_NAME = "OpenBot";`),
  renamed("src/backend/mcp-oauth-proxy.ts", `: "OpenBot",`),
  renamed("src/backend/messaging/messaging-service.ts", `\`@\${botUsername}\` : "OpenBot"`),
  renamed("src/backend/messaging/messaging-service.ts", `\`OpenBot, a post by your teammate \${name}\` : "OpenBot"`),
  renamed("src/backend/messaging/whatsapp/whatsapp-session.ts", `#browserName = "OpenBot";`),
  renamed("src/backend/messaging/whatsapp/whatsapp-driver.ts", `authorName: "OpenBot",`),
  renamed("src/backend/messaging/whatsapp/whatsapp-session.ts", `options.codeLink ? "Chrome" : "OpenBot";`),
  renamed("apps/browser-extension/src/client-browser-messages.ts", `export const OPENBOT_GROUP_TITLE = "OpenBot";`),
  renamed("apps/browser-extension/vite.config.ts", `name: development ? "OpenBot (Dev)" : "OpenBot",`),
  renamed("apps/browser-extension/vite.config.ts", `action: { default_title: "OpenBot",`),
  renamed("src/main/maintenance-service.ts", "`OpenBot-backup-"),
  renamed("src/main/maintenance-service.ts", "`OpenBot-diagnostics-"),
  renamed("src/main/maintenance-service.ts", "`OpenBot-start-diagnostics-"),
  renamed("src/main/maintenance-service.ts", `application: { name: "OpenBot",`),
  renamed("packages/contracts/src/two-step-code.ts", "otpauth://totp/OpenBot?"),
  renamed("src/main/onepassword-connector-service.ts", `integrationName: "OpenBot",`),
  renamed("src/main/near-wallet-service.ts", `const AGENT_NAME = "OpenBot";`),
  replaced("src/main/link-auth.ts", `connection_label: \`\${LINK_CLIENT_HINT} on`, `connection_label: \`RoBots on`),
  renamed("src/backend/claude-client.ts", `const CLAUDE_SESSION_TITLE = "OpenBot";`),
  ...[
    "src/backend/acp-client.ts",
    "src/backend/acp-sign-in.ts",
    "src/backend/agent/codex-login.ts",
    "src/backend/agent/provider-runtime.ts",
  ].map((file) => renamed(file, `title: "OpenBot", version: "0.1.0"`)),
  renamed("src/backend/browser-profiles/browser-proxy-relay.ts", `realm="OpenBot"`),
  renamed("src/backend/workflows/sunra-media.ts", `const SUNRA_PROJECT_NAME = "OpenBot";`),
  renamed("src/main/routine-feed-ics.ts", `"PRODID:-//OpenBot//Routines//EN"`),
  replaced(
    "apps/mobile/app.json",
    `    "updates": {
      "url": "https://updates.openbot.run/manifest",
      "codeSigningCertificate": "./certs/certificate.pem",
      "codeSigningMetadata": {
        "keyid": "main",
        "alg": "rsa-v1_5-sha256"
      }
    }`,
    `    "updates": {
      "enabled": false
    }`,
  ),
  renamed("apps/mobile-updates/src/index.ts", `"OpenBot mobile updates."`),
  renamed("src/renderer/src/preview/fixtures.ts", `  name: "OpenBot",`),
  renamed("src/renderer/src/preview/fixtures.ts", `creatorName: "OpenBot",`),
  renamed("apps/auth-api/src/components/marketplace/marketplace-prototype-fixtures.ts", `creatorName: "OpenBot",`),
  renamed("apps/auth-api/src/lib/android-apk.ts", "`OpenBot-"),
  replaced("scripts/install-server.sh", "OpenBot.AppImage", "RoBots.AppImage"),
  replaced("docker/Dockerfile", "OpenBot.AppImage", "RoBots.AppImage"),
  replaced("README.md", "OpenBot-*", "RoBots-*"),
  replaced(
    "electron-builder.yml",
    "publish:\n  provider: github\n  owner: nightly-labs\n  repo: openbot\n",
    "publish:\n  provider: github\n  owner: AnalystTom\n  repo: RoBots\n  releaseType: draft\n",
  ),
  replaced(
    "scripts/install-server.sh",
    `"OpenBot-$version-$architecture.AppImage"`,
    `"RoBots-$version-$architecture.AppImage"`,
  ),
  ...["chmod +x OpenBot-*.AppImage", "./OpenBot-*.AppImage", "./OpenBot-*.AppImage --appimage-extract"].map((command) =>
    renamed("apps/auth-api/src/lib/download-pages.ts", command),
  ),
  renamed("apps/status/src/model.ts", "Cloud servers that OpenBot runs for you"),
  renamed("apps/auth-api/src/components/marketplace/marketplace-prototype-fixtures.ts", `creatorName === "OpenBot"`),
  ...[
    "apps/browser-extension/microphone.html",
    "apps/browser-extension/offscreen.html",
    "apps/browser-extension/sidepanel.html",
  ].map((file) => renamed(file, "<title>OpenBot")),
  ...[
    "apps/mobile/src/features/settings/components/app-icon-row.tsx",
    "apps/mobile/src/features/settings/screens/app-icon-settings-screen.tsx",
  ].map((file) => ({
    file,
    from: "@/assets/icons/app-icon.icon/Assets/eyes.png",
    to: `@/${APP_ICON_PREVIEW_MARK.slice("apps/mobile/".length)}`,
  })),
  {
    file: "apps/mobile/src/features/settings/components/app-icon-row.tsx",
    from: "style={{ width: 23, height: 11 }}",
    to: "style={{ width: 22, height: 22 }}",
  },
  {
    file: "apps/mobile/src/features/settings/screens/app-icon-settings-screen.tsx",
    from: "const EYES_WIDTH = 0.72;\nconst EYES_ASPECT = 1584 / 3480;",
    to: "const EYES_WIDTH = 0.62;\nconst EYES_ASPECT = 1;",
  },
  ...CATALOG_LOCALES.map((locale) => renamed(`${CATALOG_DIRECTORY}/${locale}/error/app.ts`, "OpenBot.exe")),
  ...CATALOG_LOCALES.map((locale) =>
    replaced(
      `${CATALOG_DIRECTORY}/${locale}/error/update.ts`,
      "openbot.run/download",
      "github.com/AnalystTom/RoBots/releases",
    ),
  ),
  ...CATALOG_LOCALES.flatMap((locale) => [
    replaced(
      `${CATALOG_DIRECTORY}/${locale}/settings.ts`,
      locale === "nl" ? "openbot-activiteit.png" : "openbot-activity.png",
      locale === "nl" ? "robots-activiteit.png" : "robots-activity.png",
    ),
    replaced(
      `${CATALOG_DIRECTORY}/${locale}/mobile/settings.ts`,
      locale === "nl" ? "openbot-activiteit.png" : "openbot-activity.png",
      locale === "nl" ? "robots-activiteit.png" : "robots-activity.png",
    ),
  ]),
  renamed("apps/web/app.html", `<meta name="application-name" content="OpenBot" />`),
  renamed("apps/web/metadata.ts", `export const WEB_TITLE = "OpenBot web";`),
  renamed("src/main/windows-taskbar-icon.ts", `relaunchDisplayName: "OpenBot",`),
  replaced(
    "docs/TROUBLESHOOTING.md",
    "[openbot.run/download](https://openbot.run/download)",
    "[github.com/AnalystTom/RoBots/releases](https://github.com/AnalystTom/RoBots/releases)",
  ),
  ...["`OpenBot.exe` yet", "add `OpenBot.exe` from", "Add `OpenBot.exe`, and"].map((text) =>
    renamed("docs/TROUBLESHOOTING.md", text),
  ),
  renamed("apps/mobile/release-announcement.json", `"OpenBot now speaks`),
  renamed("src/backend/agent/openbot-personality.ts", `cleanAgentName(name) || "OpenBot"`),
  renamed("src/backend/messaging/telegram/telegram-driver.ts", `authorName: "OpenBot",`),
  renamed("src/backend/messaging/whatsapp-agent/whatsapp-agent-driver.ts", `authorName: "OpenBot", text`),
  renamed("src/main/agent-terminals.ts", `TERM_PROGRAM = "OpenBot"`),
  renamed("apps/mobile/modules/car-play/android/src/main/java/run/openbot/car/HomeScreen.kt", `APP_NAME = "OpenBot"`),
  ...["watch", "watch-complication"].map((target) =>
    renamed(`apps/mobile/targets/${target}/expo-target.config.js`, `displayName: "OpenBot",`),
  ),
  ...[
    "apps/mobile/targets/watch/StatusViews.swift",
    "apps/mobile/targets/watch-complication/ComplicationView.swift",
    "apps/mobile/targets/watch-complication/OpenBotComplication.swift",
    "apps/mobile/targets/watch-complication/ServerIntent.swift",
  ].map((file) => renamed(file, `Text(verbatim: "OpenBot`)),
  renamed("apps/mobile/targets/watch-complication/ComplicationView.swift", `label ?? "OpenBot"`),
  renamed("apps/mobile/targets/watch-complication/ServerIntent.swift", `TypeDisplayRepresentation(name: "OpenBot")`),
  renamed("apps/mobile/targets/watch-complication/ServerIntent.swift", `LocalizedStringResource = "OpenBot"`),
  renamed("apps/mobile/targets/watch-complication/ServerIntent.swift", `@Parameter(title: "OpenBot")`),
  ...[
    "complication/ComplicationServerActivity.kt",
    "complication/OpenBotComplicationService.kt",
    "tile/TileContent.kt",
  ].map((file) => renamed(`${WEAR_SOURCE}/${file}`, `const val BRAND = "OpenBot"`)),
  renamed(`${WEAR_SOURCE}/ui/StatusScreens.kt`, `Text("OpenBot", style`),
  renamed("apps/mobile/wear/src/main/res/values/strings.xml", `translatable="false">OpenBot</string>`),
];

const TEXT_SCOPES: readonly TextScope[] = [
  ...SITE_TEXT_SCOPES,
  { root: CATALOG_DIRECTORY, files: /\.ts$/, style: "prose" },
  { root: "src/renderer/src/features/updates", files: /\.json$/, style: "prose" },
  { root: "src", files: CODE_FILE, style: "code", skip: ["src/backend/migrations"] },
  { root: "packages", files: CODE_FILE, style: "code", skip: [CATALOG_DIRECTORY] },
  { root: "apps/mobile/src", files: CODE_FILE, style: "code" },
  { root: "apps/mobile/app.json", files: /\.json$/, style: "prose" },
  { root: "apps/browser-extension/src", files: CODE_FILE, style: "code" },
  { root: "apps/mobile/plugins", files: CODE_FILE, style: "code" },
  { root: "apps/mobile/modules", files: CODE_FILE, style: "code" },
  { root: "resources/cli", files: CODE_FILE, style: "code" },
  { root: "electron-builder.yml", files: /\.yml$/, style: "code" },
  { root: "apps/browser-extension", files: /^apps\/browser-extension\/[^/]+\.(ts|html)$/, style: "code" },
  { root: "remote/api/src", files: CODE_FILE, style: "code" },
  { root: "apps/status", files: /\.(html|ts|tsx)$/, style: "code" },
  { root: "apps/site-router/src", files: CODE_FILE, style: "code" },
  { root: "apps/mobile-updates/src", files: CODE_FILE, style: "code" },
  { root: "resources/managed-skills", files: /\.md$/, style: "prose" },
  { root: "resources/agent-import", files: /\.md$/, style: "prose" },
  { root: "scripts/install-server.sh", files: /\.sh$/, style: "code" },
  { root: "package.json", files: /^package\.json$/, style: "code" },
  { root: "docker", files: /./, style: "code" },
  { root: ".github/ISSUE_TEMPLATE", files: /\.ya?ml$/, style: "prose" },
  { root: ".github/PULL_REQUEST_TEMPLATE.md", files: /^\.github\/PULL_REQUEST_TEMPLATE\.md$/, style: "prose" },
  { root: "README.md", files: /^README\.md$/, style: "prose" },
  { root: "CONTRIBUTING.md", files: /^CONTRIBUTING\.md$/, style: "prose" },
  { root: "docs", files: /\.md$/, style: "prose" },
  { root: "scripts/hosting", files: /./, style: "prose" },
  { root: "resources/plugin-catalog", files: /\.json$/, style: "prose" },
  { root: "marketplace/plugin-catalog/plugins", files: /plugin\.json$/, style: "prose" },
  { root: "build/macos/host-updates", files: /(postinstall|preinstall)$/, style: "code" },
  {
    root: "scripts",
    files: CODE_FILE,
    style: "code",
    skip: [
      "scripts/robots-brand.ts",
      "scripts/robots-brand-overlay.ts",
      "scripts/robots-brand-overlay.test.ts",
      "scripts/robots-brand-site.ts",
      "scripts/robots-brand-e2e.ts",
      "scripts/robots-brand-allowlist.ts",
      "scripts/robots-brand-guard.ts",
      "scripts/deploy-auth-api.ts",
      "scripts/build-production-catalog.ts",
      "scripts/build-remote-desktop-runtime.ts",
      "scripts/cla.ts",
    ],
  },
];

function inScope(path: string, scope: TextScope): boolean {
  return (
    scope.files.test(path) && !(scope.skip ?? []).some((skipped) => path === skipped || path.startsWith(`${skipped}/`))
  );
}

function scopeFiles(scope: TextScope): string[] {
  const root = join(ROOT, scope.root);
  const tracked = spawnSync("git", ["ls-files", "-z", "--", root], { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 });
  if (tracked.status !== 0) throw new Error(`git could not list ${scope.root}: ${tracked.stderr.toString()}`);
  return tracked.stdout
    .toString()
    .split("\0")
    .filter((path) => path.length > 0 && inScope(path, scope))
    .sort();
}

interface RemovedSurface {
  file: string;
  text: string;
  surface: string;
}

const REMOVED_SURFACES: readonly RemovedSurface[] = [
  {
    file: "src/renderer/src/features/sidebar/WorkspaceSidebar.tsx",
    text: "<SidebarMobileAppCard",
    surface: "the OpenBot phone app card with App Store and Google Play buttons",
  },
  {
    file: "src/renderer/src/features/sidebar/WorkspaceSidebar.tsx",
    text: "<SidebarCommunityCard",
    surface: "the OpenBot Discord and X card",
  },
  {
    file: "src/renderer/src/features/sidebar/WorkspaceSidebar.tsx",
    text: "<SidebarChromeExtensionCard",
    surface: "the card that links to the OpenBot Chrome Web Store listing",
  },
  {
    file: "src/renderer/src/features/conversation/conversation-context.tsx",
    text: "noteSocialFollowMessageSent()",
    surface: "the prompt to follow OpenBot on social networks",
  },
  {
    file: "src/renderer/src/features/agents/agent-event-bridge.tsx",
    text: "noteSocialFollowReplyCompleted()",
    surface: "the prompt to follow OpenBot on social networks",
  },
  {
    file: "src/renderer/src/features/conversation/conversation-context.tsx",
    text: "noteAgentMessageSent()",
    surface: "the prompt to star the OpenBot repository",
  },
  {
    file: "src/renderer/src/features/window/RailHelpMenu.tsx",
    text: 'openLink("discord")',
    surface: "the OpenBot Discord link in the help menu",
  },
  {
    file: "src/renderer/src/features/window/RailHelpMenu.tsx",
    text: 'openLink("feedback")',
    surface: "the feedback post to the OpenBot founder in the help menu",
  },
  {
    file: "src/renderer/src/features/web-client/WebWorkspace.tsx",
    text: "<SidebarCommunityCard",
    surface: "the OpenBot Discord and X card in the web app",
  },
  {
    file: "src/main/ipc/app-handlers.ts",
    text: "norbertbodziony",
    surface: "the feedback and message links to the X account of the OpenBot founder",
  },
  {
    file: "src/renderer/src/features/web-client/web-provider-admin.ts",
    text: "norbertbodziony",
    surface: "the feedback and message links to the X account of the OpenBot founder",
  },
  {
    file: "src/main/ipc/app-handlers.ts",
    text: "discord.openbot.run",
    surface: "the upstream OpenBot Discord link",
  },
  {
    file: "src/renderer/src/features/web-client/web-provider-admin.ts",
    text: "discord.openbot.run",
    surface: "the upstream OpenBot Discord link",
  },
];

async function findRemovedSurfaces(problems: string[]): Promise<void> {
  for (const removed of REMOVED_SURFACES) {
    const text = await readFile(join(ROOT, removed.file), "utf8");
    if (text.includes(removed.text)) problems.push(`${removed.file}: remove ${removed.surface} (${removed.text}).`);
  }
}

async function planText(problems: string[]): Promise<PlannedFile[]> {
  const contents = new Map<string, string>();
  const read = async (path: string) => contents.get(path) ?? (await readFile(join(ROOT, path), "utf8"));
  for (const edit of [...EXPLICIT_EDITS, ...SITE_EXPLICIT_EDITS]) {
    const text = await read(edit.file);
    if (text.includes(edit.from)) contents.set(edit.file, text.replaceAll(edit.from, edit.to));
    else if (!text.includes(edit.to))
      problems.push(`${edit.file}: neither the upstream nor the RoBots text is there: ${edit.from}`);
    else contents.set(edit.file, text);
  }
  for (const scope of TEXT_SCOPES) {
    for (const path of scopeFiles(scope)) {
      const text = await read(path);
      if (text.includes(UPSTREAM_NAME) || UPSTREAM_REPOSITORY.test(text))
        contents.set(path, robotsRepositoryUrls(rebrandProse(text, scope.style, isEnglishText(path))));
    }
  }
  return [...contents].map(([path, text]) => ({ path, content: Buffer.from(text) }));
}

function iconComposerJson(): Buffer {
  const panel = ROBOTS_COLORS.panel;
  const channel = (start: number) => (Number.parseInt(panel.slice(start, start + 2), 16) / 255).toFixed(5);
  const icon = {
    fill: { solid: `extended-srgb:${channel(1)},${channel(3)},${channel(5)},1.00000` },
    groups: [
      {
        layers: [{ glass: false, "image-name": "robot-mark.png", name: "robot-mark" }],
        position: { scale: 1, "translation-in-points": [0, 0] },
        shadow: { kind: "neutral", opacity: 0.5 },
        translucency: { enabled: true, value: 0.5 },
      },
    ],
    "supported-platforms": { circles: ["watchOS"], squares: "shared" },
  };
  return Buffer.from(`${JSON.stringify(icon, null, 2)}\n`);
}

function planIcons(): PlannedFile[] {
  const files: PlannedFile[] = [];
  for (const [variant, antennaBall] of Object.entries(ROBOTS_VARIANT_ANTENNA)) {
    const desktop = iconSvg(DESKTOP_ICON, { antennaBall });
    files.push(png(`build/icon-${variant}.png`, desktop, 1600));
    files.push(png(`build/icon-${variant}-macos-safe-area.png`, iconSvg(MACOS_ICON, { antennaBall }), 1600));
    files.push({
      path: `build/icon-${variant}.ico`,
      content: icoFile([16, 24, 32, 48, 64, 256].map((size) => ({ size, png: renderSvg(desktop, size) }))),
    });
  }
  const production = iconSvg(DESKTOP_ICON);
  files.push({ path: "build/icon.svg", content: Buffer.from(`${production}\n`) });
  files.push({
    path: "build/icon.ico",
    content: icoFile([16, 32, 48, 256].map((size) => ({ size, png: renderSvg(production, size) }))),
  });
  files.push({ path: "build/icon-production.icns", content: icnsFile(iconSvg(MACOS_ICON)) });
  for (const [color, eye] of Object.entries(APP_LOGO_COLOR_HEX)) {
    if (color === DEFAULT_APP_LOGO_COLOR) continue;
    files.push(png(`build/logo-colors/icon-${color}.png`, iconSvg(DESKTOP_ICON, { eye }), 1600));
    files.push(png(`build/logo-colors/icon-${color}-macos-safe-area.png`, iconSvg(MACOS_ICON, { eye }), 1600));
  }
  const trayMark = robotsMonoMarkSvg("#000000");
  files.push({ path: "build/macos/tray/tray-template.svg", content: Buffer.from(`${trayMark}\n`) });
  files.push(png("build/macos/tray/trayTemplate.png", trayMark, 18));
  files.push(png("build/macos/tray/trayTemplate@2x.png", trayMark, 36));
  for (const directory of ["build/icon-production.icon", "apps/mobile/assets/icons/app-icon.icon"]) {
    files.push({ path: `${directory}/icon.json`, content: iconComposerJson() });
    files.push(png(`${directory}/Assets/robot-mark.png`, iconSvg(MARK_ONLY), 1024));
  }
  files.push(png("apps/mobile/assets/icons/app-icon.png", iconSvg(FULL_BLEED_ICON), 1024));
  files.push(
    png(
      "apps/mobile/assets/icons/android-adaptive-background.png",
      iconSvg({ ...FULL_BLEED_ICON, markScale: 0 }),
      1024,
    ),
  );
  files.push(png("apps/mobile/assets/icons/android-adaptive-eyes.png", iconSvg(ADAPTIVE_FOREGROUND), 1024));
  files.push(png("apps/mobile/assets/icons/notification-icon.png", robotsMonoMarkSvg("#ffffff"), 96));
  files.push(png(APP_ICON_PREVIEW_MARK, robotsMonoMarkSvg("#ffffff"), 512));
  files.push(png("apps/mobile/assets/splash/eyes.png", iconSvg(MARK_ONLY), 960));
  for (const size of [16, 32, 48, 128]) {
    files.push(
      png(
        `apps/browser-extension/public/icons/icon-${size}.png`,
        iconSvg({ ...DESKTOP_ICON, panelInset: 0, panelRadius: 220 }),
        size,
      ),
    );
  }
  return files;
}

const RETIRED_FILES = [
  "build/icon-production.icon/Assets/eyes.png",
  "apps/mobile/assets/icons/app-icon.icon/Assets/eyes.png",
];

const FORMATTED_FILE = /\.(ts|tsx|json|css)$/;

function formatted(file: PlannedFile): PlannedFile {
  if (!FORMATTED_FILE.test(file.path)) return file;
  const result = spawnSync(join(ROOT, "node_modules/.bin/biome"), ["format", `--stdin-file-path=${file.path}`], {
    cwd: ROOT,
    input: file.content,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status !== 0) throw new Error(`biome could not format ${file.path}: ${result.stderr.toString()}`);
  return { path: file.path, content: result.stdout };
}

function formatInPlace(paths: readonly string[]): void {
  if (paths.length === 0) return;
  const result = spawnSync(join(ROOT, "node_modules/.bin/biome"), ["format", "--write", ...paths], { cwd: ROOT });
  if (result.status !== 0) throw new Error(`biome could not format the rebranded files: ${result.stderr.toString()}`);
}

async function differs(file: PlannedFile): Promise<boolean> {
  const current = await readFile(join(ROOT, file.path)).catch(() => null);
  return current === null || !current.equals(file.content);
}

async function exists(path: string): Promise<boolean> {
  return readFile(join(ROOT, path)).then(
    () => true,
    () => false,
  );
}

async function main(): Promise<void> {
  const mode = process.argv[2] ?? "apply";
  if (mode !== "apply" && mode !== "check") throw new Error("Usage: bun scripts/robots-brand.ts [apply|check]");
  const problems: string[] = [];
  const text = await planText(problems);
  const returnedSurfaces: string[] = [];
  await findRemovedSurfaces(returnedSurfaces);
  const icons = mode === "apply" ? [...planIcons(), ...planSiteAssets()] : [];
  if (problems.length > 0) {
    for (const problem of problems) logger.error(problem);
    process.exit(1);
  }
  const changed: string[] = [];
  for (const file of [...text, ...icons]) {
    if (!(await differs(file))) continue;
    if (file.path.endsWith(".json") && !(await differs(formatted(file)))) continue;
    changed.push(file.path);
    if (mode === "apply") {
      await mkdir(dirname(join(ROOT, file.path)), { recursive: true });
      await writeFile(join(ROOT, file.path), file.content);
    }
  }
  if (mode === "apply") formatInPlace(changed.filter((path) => FORMATTED_FILE.test(path)));
  for (const path of RETIRED_FILES) {
    if (!(await exists(path))) continue;
    changed.push(path);
    if (mode === "apply") await rm(join(ROOT, path));
  }
  if (returnedSurfaces.length > 0) {
    for (const surface of returnedSurfaces) logger.error(surface);
    logger.error(`Remove these upstream surfaces by hand; the ${BRAND_NAME} overlay cannot remove them.`);
    process.exit(1);
  }
  if (mode === "check") {
    if (changed.length === 0) {
      const report = await scanVisibleBrand();
      await writeBrandReport(report);
      const guardProblems = brandProblems(report);
      if (guardProblems.length > 0) {
        logger.error(
          `User-visible text still shows ${UPSTREAM_NAME}. Rebrand it in scripts/robots-brand.ts or, with a reason, allow it in scripts/robots-brand-allowlist.ts:\n${guardProblems.map((problem) => `  ${problem}`).join("\n")}`,
        );
        process.exit(1);
      }
      logger.info(
        `The ${BRAND_NAME} brand is applied. ${report.allowed} of ${report.mentions} mentions of ${UPSTREAM_NAME} in ${report.filesScanned} user-visible files are allowed.`,
      );
      return;
    }
    logger.error(
      `These files still show ${UPSTREAM_NAME}. Run bun run robots:brand:\n${changed.map((path) => `  ${path}`).join("\n")}`,
    );
    process.exit(1);
  }
  logger.info(changed.length === 0 ? "Nothing to change." : `Rebranded ${changed.length} files to ${BRAND_NAME}.`);
}

if (import.meta.main) await main();
