import { AVATAR_HUES } from "@openbot/contracts/ipc";
import { describe, expect, it } from "vitest";
import {
  ROBOT_COLOR_CHOICES,
  ROBOT_PRESET_IDS,
  robotAvatarLook,
  robotAvatarSvg,
  robotColourFor,
  robotPresetIdForSeed,
  robotPresetSeed,
} from "./robot-avatar";
import { ROBOT_PARTS } from "./robot-character";

describe("robotAvatarLook", () => {
  it("gives a saved agent the same robot every time", () => {
    const first = robotAvatarLook("agent-7f3c", 215, null);
    expect(robotAvatarLook("agent-7f3c", 215, null)).toEqual(first);
    expect(first.colour).toBe("blue");
  });

  it("spreads seeds across many robot presets", () => {
    const presets = new Set(Array.from({ length: 200 }, (_, index) => robotPresetIdForSeed(`agent-${index}`)));
    expect(presets.size).toBe(ROBOT_PRESET_IDS.length);
  });

  it("maps every avatar hue to one of the robot colours", () => {
    const colours = AVATAR_HUES.map((hue) => robotAvatarLook("agent", hue, null).colour);
    expect(colours).toEqual(["red", "orange", "orange", "green", "green", "teal", "blue", "purple", "purple", "pink"]);
  });

  it("maps custom colours to the nearest robot fill", () => {
    expect(robotAvatarLook("agent", null, "#a3a3a3").colour).toBe("slate");
    expect(robotAvatarLook("agent", null, "#34479c").colour).toBe("blue");
    expect(robotColourFor("#F27BA5")).toBe("pink");
  });

  it("lets a picked preset override the seed hash", () => {
    for (const preset of ROBOT_PRESET_IDS) {
      expect(robotPresetIdForSeed(robotPresetSeed("agent-42", preset))).toBe(preset);
    }
    expect(robotPresetSeed("agent-42", robotPresetIdForSeed("agent-42"))).toBe("agent-42");
  });

  it("offers one colour choice per robot colour", () => {
    expect(ROBOT_COLOR_CHOICES.map((choice) => choice.robot)).toEqual([...ROBOT_PARTS.colour]);
  });

  it("draws a round robot head with a dark visor", () => {
    const svg = robotAvatarSvg("agent-7f3c", 150, null);
    expect(svg).toContain('fill="#2F8A5B"');
    expect(svg).toContain('fill="#1b2632"');
    expect(svg).toContain('clip-path="url(#robot-round)"');
  });
});

describe("robotPresetSeed", () => {
  it("keeps the automatic colour when another robot is picked", () => {
    const base = robotAvatarLook("agent-42", null, null).colour;
    for (const preset of ROBOT_PRESET_IDS) {
      expect(robotAvatarLook(robotPresetSeed("agent-42", preset), null, null).colour).toBe(base);
    }
  });
});
