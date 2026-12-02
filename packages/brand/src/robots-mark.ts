export const ROBOTS_MARK_SIZE = 64;

export const ROBOTS_MARK = {
  antennaStem: { x: 30, y: 4, width: 4, height: 11, rx: 2 },
  antennaBall: { cx: 32, cy: 5, r: 4.5 },
  head: { x: 6, y: 14, width: 52, height: 42, rx: 13, strokeWidth: 2.5 },
  face: { x: 12, y: 21, width: 40, height: 27, rx: 9 },
  leftEye: { cx: 24, cy: 34.5, r: 4 },
  rightEye: { cx: 40, cy: 34.5, r: 4 },
} as const;

export const ROBOTS_COLORS = {
  panel: "#f4f5f7",
  head: "#ffffff",
  headStroke: "#c3cfda",
  antennaStem: "#a9b8c6",
  antennaBall: "#2f6fdc",
  face: "#1c2b39",
  eye: "#7fb3ff",
} as const;

export const ROBOTS_SPLASH = {
  light: "#e3ebf5",
  dark: "#171e26",
} as const;

export const ROBOTS_VARIANT_ANTENNA = {
  production: ROBOTS_COLORS.antennaBall,
  dev: "#ff9412",
  preview: "#31cf76",
} as const;

export interface RobotsMarkColors {
  antennaBall: string;
  eye: string;
}

export interface RobotsIconOptions extends RobotsMarkColors {
  canvas: number;
  panelInset: number;
  panelRadius: number;
  panel: string | null;
  markScale: number;
}

export function robotsMarkSvgBody(colors: RobotsMarkColors): string {
  const { antennaStem, antennaBall, head, face, leftEye, rightEye } = ROBOTS_MARK;
  return [
    `<rect x="${antennaStem.x}" y="${antennaStem.y}" width="${antennaStem.width}" height="${antennaStem.height}" rx="${antennaStem.rx}" fill="${ROBOTS_COLORS.antennaStem}"/>`,
    `<circle cx="${antennaBall.cx}" cy="${antennaBall.cy}" r="${antennaBall.r}" fill="${colors.antennaBall}"/>`,
    `<rect x="${head.x}" y="${head.y}" width="${head.width}" height="${head.height}" rx="${head.rx}" fill="${ROBOTS_COLORS.head}" stroke="${ROBOTS_COLORS.headStroke}" stroke-width="${head.strokeWidth}"/>`,
    `<rect x="${face.x}" y="${face.y}" width="${face.width}" height="${face.height}" rx="${face.rx}" fill="${ROBOTS_COLORS.face}"/>`,
    `<circle cx="${leftEye.cx}" cy="${leftEye.cy}" r="${leftEye.r}" fill="${colors.eye}"/>`,
    `<circle cx="${rightEye.cx}" cy="${rightEye.cy}" r="${rightEye.r}" fill="${colors.eye}"/>`,
  ].join("");
}

export function robotsMonoMarkSvg(fill: string): string {
  const { antennaStem, antennaBall, leftEye, rightEye } = ROBOTS_MARK;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${ROBOTS_MARK_SIZE} ${ROBOTS_MARK_SIZE}"><g fill="${fill}">`,
    `<rect x="${antennaStem.x}" y="${antennaStem.y}" width="${antennaStem.width}" height="${antennaStem.height}" rx="${antennaStem.rx}"/>`,
    `<circle cx="${antennaBall.cx}" cy="${antennaBall.cy}" r="${antennaBall.r}"/>`,
    `<path fill-rule="evenodd" d="M19 12.75h26a14.25 14.25 0 0 1 14.25 14.25v16a14.25 14.25 0 0 1-14.25 14.25h-26a14.25 14.25 0 0 1-14.25-14.25v-16a14.25 14.25 0 0 1 14.25-14.25zM21 21a9 9 0 0 0-9 9v9a9 9 0 0 0 9 9h22a9 9 0 0 0 9-9v-9a9 9 0 0 0-9-9z"/>`,
    `<circle cx="${leftEye.cx}" cy="${leftEye.cy}" r="${leftEye.r}"/>`,
    `<circle cx="${rightEye.cx}" cy="${rightEye.cy}" r="${rightEye.r}"/>`,
    "</g></svg>",
  ].join("");
}

export function robotsIconSvg(options: RobotsIconOptions): string {
  const { canvas, panelInset, panelRadius, panel, markScale } = options;
  const panelSize = canvas - panelInset * 2;
  const scale = (panelSize * markScale) / ROBOTS_MARK_SIZE;
  const offset = canvas / 2 - (ROBOTS_MARK_SIZE / 2) * scale;
  const panelRect =
    panel === null
      ? ""
      : `<rect x="${panelInset}" y="${panelInset}" width="${panelSize}" height="${panelSize}" rx="${panelRadius}" fill="${panel}"/>`;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas}" height="${canvas}" viewBox="0 0 ${canvas} ${canvas}">`,
    panelRect,
    `<g transform="translate(${offset} ${offset}) scale(${scale})">${robotsMarkSvgBody(options)}</g>`,
    "</svg>",
  ].join("");
}
