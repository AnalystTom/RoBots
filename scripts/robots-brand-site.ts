import { spawnSync } from "node:child_process";
import { ROBOTS_COLORS, robotsIconSvg } from "@openbot/brand/robots-mark";
import {
  CODE_FILE,
  DESKTOP_ICON,
  type ExplicitEdit,
  FULL_BLEED_ICON,
  icoFile,
  iconSvg,
  type PlannedFile,
  png,
  renamed,
  renderSvg,
  replaced,
  type TextScope,
} from "./robots-brand-overlay";

const SITE_SOURCE = "apps/auth-api/src";

const UPSTREAM_LEGAL_TEXT =
  /^apps\/auth-api\/src\/(content\/(cla|commercial-license|dpa|privacy-policy|terms)\.tsx|components\/legal\/|routes\/(cla|commercial-license|commerciallicense|dpa|privacy-policy|privacy|terms)\.tsx)/;

const SITE_FILE = new RegExp(`^(?!${UPSTREAM_LEGAL_TEXT.source.slice(1)}).*${CODE_FILE.source}`);

export const SITE_TEXT_SCOPES: readonly TextScope[] = [
  { root: SITE_SOURCE, files: SITE_FILE, style: "code" },
  { root: "apps/auth-api/test", files: CODE_FILE, style: "code" },
  { root: "apps/auth-api/scripts", files: CODE_FILE, style: "code" },
];

const SITE_NAME_META = `{ property: "og:site_name", content: "OpenBot" }`;

const SITE_NAME_META_FILES = [
  "components/marketplace/marketplace-head.ts",
  "lib/changelog.ts",
  "lib/content-metadata.ts",
  "lib/download-pages.ts",
  "lib/privacy-policy-head.ts",
  "lib/site-metadata.ts",
  "lib/site-page-head.ts",
  "routes/agents/$templateId.tsx",
  "routes/brand/index.tsx",
  "routes/cla.tsx",
  "routes/commercial-license.tsx",
  "routes/credits.tsx",
  "routes/dpa.tsx",
  "routes/join.tsx",
  "routes/terms.tsx",
];

const DISPLAY_NAME_FILES = [
  "content/compare/best-ai-agent-apps.ts",
  "lib/content-metadata.ts",
  "lib/download-pages.ts",
  "lib/site-metadata.ts",
  "routes/oauth/mcp-client[.]json.ts",
  "server/email-delivery.ts",
];

function site(file: string): string {
  return `${SITE_SOURCE}/${file}`;
}

export const SITE_EXPLICIT_EDITS: readonly ExplicitEdit[] = [
  ...SITE_NAME_META_FILES.map((file) => renamed(site(file), SITE_NAME_META)),
  ...DISPLAY_NAME_FILES.map((file) => renamed(site(file), `name: "OpenBot",`)),
  renamed(site("lib/content-metadata.ts"), `{ "@type": "SoftwareApplication", name: "OpenBot",`),
  renamed(site("lib/site-metadata.ts"), `{ name: "application-name", content: "OpenBot" }`),
  renamed(site("lib/landing-content.ts"), `export const LANDING_NETWORK_HUB = "OpenBot";`),
  renamed(site("lib/near-sign-actions.ts"), `rp: { id: location.hostname, name: "OpenBot" }`),
  renamed(site("components/changelog/ChangelogPage.tsx"), `desktop: "OpenBot",`),
  renamed(site("components/compare/CompareIndexPage.tsx"), `{ side: "openbot", name: "OpenBot" }`),
  renamed(site("components/compare/ComparisonPage.tsx"), `{ side: "openbot", name: "OpenBot" }`),
  renamed(site("server/email-templates.ts"), `alt="OpenBot"`),
  renamed(site("server/live-activity-relay.ts"), `const NOTIFICATION_TITLE = "OpenBot";`),
  ...["compare", "guides", "news", "providers"].map((collection) =>
    replaced(
      site(`lib/${collection}.ts`),
      `imageEyebrow: "OPENBOT · ${collection.toUpperCase()}",`,
      `imageEyebrow: "ROBOTS · ${collection.toUpperCase()}",`,
    ),
  ),
  renamed(site("server/extension-link.ts"), `metaTag("property", "og:site_name", "OpenBot")`),
  replaced(site("server/kamil-emails.ts"), `, "OpenBot", "#`, `, "RoBots", "#`),
  replaced(site("server/kamil-emails.ts"), `alt="OpenBot"`, `alt="RoBots"`),
  replaced(site("lib/guides.ts"), `topic: "OPENBOT `, `topic: "ROBOTS `),
  replaced(site("lib/guides.ts"), ` → OPENBOT"`, ` → ROBOTS"`),
  replaced(
    site("server/contabo-pool-user-data.ts"),
    `[ "$path" = "OpenBot-$version-x86_64.AppImage" ]`,
    `[ "$path" = "RoBots-$version-x86_64.AppImage" ]`,
  ),
  replaced(site("server/contabo-pool-user-data.ts"), `$work/OpenBot.AppImage`, `$work/RoBots.AppImage`),
  replaced(
    site("server/contabo-pool-user-data.ts"),
    `./OpenBot.AppImage --appimage-extract`,
    `./RoBots.AppImage --appimage-extract`,
  ),
  replaced(
    site("lib/site-metadata.ts"),
    `"Meet OpenBot on a dark grid background"`,
    `"The RoBots robot mark and name on a dark background"`,
  ),
  renamed("apps/auth-api/scripts/smtp-stall-e2e.ts", `{ name: "OpenBot", email: CONFIG.from }`),
  renamed("apps/auth-api/content-image-page.ts", `lockup.left?.name ?? "OpenBot"`),
  renamed("apps/auth-api/public/site.webmanifest", `"name": "OpenBot",`),
  renamed("apps/auth-api/public/site.webmanifest", `"short_name": "OpenBot",`),
];

const SITE_PUBLIC = "apps/auth-api/public";
const SHARE_WIDTH = 1600;
const SHARE_HEIGHT = 900;
const SHARE_MARK = 360;

function shareImageSvg(): string {
  const mark = robotsIconSvg({
    canvas: SHARE_MARK,
    panelInset: 0,
    panelRadius: 76,
    panel: ROBOTS_COLORS.panel,
    markScale: 0.72,
    antennaBall: ROBOTS_COLORS.antennaBall,
    eye: ROBOTS_COLORS.eye,
  });
  const markX = (SHARE_WIDTH - SHARE_MARK) / 2;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${SHARE_WIDTH}" height="${SHARE_HEIGHT}" viewBox="0 0 ${SHARE_WIDTH} ${SHARE_HEIGHT}">`,
    `<rect width="${SHARE_WIDTH}" height="${SHARE_HEIGHT}" fill="${ROBOTS_COLORS.face}"/>`,
    `<g transform="translate(${markX} 150)">${mark}</g>`,
    `<text x="${SHARE_WIDTH / 2}" y="680" text-anchor="middle" fill="#ffffff" font-family="Inter, 'Helvetica Neue', Arial, sans-serif" font-size="150" font-weight="700">RoBots</text>`,
    `<text x="${SHARE_WIDTH / 2}" y="770" text-anchor="middle" fill="${ROBOTS_COLORS.eye}" font-family="Inter, 'Helvetica Neue', Arial, sans-serif" font-size="48" font-weight="500">Run a team of AI agents on your computer</text>`,
    "</svg>",
  ].join("");
}

function renderBanner(svg: string, width: number): Buffer {
  const result = spawnSync("rsvg-convert", ["--width", String(width), "--format", "png"], {
    input: svg,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status !== 0) throw new Error(`rsvg-convert failed: ${result.stderr.toString()}`);
  return result.stdout;
}

export function planSiteAssets(): PlannedFile[] {
  const icon = iconSvg(DESKTOP_ICON);
  return [
    {
      path: `${SITE_PUBLIC}/favicon.ico`,
      content: icoFile([16, 32, 48].map((size) => ({ size, png: renderSvg(icon, size) }))),
    },
    png(`${SITE_PUBLIC}/favicon-32x32.png`, icon, 32),
    png(`${SITE_PUBLIC}/apple-touch-icon.png`, iconSvg(FULL_BLEED_ICON), 180),
    png(`${SITE_PUBLIC}/icon-192x192.png`, icon, 192),
    png(`${SITE_PUBLIC}/icon-512x512.png`, icon, 512),
    { path: `${SITE_PUBLIC}/openbot-social.png`, content: renderBanner(shareImageSvg(), SHARE_WIDTH) },
  ];
}
