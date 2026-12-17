import { ROBOTS_COLORS, ROBOTS_MARK, ROBOTS_MARK_SIZE } from "@openbot/brand/robots-mark";
import type { ContentImageMark } from "./content-images";
import { RIVAL_MARK_SHAPES, type RivalMarkName } from "./src/components/compare/rival-mark-shapes";

const LOGO_CORNER_RATIO = 50 / 240;
const LOGO_MARK_SCALE = 0.72;
export const FONT_FAMILY = '"Inter Variable", Inter, system-ui, sans-serif';

export function drawMark(
  context: CanvasRenderingContext2D,
  mark: ContentImageMark,
  x: number,
  y: number,
  size: number,
): void {
  if (mark === "openbot") drawRobotsMark(context, x, y, size);
  else drawRivalMark(context, mark, x, y, size);
}

function drawRobotsMark(context: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  const { antennaStem, antennaBall, head, face, leftEye, rightEye } = ROBOTS_MARK;
  context.save();
  context.translate(x, y);
  roundedRect(context, 0, 0, size, size, size * LOGO_CORNER_RATIO);
  context.fillStyle = ROBOTS_COLORS.panel;
  context.fill();
  const scale = (size * LOGO_MARK_SCALE) / ROBOTS_MARK_SIZE;
  const offset = (size - ROBOTS_MARK_SIZE * scale) / 2;
  context.translate(offset, offset);
  context.scale(scale, scale);
  roundedRect(context, antennaStem.x, antennaStem.y, antennaStem.width, antennaStem.height, antennaStem.rx);
  context.fillStyle = ROBOTS_COLORS.antennaStem;
  context.fill();
  fillCircle(context, antennaBall.cx, antennaBall.cy, antennaBall.r, ROBOTS_COLORS.antennaBall);
  roundedRect(context, head.x, head.y, head.width, head.height, head.rx);
  context.fillStyle = ROBOTS_COLORS.head;
  context.fill();
  context.strokeStyle = ROBOTS_COLORS.headStroke;
  context.lineWidth = head.strokeWidth;
  context.stroke();
  roundedRect(context, face.x, face.y, face.width, face.height, face.rx);
  context.fillStyle = ROBOTS_COLORS.face;
  context.fill();
  fillCircle(context, leftEye.cx, leftEye.cy, leftEye.r, ROBOTS_COLORS.eye);
  fillCircle(context, rightEye.cx, rightEye.cy, rightEye.r, ROBOTS_COLORS.eye);
  context.restore();
}

function fillCircle(context: CanvasRenderingContext2D, x: number, y: number, radius: number, color: string): void {
  context.beginPath();
  context.arc(x, y, radius, 0, Math.PI * 2);
  context.fillStyle = color;
  context.fill();
}

function drawRivalMark(
  context: CanvasRenderingContext2D,
  mark: RivalMarkName,
  x: number,
  y: number,
  size: number,
): void {
  const shape = RIVAL_MARK_SHAPES[mark];
  const [minX, minY, boxWidth, boxHeight] = shape.viewBox;
  context.save();
  context.translate(x, y);
  context.scale(size / boxWidth, size / boxHeight);
  context.translate(-minX, -minY);
  context.fillStyle = "#ffffff";
  context.fill(new Path2D(shape.path), shape.fillRule ?? "evenodd");
  context.restore();
}

export function roundedRect(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  context.beginPath();
  context.roundRect(x, y, width, height, radius);
}
