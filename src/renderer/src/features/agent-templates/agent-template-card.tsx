import { AppLogo } from "@openbot/brand";
import { ROBOTS_COLORS, robotsIconSvg } from "@openbot/brand/robots-mark";
import { AGENT_TEMPLATE_CARD, type AgentTemplatePreview } from "@openbot/contracts/ipc";
import { avatarHeadColor, createStaticAvatarSvg } from "@openbot/ui/bloub-avatar";
import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { loadImage, loadSvg } from "../../avatar-canvas";

const { width: WIDTH, height: HEIGHT } = AGENT_TEMPLATE_CARD;
const BODY = { y: 60, size: 510, photoX: 45 };
const ROBOT = { size: 400, lift: 24 };
const GLOW = { radius: 360, opacity: 0.5 };
const SHADOW = { width: 250, height: 22, opacity: 0.45, blur: 10, y: 470 };
const BYLINE_MARK = { canvas: 64, panelInset: 0, panelRadius: 14, markScale: 0.78 };
const PHOTO_SIZE = 300;
const COLUMN = { x: 620, width: 520, centre: 300, bottom: 482 };
const NAME = { size: 72, lineHeight: 76, letterSpacing: -1.4, maxLines: 2, minSize: 52 };
const ROLE = { size: 27, lineHeight: 36, width: 500, maxLines: 2, gap: 32 };
const BYLINE = { size: 20, height: 34, mark: 24, markGap: 8, gap: 42 };
const TEXT = { name: "#ffffff", role: "#e0e0e0", byline: "#b8b8b8" };
export const FONT = '"Inter Variable", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

export async function renderAgentTemplateCard(preview: AgentTemplatePreview): Promise<Uint8Array> {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("The share card cannot be drawn.");

  const [mark] = await Promise.all([
    loadBylineMark(),
    document.fonts.load(`800 ${NAME.size}px ${FONT}`),
    document.fonts.load(`500 ${ROLE.size}px ${FONT}`),
  ]);

  context.fillStyle = "#000000";
  context.fillRect(0, 0, WIDTH, HEIGHT);
  drawGlow(context, avatarHeadColor(preview.avatarSeed, preview.avatarHue));
  if (preview.avatarImage) {
    await drawPhoto(context, preview.avatarImage);
  } else {
    drawContactShadow(context);
    await drawRobot(context, preview);
  }
  drawColumn(context, preview, mark);

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("The share card cannot be encoded.");
  return new Uint8Array(await blob.arrayBuffer());
}

function loadBylineMark(): Promise<HTMLImageElement> {
  const svg = robotsIconSvg({
    ...BYLINE_MARK,
    panel: ROBOTS_COLORS.panel,
    antennaBall: ROBOTS_COLORS.antennaBall,
    eye: ROBOTS_COLORS.eye,
  });
  return loadImage(new Blob([svg], { type: "image/svg+xml" }));
}

function drawGlow(context: CanvasRenderingContext2D, color: string): void {
  const cx = BODY.photoX + BODY.size / 2;
  const cy = BODY.y + BODY.size / 2;
  const gradient = context.createRadialGradient(cx, cy, 0, cx, cy, GLOW.radius);
  gradient.addColorStop(0, color);
  gradient.addColorStop(1, "transparent");
  context.save();
  context.globalAlpha = GLOW.opacity;
  context.fillStyle = gradient;
  context.fillRect(0, 0, WIDTH, HEIGHT);
  context.restore();
}

async function drawRobot(context: CanvasRenderingContext2D, preview: AgentTemplatePreview): Promise<void> {
  const svg = createStaticAvatarSvg(preview.avatarSeed, preview.avatarHue);
  const image = await loadSvg(svg, ROBOT.size);
  const x = BODY.photoX + (BODY.size - ROBOT.size) / 2;
  const y = BODY.y + (BODY.size - ROBOT.size) / 2 - ROBOT.lift;
  context.drawImage(image, x, y, ROBOT.size, ROBOT.size);
}

function drawContactShadow(context: CanvasRenderingContext2D): void {
  context.save();
  context.globalAlpha = SHADOW.opacity;
  context.filter = `blur(${SHADOW.blur}px)`;
  context.fillStyle = "#000000";
  context.beginPath();
  context.ellipse(
    BODY.photoX + BODY.size / 2,
    SHADOW.y + SHADOW.height / 2,
    SHADOW.width / 2,
    SHADOW.height / 2,
    0,
    0,
    Math.PI * 2,
  );
  context.fill();
  context.restore();
}

async function drawPhoto(
  context: CanvasRenderingContext2D,
  photo: NonNullable<AgentTemplatePreview["avatarImage"]>,
): Promise<void> {
  const image = await loadImage(new Blob([new Uint8Array(photo.bytes)], { type: photo.mimeType }));
  const cx = BODY.photoX + BODY.size / 2;
  const cy = BODY.y + BODY.size / 2;
  const radius = PHOTO_SIZE / 2;
  const scale = Math.max(PHOTO_SIZE / image.naturalWidth, PHOTO_SIZE / image.naturalHeight);
  const drawWidth = image.naturalWidth * scale;
  const drawHeight = image.naturalHeight * scale;
  context.save();
  context.shadowColor = "rgba(0, 0, 0, 0.55)";
  context.shadowBlur = 28;
  context.shadowOffsetY = 14;
  context.beginPath();
  context.arc(cx, cy, radius, 0, Math.PI * 2);
  context.fillStyle = "#000000";
  context.fill();
  context.restore();
  context.save();
  context.beginPath();
  context.arc(cx, cy, radius, 0, Math.PI * 2);
  context.clip();
  context.drawImage(image, cx - drawWidth / 2, cy - drawHeight / 2, drawWidth, drawHeight);
  context.restore();
}
function drawColumn(context: CanvasRenderingContext2D, preview: AgentTemplatePreview, mark: HTMLImageElement): void {
  const { x, width } = COLUMN;
  context.textAlign = "left";
  context.textBaseline = "top";

  const nameSize = fittedNameSize(context, preview.name, width);
  const nameLineHeight = Math.round((NAME.lineHeight * nameSize) / NAME.size);
  setNameFont(context, nameSize);
  const name = wrapLines(context, preview.name, width, NAME.maxLines);

  context.letterSpacing = "0px";
  context.font = `500 ${ROLE.size}px ${FONT}`;
  const roleText = (preview.title || preview.description).replace(/\s+/gu, " ").trim();
  const role = roleText ? wrapLines(context, roleText, ROLE.width, ROLE.maxLines) : [];

  const nameHeight = name.length * nameLineHeight;
  const roleHeight = role.length > 0 ? ROLE.gap + role.length * ROLE.lineHeight : 0;
  const height = nameHeight + roleHeight + BYLINE.gap + BYLINE.height;
  let y = Math.min(COLUMN.centre - height / 2, COLUMN.bottom - height);

  setNameFont(context, nameSize);
  context.fillStyle = TEXT.name;
  for (const line of name) {
    context.fillText(line, x, y + (nameLineHeight - nameSize) / 2);
    y += nameLineHeight;
  }
  context.letterSpacing = "0px";
  if (role.length > 0) {
    y += ROLE.gap;
    context.font = `500 ${ROLE.size}px ${FONT}`;
    context.fillStyle = TEXT.role;
    for (const line of role) {
      context.fillText(line, x, y + (ROLE.lineHeight - ROLE.size) / 2);
      y += ROLE.lineHeight;
    }
  }
  y += BYLINE.gap;
  drawByline(context, x, y, mark);
  context.textAlign = "start";
  context.textBaseline = "alphabetic";
}

function drawByline(context: CanvasRenderingContext2D, x: number, y: number, mark: HTMLImageElement): void {
  context.font = `500 ${BYLINE.size}px ${FONT}`;
  context.fillStyle = TEXT.byline;
  const textY = y + (BYLINE.mark - BYLINE.size) / 2;
  context.fillText("by", x, textY);
  const markX = x + context.measureText("by").width + BYLINE.markGap;
  context.drawImage(mark, markX, y, BYLINE.mark, BYLINE.mark);
  context.fillText("RoBots", markX + BYLINE.mark + BYLINE.markGap, textY);
}

function setNameFont(context: CanvasRenderingContext2D, size: number): void {
  context.font = `800 ${size}px ${FONT}`;
  context.letterSpacing = `${(NAME.letterSpacing * size) / NAME.size}px`;
}

function fittedNameSize(context: CanvasRenderingContext2D, name: string, width: number) {
  const longest = name
    .trim()
    .split(/\s+/u)
    .reduce((widest, word) => (word.length > widest.length ? word : widest), "");
  let size = NAME.size;
  for (; size > NAME.minSize; size -= 1) {
    setNameFont(context, size);
    if (context.measureText(longest).width <= width) break;
  }
  return size;
}
export async function drawLogo(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  colors: { logo: string; logoEye: string },
): Promise<void> {
  const host = document.createElement("span");
  const dispose = render(() => <AppLogo variant="production" />, host);
  flush();
  const svg = host.querySelector("svg")?.cloneNode(true);
  dispose();
  if (!(svg instanceof SVGSVGElement)) return;
  svg.querySelector(".app-logo-background")?.setAttribute("fill", colors.logo);
  for (const eye of svg.querySelectorAll(".app-logo-eye")) {
    eye.setAttribute("fill", "none");
    eye.setAttribute("stroke", colors.logoEye);
    eye.setAttribute("stroke-width", "9.5");
    eye.setAttribute("stroke-linecap", "round");
    eye.setAttribute("stroke-linejoin", "round");
  }
  context.drawImage(await loadSvg(svg, size), x, y, size, size);
}
function wrapLines(context: CanvasRenderingContext2D, text: string, width: number, max: number): string[] {
  const lines: string[] = [];
  let line = "";
  const words = text.trim().split(" ");
  for (const [index, word] of words.entries()) {
    const next = line ? `${line} ${word}` : word;
    if (context.measureText(next).width <= width) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    line = word;
    if (lines.length === max) {
      lines[max - 1] = ellipsize(context, `${lines[max - 1]} ${words.slice(index).join(" ")}`, width);
      return lines;
    }
  }
  if (line && lines.length < max) lines.push(line);
  return lines.map((item) => (context.measureText(item).width > width ? ellipsize(context, item, width) : item));
}
export function ellipsize(context: CanvasRenderingContext2D, text: string, width: number): string {
  let value = text;
  while (value && context.measureText(`${value}…`).width > width) {
    const space = value.lastIndexOf(" ");
    value = space > 0 ? value.slice(0, space) : value.slice(0, -1);
  }
  return `${value.replace(/[\s,.;:]+$/u, "")}…`;
}
