import { AVATAR_BUSY_BREATHE, type AvatarMood, avatarMoodIsBusy } from "@openbot/brand/bloub-avatar-motion";
import { robotAvatarDataUri } from "@openbot/brand/robot-avatar";
import type { AvatarColor, AvatarHue } from "@openbot/contracts/ipc";
import { createMemo, createSignal } from "solid-js";
import { useAmbientMotion } from "../../ambient-motion";
import type { AvatarMotion } from "../../bloub-avatar";
import type { AgentProfile } from "../../data";

interface AgentAvatarProps {
  agent?: Pick<AgentProfile, "avatarSeed" | "avatarHue" | "avatarColor" | "avatarUrl"> | undefined;
  seed?: string | undefined;
  hue?: AvatarHue | null;
  color?: AvatarColor | null | undefined;
  url?: string | null | undefined;
  motion?: AvatarMotion;
  mood?: AvatarMood;
  paused?: boolean;
  class?: string;
  style?: Record<string, string>;
}

export function AgentAvatar(props: AgentAvatarProps) {
  const seed = () => props.seed ?? props.agent?.avatarSeed ?? "agent";
  const hue = () => (props.hue !== undefined ? props.hue : (props.agent?.avatarHue ?? null));
  const color = () =>
    props.color !== undefined || props.hue !== undefined ? (props.color ?? null) : (props.agent?.avatarColor ?? null);
  const url = () => (props.url !== undefined ? props.url : (props.agent?.avatarUrl ?? null));
  const mood = (): AvatarMood => props.mood ?? "idle";
  const [failedUrl, setFailedUrl] = createSignal<string | null>(null);
  const photo = () => {
    const current = url();
    return current && current !== failedUrl() ? current : null;
  };
  const robot = createMemo(() => robotAvatarDataUri(seed(), hue(), color()));
  const ambientMotion = useAmbientMotion();
  const breathe = () =>
    avatarMoodIsBusy(mood()) && ambientMotion() && props.paused !== true ? String(AVATAR_BUSY_BREATHE) : undefined;
  const style = (): Record<string, string> | undefined => {
    const amount = breathe();
    return amount ? { ...props.style, "--agent-avatar-breathe": amount } : props.style;
  };
  return (
    <span
      class={`agent-avatar agent-avatar-motion-${props.motion ?? "hover"} agent-avatar-custom ${props.class ?? ""}`}
      style={style()}
      data-avatar={photo() ? "image" : "robot"}
      data-mood={mood()}
      data-breathe={breathe()}
      aria-hidden="true"
    >
      <img
        src={photo() ?? robot()}
        alt=""
        draggable={false}
        onError={() => {
          const failed = photo();
          if (failed) setFailedUrl(failed);
        }}
      />
    </span>
  );
}
