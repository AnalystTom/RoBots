import { ROBOTS_COLORS, robotsIconSvg } from "@openbot/brand/robots-mark";
import { BRAND_ROUTE } from "./brand-page";

export const BRAND_ZIP_FILE = "robots-brand.zip";

type IconColor = "mist" | "white" | "night";
type IconShape = "rounded" | "square";
type Ink = "dark" | "light";
export type BrandSpace = "tight" | "safe";

const PANEL: Record<IconColor, string> = { mist: ROBOTS_COLORS.panel, white: "#ffffff", night: ROBOTS_COLORS.face };
const INK: Record<Ink, string> = { dark: ROBOTS_COLORS.face, light: "#ffffff" };
const COLOR_NAME: Record<IconColor, string> = { mist: "Mist", white: "White", night: "Night" };

export interface BrandAsset {
  readonly file: string;
  readonly label: string;
  readonly svg: string;
  readonly width: number;
  readonly height: number;
  readonly surface: "dark" | "light";
}

const ICON_SIZE = 240;
const ICON_CORNER = 50;
const WORDMARK_TEXT = "RoBots";
const WORDMARK_WIDTH = 620;
const WORDMARK_SIZE = 170;
const LOCKUP_GAP = 64;
const LOCKUP_BASELINE = 180;
const CLEAR_SPACE = ICON_SIZE / 2;

function mark(color: IconColor, shape: IconShape, x: number, y: number): string {
  const icon = robotsIconSvg({
    canvas: ICON_SIZE,
    panelInset: 0,
    panelRadius: shape === "rounded" ? ICON_CORNER : 0,
    panel: PANEL[color],
    markScale: 0.72,
    antennaBall: ROBOTS_COLORS.antennaBall,
    eye: ROBOTS_COLORS.eye,
  });
  return `<g transform="translate(${x} ${y})">${icon}</g>`;
}

function wordmark(ink: Ink, x: number, y: number): string {
  return [
    `<text x="${x}" y="${y}" fill="${INK[ink]}" font-family="Inter, 'Helvetica Neue', Arial, sans-serif"`,
    ` font-size="${WORDMARK_SIZE}" font-weight="600" textLength="${WORDMARK_WIDTH}" lengthAdjust="spacingAndGlyphs">`,
    `${WORDMARK_TEXT}</text>`,
  ].join("");
}

function svgDocument(width: number, height: number, body: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`;
}

function iconAsset(color: IconColor, shape: IconShape): BrandAsset {
  return {
    file: shape === "rounded" ? `robots-icon-${color}` : `robots-icon-square-${color}`,
    label: shape === "rounded" ? `${COLOR_NAME[color]} icon` : `${COLOR_NAME[color]} square`,
    svg: svgDocument(ICON_SIZE, ICON_SIZE, mark(color, shape, 0, 0)),
    width: ICON_SIZE,
    height: ICON_SIZE,
    surface: color === "night" ? "light" : "dark",
  };
}

function lockupAsset(color: IconColor, ink: Ink, space: BrandSpace): BrandAsset {
  const pad = space === "safe" ? CLEAR_SPACE : 0;
  const width = ICON_SIZE + LOCKUP_GAP + WORDMARK_WIDTH + pad * 2;
  const height = ICON_SIZE + pad * 2;
  return {
    file: `robots-logo-${color}-${ink}${space === "safe" ? "-clear-space" : ""}`,
    label: `${COLOR_NAME[color]} icon, ${ink} name`,
    svg: svgDocument(
      width,
      height,
      mark(color, "rounded", pad, pad) + wordmark(ink, pad + ICON_SIZE + LOCKUP_GAP, pad + LOCKUP_BASELINE),
    ),
    width,
    height,
    surface: ink === "dark" ? "light" : "dark",
  };
}

export const BRAND_ICON = iconAsset("mist", "rounded");

export const BRAND_ICONS: readonly BrandAsset[] = [
  BRAND_ICON,
  iconAsset("white", "rounded"),
  iconAsset("night", "rounded"),
];

export const BRAND_SQUARES: readonly BrandAsset[] = [
  iconAsset("mist", "square"),
  iconAsset("white", "square"),
  iconAsset("night", "square"),
];

const LOCKUP_STYLES: readonly (readonly [IconColor, Ink])[] = [
  ["mist", "dark"],
  ["mist", "light"],
  ["white", "dark"],
  ["night", "light"],
];

export const BRAND_LOCKUPS: Record<BrandSpace, readonly BrandAsset[]> = {
  tight: LOCKUP_STYLES.map(([color, ink]) => lockupAsset(color, ink, "tight")),
  safe: LOCKUP_STYLES.map(([color, ink]) => lockupAsset(color, ink, "safe")),
};

export const BRAND_LOCKUP = lockupAsset("mist", "dark", "tight");

export const BRAND_ASSETS: readonly BrandAsset[] = [
  ...BRAND_ICONS,
  ...BRAND_SQUARES,
  ...BRAND_LOCKUPS.tight,
  ...BRAND_LOCKUPS.safe,
];

export function brandAssetPath(asset: BrandAsset): `${typeof BRAND_ROUTE}/${string}.svg` {
  return `${BRAND_ROUTE}/${asset.file}.svg`;
}

export function findBrandAsset(fileName: string): BrandAsset | undefined {
  return BRAND_ASSETS.find((asset) => `${asset.file}.svg` === fileName);
}

export function brandPngWidth(asset: BrandAsset): 1024 | 2048 {
  return asset.width === asset.height ? 1024 : 2048;
}
