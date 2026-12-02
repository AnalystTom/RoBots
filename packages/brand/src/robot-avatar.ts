import { type AvatarColor, type AvatarHue, isAvatarColor, nearestAvatarHue } from "@openbot/contracts/ipc";
import { SERVER_APPEARANCE_SHAPES, type ServerAppearance } from "@openbot/contracts/team-protocol/host-appearance-v1";
import {
  AVATAR_COLOR_CHOICES,
  type AvatarColorChoice,
  avatarHeadColor,
  avatarIdentitySeed,
  serverPlushHex,
} from "./bloub-avatar";
import {
  ROBOT_COLOUR_FILLS,
  ROBOT_PARTS,
  type RobotColour,
  type RobotLook,
  robotCharacterSvg,
} from "./robot-character";

type RobotParts = Omit<RobotLook, "colour">;

export const ROBOT_PRESETS = [
  { id: "assistant", parts: { headwear: "antenna", face: "happy", outfit: "vest", extra: "none" } },
  { id: "researcher", parts: { headwear: "deerstalker", face: "magnifier", outfit: "tweed", extra: "none" } },
  { id: "coder", parts: { headwear: "hood", face: "terminal", outfit: "hoodie", extra: "none" } },
  { id: "writer", parts: { headwear: "mortarboard", face: "glasses", outfit: "turtleneck", extra: "none" } },
  { id: "analyst", parts: { headwear: "top-hat", face: "monocle", outfit: "tuxedo", extra: "none" } },
  { id: "creator", parts: { headwear: "antenna", face: "hearts", outfit: "t-shirt", extra: "ring-light" } },
  { id: "chef", parts: { headwear: "chef-hat", face: "happy", outfit: "chef-jacket", extra: "steam" } },
  { id: "hero", parts: { headwear: "antenna", face: "aviators", outfit: "cape", extra: "confetti" } },
  { id: "critic", parts: { headwear: "chef-hat", face: "grumpy", outfit: "chef-jacket", extra: "steam" } },
  { id: "professor", parts: { headwear: "mortarboard", face: "monocle", outfit: "tweed", extra: "none" } },
  { id: "detective", parts: { headwear: "deerstalker", face: "magnifier", outfit: "cape", extra: "none" } },
  { id: "keynote", parts: { headwear: "antenna", face: "glasses", outfit: "turtleneck", extra: "none" } },
  { id: "hustler", parts: { headwear: "antenna", face: "aviators", outfit: "vest", extra: "none" } },
  { id: "host", parts: { headwear: "top-hat", face: "happy", outfit: "tuxedo", extra: "confetti" } },
] as const satisfies ReadonlyArray<{ id: string; parts: RobotParts }>;

export type RobotPresetId = (typeof ROBOT_PRESETS)[number]["id"];

export const ROBOT_PRESET_IDS: readonly RobotPresetId[] = ROBOT_PRESETS.map((preset) => preset.id);

const PRESET_SEED_PATTERN = /:robot:([a-z-]+)$/;

const HUE_ROBOT_COLOURS: Readonly<Record<AvatarHue, RobotColour>> = {
  0: "red",
  30: "orange",
  55: "orange",
  100: "green",
  150: "green",
  185: "teal",
  215: "blue",
  245: "purple",
  280: "purple",
  320: "pink",
};

export function robotAvatarLook(seed: string, hue: AvatarHue | null, color: AvatarColor | null = null): RobotLook {
  return { colour: robotColourOf(seed, hue, color), ...presetFor(robotPresetIdForSeed(seed)).parts };
}

function robotColourOf(seed: string, hue: AvatarHue | null, color: AvatarColor | null): RobotColour {
  if (color !== null) return robotColourFor(color);
  if (hue !== null) return HUE_ROBOT_COLOURS[hue];
  return robotColourFor(avatarHeadColor(seed, null));
}

export function robotAvatarSvg(seed: string, hue: AvatarHue | null, color: AvatarColor | null = null): string {
  return robotCharacterSvg(robotAvatarLook(seed, hue, color));
}

const dataUris = new Map<string, string>();

export function robotAvatarDataUri(seed: string, hue: AvatarHue | null, color: AvatarColor | null = null): string {
  return robotLookDataUri(robotAvatarLook(seed, hue, color));
}

export function robotServerLook(serverId: string, appearance: ServerAppearance | null | undefined): RobotLook {
  const shape = appearance?.shape ?? SERVER_APPEARANCE_SHAPES[0];
  const preset = requiredPreset(SERVER_APPEARANCE_SHAPES.indexOf(shape) % ROBOT_PRESETS.length);
  return { colour: robotColourFor(serverPlushHex(serverId, appearance?.color ?? null)), ...preset.parts };
}

export function robotServerSvg(serverId: string, appearance: ServerAppearance | null | undefined): string {
  return robotCharacterSvg(robotServerLook(serverId, appearance));
}

function robotLookDataUri(look: RobotLook): string {
  const key = `${look.colour}.${look.headwear}.${look.face}.${look.outfit}.${look.extra}`;
  const known = dataUris.get(key);
  if (known) return known;
  const uri = `data:image/svg+xml,${encodeURIComponent(robotCharacterSvg(look))}`;
  dataUris.set(key, uri);
  return uri;
}

export function robotPresetIdForSeed(seed: string): RobotPresetId {
  const named = PRESET_SEED_PATTERN.exec(seed)?.[1];
  const preset = ROBOT_PRESETS.find((candidate) => candidate.id === named);
  if (preset) return preset.id;
  return requiredPreset(stableIndex(seed, ROBOT_PRESETS.length)).id;
}

export function robotPresetSeed(seed: string, preset: RobotPresetId): string {
  const identity = avatarIdentitySeed(seed);
  return robotPresetIdForSeed(identity) === preset ? identity : `${identity}:robot:${preset}`;
}

export function robotColourFor(color: string): RobotColour {
  const hex = color.toLowerCase();
  if (!isAvatarColor(hex)) return "slate";
  const hue = nearestAvatarHue(hex);
  return hue === null ? "slate" : HUE_ROBOT_COLOURS[hue];
}

export type RobotColorChoice = AvatarColorChoice & { robot: RobotColour };

export const ROBOT_COLOR_CHOICES: readonly RobotColorChoice[] = ROBOT_PARTS.colour.flatMap((robot) => {
  const choice = AVATAR_COLOR_CHOICES.find((candidate) => robotColourOf("", candidate.hue, candidate.color) === robot);
  return choice ? [{ ...choice, robot, swatch: ROBOT_COLOUR_FILLS[robot] }] : [];
});

export function isRobotColorChoice(
  choice: RobotColorChoice,
  seed: string,
  hue: AvatarHue | null,
  color: AvatarColor | null | undefined,
): boolean {
  if (hue === null && (color ?? null) === null) return false;
  return robotAvatarLook(seed, hue, color ?? null).colour === choice.robot;
}

function presetFor(id: RobotPresetId): (typeof ROBOT_PRESETS)[number] {
  return ROBOT_PRESETS.find((preset) => preset.id === id) ?? requiredPreset(0);
}

function requiredPreset(index: number): (typeof ROBOT_PRESETS)[number] {
  return ROBOT_PRESETS[index] ?? ROBOT_PRESETS[0];
}

function stableIndex(value: string, length: number): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) % length;
}

export function robotAvatarFill(seed: string, hue: AvatarHue | null, color: AvatarColor | null = null): AvatarColor {
  return ROBOT_COLOUR_FILLS[robotColourOf(seed, hue, color)];
}
