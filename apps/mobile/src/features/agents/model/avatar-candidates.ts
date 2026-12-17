import {
  ROBOT_PRESET_IDS,
  type RobotPresetId,
  robotPresetIdForSeed,
  robotPresetSeed,
} from "@openbot/brand/robot-avatar";
import * as Crypto from "expo-crypto";

interface AvatarCandidates {
  namespace: string;
  batch: number;
  seeds: string[];
}

const SHUFFLE_STEP = 5;

export function createAvatarCandidates(seed: string, previous?: AvatarCandidates): AvatarCandidates {
  const namespace = previous?.namespace ?? seed;
  const batch = previous ? previous.batch + 1 : 0;
  const start = robotPresetIndex(seed) + batch * SHUFFLE_STEP;
  const seeds = ROBOT_PRESET_IDS.map((_, offset) =>
    robotPresetSeed(namespace, ROBOT_PRESET_IDS[(start + offset) % ROBOT_PRESET_IDS.length] ?? "assistant"),
  );
  return { namespace, batch, seeds };
}

function robotPresetIndex(seed: string): number {
  return Math.max(0, ROBOT_PRESET_IDS.indexOf(robotPresetIdForSeed(seed)));
}

export function randomOtherRobotPreset(current: RobotPresetId): RobotPresetId {
  const others = ROBOT_PRESET_IDS.filter((preset) => preset !== current);
  return others[Math.floor(Math.random() * others.length)] ?? current;
}

export function newAvatarSeed(): string {
  return `mobile:${Crypto.randomUUID().replaceAll("-", "")}`;
}
