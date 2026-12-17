import { robotAvatarSvg } from "@openbot/brand/robot-avatar";
import type { AvatarColor, AvatarHue } from "@openbot/contracts/ipc";

export type AvatarMotion = "hover" | "always" | "idle";
export {
  AVATAR_COLOR_CHOICES,
  AVATAR_HUE_CHOICES,
  type AvatarColorChoice,
  avatarHeadColor,
  avatarHueForColor,
  avatarHueSwatch,
  isAvatarColorChoice,
} from "@openbot/brand/bloub-avatar";
export { AVATAR_BUSY_BREATHE, type AvatarMood, avatarMoodIsBusy } from "@openbot/brand/bloub-avatar-motion";
export {
  isRobotColorChoice,
  ROBOT_COLOR_CHOICES,
  ROBOT_PRESET_IDS,
  type RobotColorChoice,
  type RobotPresetId,
  robotAvatarDataUri,
  robotAvatarFill,
  robotPresetIdForSeed,
  robotPresetSeed,
} from "@openbot/brand/robot-avatar";

export function createStaticAvatarSvg(
  seed: string,
  hue: AvatarHue | null,
  color: AvatarColor | null = null,
): SVGSVGElement {
  const parsed = new DOMParser().parseFromString(robotAvatarSvg(seed, hue, color), "image/svg+xml");
  const svg = document.importNode(parsed.documentElement, true);
  if (!(svg instanceof SVGSVGElement)) throw new Error("The robot avatar did not parse as SVG.");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  return svg;
}
