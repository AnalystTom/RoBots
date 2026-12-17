import { robotAvatarSvg } from "@openbot/brand/robot-avatar";
import type { AvatarColor, AvatarHue } from "@openbot/contracts/ipc";
import { ImageFormat, Skia } from "@shopify/react-native-skia";

export const ROBOT_PICTURE_STYLE = "robot-1";

export function nameHash(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index++) hash = Math.imul(hash ^ value.charCodeAt(index), 0x01000193);
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export function renderRobotPicture(
  seed: string,
  hue: AvatarHue | null,
  color: AvatarColor | null,
  pixels: number,
): string {
  const svg = Skia.SVG.MakeFromString(robotAvatarSvg(seed, hue, color));
  if (!svg) throw new Error("The robot avatar SVG did not parse.");
  const surface = Skia.Surface.Make(pixels, pixels);
  if (!surface) throw new Error("The robot avatar surface is unavailable.");
  surface.getCanvas().drawSvg(svg, pixels, pixels);
  surface.flush();
  return surface.makeImageSnapshot().encodeToBase64(ImageFormat.PNG);
}
