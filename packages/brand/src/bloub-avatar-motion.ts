export type AvatarMood = "idle" | "working" | "waiting" | "failed" | "responded" | "connecting" | "asleep";

export const AVATAR_BUSY_BREATHE = 0.03;

export function avatarMoodIsBusy(mood: AvatarMood): boolean {
  return mood === "working" || mood === "connecting";
}
