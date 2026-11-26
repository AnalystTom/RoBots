import { AVATAR_BUSY_BREATHE, type AvatarMood, avatarMoodIsBusy } from "@openbot/brand/bloub-avatar-motion";
import { robotAvatarSvg } from "@openbot/brand/robot-avatar";
import type { AvatarColor, AvatarHue } from "@openbot/contracts/ipc";
import { memo, useMemo } from "react";
import Animated, { convertToRGBA } from "react-native-reanimated";
import { SvgXml } from "react-native-svg";
import { useAgentActivity } from "@/features/workspace/components/use-agent-activity";
import { DISCONNECTED_APPEARANCE } from "@/features/workspace/components/use-connection-appearance";
import { useMobileWorkspaceSelector } from "@/features/workspace/context/mobile-workspace-context";
import { agentActivityMood } from "@/features/workspace/model/agent-activity";
import { showsOnline } from "@/features/workspace/model/server-status";
import { useMotionPreference } from "@/shared/lib/motion";
import { AgentPhoto, type AgentPhotoProps } from "./agent-photo";

interface RobotAvatarProps extends AgentPhotoProps {
  agentId: string;
  hue: AvatarHue | null;
  color?: AvatarColor | null;
  seed: string;
  size?: number;
  paused?: boolean;
  rings?: boolean;
}

export function RobotAvatar({
  activityMood,
  ...props
}: RobotAvatarProps & {
  activityMood?: AvatarMood;
}) {
  if (activityMood !== undefined) return <LiveRobotAvatar {...props} activityMood={activityMood} />;
  return <ChatRobotAvatar {...props} />;
}

function ChatRobotAvatar(props: RobotAvatarProps) {
  return <LiveRobotAvatar {...props} activityMood={agentActivityMood(useAgentActivity(props.agentId))} />;
}

function LiveRobotAvatar({
  agentId,
  serverId: hostId,
  activityMood,
  ...props
}: RobotAvatarProps & { activityMood: AvatarMood }) {
  const serverId = useMobileWorkspaceSelector(
    (workspace) => hostId ?? workspace.agents.find((agent) => agent.id === agentId)?.serverId,
  );
  const disconnected = useMobileWorkspaceSelector(
    (workspace) => !workspace.servers.some((server) => server.id === serverId && showsOnline(server)),
  );
  return (
    <RobotAvatarPreview
      {...props}
      agentId={agentId}
      serverId={serverId}
      disconnected={disconnected}
      mood={disconnected ? "idle" : activityMood}
    />
  );
}

export const RobotAvatarPreview = memo(function RobotAvatarPreview(
  props: Omit<RobotAvatarProps, "agentId"> & AgentPhotoProps & { disconnected?: boolean; mood?: AvatarMood },
) {
  const size = props.size ?? 54;
  const mood = props.mood ?? "idle";
  return (
    <AgentPhoto {...props} size={size} rings={props.rings ? !props.disconnected && avatarMoodIsBusy(mood) : undefined}>
      <RobotPicture
        seed={props.seed}
        hue={props.hue}
        color={props.color ?? null}
        size={size}
        disconnected={props.disconnected === true}
        breathes={avatarMoodIsBusy(mood) && props.paused !== true && props.disconnected !== true}
      />
    </AgentPhoto>
  );
});

export const RobotAvatarThumbnail = memo(function RobotAvatarThumbnail(
  props: Omit<RobotAvatarProps, "agentId"> & AgentPhotoProps & { disconnected?: boolean },
) {
  return (
    <AgentPhoto {...props} size={props.size ?? 48}>
      <AvatarThumbnail {...props} />
    </AgentPhoto>
  );
});

export const AvatarThumbnail = memo(function AvatarThumbnail({
  seed,
  hue,
  color = null,
  size = 48,
  disconnected = false,
}: Omit<RobotAvatarProps, "agentId"> & { disconnected?: boolean }) {
  return <RobotPicture seed={seed} hue={hue} color={color} size={size} disconnected={disconnected} breathes={false} />;
});

const BREATHE = {
  from: { transform: [{ scale: 1 - AVATAR_BUSY_BREATHE }] },
  to: { transform: [{ scale: 1 + AVATAR_BUSY_BREATHE }] },
};

function RobotPicture({
  seed,
  hue,
  color,
  size,
  disconnected,
  breathes,
}: {
  seed: string;
  hue: AvatarHue | null;
  color: AvatarColor | null;
  size: number;
  disconnected: boolean;
  breathes: boolean;
}) {
  const facesMove = useMotionPreference("agentFaces");
  const xml = useMemo(() => robotAvatarSvg(seed, hue, color), [seed, hue, color]);
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        { width: size, height: size, opacity: disconnected ? DISCONNECTED_APPEARANCE.opacity : 1 },
        breathes && facesMove
          ? {
              animationName: BREATHE,
              animationDuration: 1300,
              animationDirection: "alternate",
              animationIterationCount: "infinite",
              animationTimingFunction: "ease-in-out",
            }
          : null,
      ]}
    >
      <SvgXml xml={xml} width={size} height={size} />
    </Animated.View>
  );
}

function saturateColor(color: string, saturation: number) {
  if (saturation >= 1) return color;
  const [r, g, b, a] = convertToRGBA(color);
  const gray = r * 0.213 + g * 0.715 + b * 0.072;
  const channel = (value: number) => Math.round((gray + (value - gray) * saturation) * 255);
  return `rgba(${channel(r)}, ${channel(g)}, ${channel(b)}, ${a})`;
}

export function thumbnailColor(color: string, disconnected: boolean) {
  return disconnected ? saturateColor(color, DISCONNECTED_APPEARANCE.saturation) : color;
}
