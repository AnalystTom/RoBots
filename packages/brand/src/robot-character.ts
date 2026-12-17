import { ROBOT_COLOUR_GLOWS, ROBOT_PART_ART } from "./robot-character-parts";

export const ROBOT_PARTS = {
  colour: ["green", "red", "teal", "purple", "slate", "pink", "orange", "blue"],
  headwear: ["antenna", "hood", "chef-hat", "mortarboard", "deerstalker", "top-hat"],
  face: ["terminal", "grumpy", "monocle", "magnifier", "glasses", "hearts", "aviators", "happy"],
  outfit: ["hoodie", "chef-jacket", "tweed", "cape", "turtleneck", "t-shirt", "vest", "tuxedo"],
  extra: ["none", "ring-light", "confetti", "steam"],
} as const;

export type RobotSlot = keyof typeof ROBOT_PARTS;
export type RobotLook = { [Slot in RobotSlot]: (typeof ROBOT_PARTS)[Slot][number] };
export type RobotColour = RobotLook["colour"];

export const ROBOT_COLOUR_FILLS: Readonly<Record<RobotColour, `#${string}`>> = {
  green: "#2F8A5B",
  red: "#D9483B",
  teal: "#2C7672",
  purple: "#6D54B5",
  slate: "#4B5563",
  pink: "#D9467F",
  orange: "#E8962B",
  blue: "#3457C9",
};

const EARS =
  '<rect x="44" y="108" width="20" height="44" rx="8" fill="#c3cfda"/><rect x="192" y="108" width="20" height="44" rx="8" fill="#c3cfda"/>';
const NECK = '<rect x="110" y="174" width="36" height="22" rx="8" fill="#a9b8c6"/>';
const HEAD =
  '<rect x="58" y="68" width="140" height="116" rx="36" fill="#f1f5f8"/><path d="M58 146h140v2a36 36 0 0 1-36 36H94a36 36 0 0 1-36-36z" fill="#dde5ec"/><rect x="74" y="88" width="108" height="72" rx="24" fill="#1b2632"/><rect x="86" y="95" width="34" height="7" rx="3.5" fill="#fff" opacity=".12"/>';
const ROUND_CLIP = '<defs><clipPath id="robot-round"><circle cx="128" cy="128" r="128"/></clipPath></defs>';

export function robotCharacterSvg(look: RobotLook): string {
  const hat = ROBOT_PART_ART.headwear[look.headwear];
  const eyes = ROBOT_PART_ART.face[look.face];
  const clothes = ROBOT_PART_ART.outfit[look.outfit];
  const more = ROBOT_PART_ART.extra[look.extra];
  const ears = look.headwear === "hood" ? "" : EARS;
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">',
    ROUND_CLIP,
    '<g clip-path="url(#robot-round)">',
    `<rect width="256" height="256" fill="${ROBOT_COLOUR_FILLS[look.colour]}"/>`,
    more.back ?? "",
    clothes.back ?? "",
    NECK,
    clothes.front ?? "",
    (hat.back ?? "").replace("GLOW", ROBOT_COLOUR_GLOWS[look.colour]),
    ears,
    more.front ?? "",
    HEAD,
    eyes.back ?? "",
    hat.front ?? "",
    eyes.front ?? "",
    "</g></svg>",
  ].join("");
}
