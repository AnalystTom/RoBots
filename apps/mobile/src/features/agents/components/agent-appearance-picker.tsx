import { type AvatarColorChoice, type AvatarColorPresetId, avatarIdentitySeed } from "@openbot/brand/bloub-avatar";
import {
  isRobotColorChoice,
  ROBOT_COLOR_CHOICES,
  ROBOT_PRESET_IDS,
  type RobotPresetId,
  robotAvatarFill,
  robotPresetIdForSeed,
  robotPresetSeed,
} from "@openbot/brand/robot-avatar";
import type { AvatarColor, AvatarHue } from "@openbot/contracts/ipc";
import type { MobileTextKey } from "@openbot/i18n/mobile";
import { Button, Typography } from "heroui-native";
import { useThemeColor } from "heroui-native/hooks";
import RotateCcw from "lucide-react-native/icons/rotate-ccw";
import Shuffle from "lucide-react-native/icons/shuffle";
import { memo, type ReactNode, useCallback, useState } from "react";
import { Pressable, View } from "react-native";
import { AgentColorGlow } from "@/features/agents/components/agent-color-glow";
import { AvatarThumbnail, RobotAvatarPreview } from "@/features/agents/components/robot-avatar";
import { randomOtherRobotPreset } from "@/features/agents/model/avatar-candidates";
import { haptics } from "@/shared/lib/haptics";
import { useText } from "@/shared/lib/text";
import type { AgentPhotoProps } from "./agent-photo";

const PREVIEW_SIZE = 144;
const GLOW_HEIGHT = 340;

export const HUE_LABELS = {
  0: "mobile.agent.appearance.hue.red",
  30: "mobile.agent.appearance.hue.orange",
  55: "mobile.agent.appearance.hue.yellow",
  100: "mobile.agent.appearance.hue.lime",
  150: "mobile.agent.appearance.hue.green",
  185: "mobile.agent.appearance.hue.cyan",
  215: "mobile.agent.appearance.hue.blue",
  245: "mobile.agent.appearance.hue.indigo",
  280: "mobile.agent.appearance.hue.violet",
  320: "mobile.agent.appearance.hue.magenta",
} as const satisfies Record<AvatarHue, MobileTextKey>;

const PRESET_LABELS = {
  pink: "mobile.agent.appearance.hue.pink",
  sky: "mobile.agent.appearance.hue.sky",
  navy: "mobile.agent.appearance.hue.navy",
  wine: "mobile.agent.appearance.hue.wine",
  brown: "mobile.agent.appearance.hue.brown",
  sand: "mobile.agent.appearance.hue.sand",
  grey: "mobile.agent.appearance.hue.grey",
} as const satisfies Record<AvatarColorPresetId, MobileTextKey>;

export function avatarColorChoiceLabel(choice: AvatarColorChoice): MobileTextKey {
  return choice.kind === "hue" ? HUE_LABELS[choice.hue] : PRESET_LABELS[choice.preset];
}

export interface AgentColorValue {
  hue: AvatarHue | null;
  color: AvatarColor | null;
}

interface AgentAppearancePickerProps extends AgentPhotoProps {
  seed: string;
  hue: AvatarHue | null;
  color: AvatarColor | null;
  name: string;
  nameField: ReactNode;
  photoField?: ReactNode;
  showFaces?: boolean;
  colorGlow?: boolean;
  disabled: boolean;
  onSeedChange: (seed: string) => void;
  onColorChange: (value: AgentColorValue) => void;
}

const ROBOT_COLUMNS = 7;
const COLOR_COLUMNS = 9;

export function AgentAppearancePicker({
  agentId,
  serverId,
  imageUrl,
  seed,
  hue,
  color,
  name,
  nameField,
  photoField,
  showFaces = true,
  colorGlow = false,
  disabled,
  onSeedChange,
  onColorChange,
}: AgentAppearancePickerProps) {
  const { t } = useText();
  const [firstSeed] = useState(seed);
  const faceKey = agentId ?? firstSeed;
  const targetColor = robotAvatarFill(seed, hue, color);
  const preset = robotPresetIdForSeed(seed);
  const selectPreset = useCallback(
    (next: RobotPresetId) => onSeedChange(robotPresetSeed(faceKey, next)),
    [faceKey, onSeedChange],
  );
  const resetFace = useCallback(() => onSeedChange(avatarIdentitySeed(faceKey)), [faceKey, onSeedChange]);
  const shuffleFace = useCallback(() => selectPreset(randomOtherRobotPreset(preset)), [preset, selectPreset]);

  return (
    <View className="gap-5">
      <View
        className="items-center gap-2"
        accessible
        accessibilityLabel={t("mobile.agent.appearance.preview", {
          name: name.trim() || t("mobile.agent.appearance.newAgent"),
        })}
      >
        {colorGlow ? <AgentColorGlow color={targetColor} centerY={PREVIEW_SIZE / 2} height={GLOW_HEIGHT} /> : null}
        <RobotAvatarPreview
          agentId={agentId}
          serverId={serverId}
          imageUrl={imageUrl}
          seed={seed}
          hue={hue}
          color={color}
          size={PREVIEW_SIZE}
        />
      </View>
      {nameField}
      {photoField ? (
        <AppearanceSection title={t("mobile.agent.appearance.photo")}>
          <View className="flex-row flex-wrap items-center justify-center gap-2 p-2">{photoField}</View>
        </AppearanceSection>
      ) : null}
      {showFaces ? (
        <>
          <RobotPresetOptions
            faceKey={faceKey}
            preset={preset}
            hue={hue}
            color={color}
            disabled={disabled}
            onSelect={selectPreset}
            canReset={seed !== avatarIdentitySeed(faceKey)}
            onReset={resetFace}
            onShuffle={shuffleFace}
          />
          <AvatarColorOptions seed={seed} hue={hue} color={color} disabled={disabled} onColorChange={onColorChange} />
        </>
      ) : null}
    </View>
  );
}

export function AppearanceSection({
  title,
  actions,
  plain = false,
  children,
}: {
  title: string;
  actions?: ReactNode;
  plain?: boolean;
  children: ReactNode;
}) {
  return (
    <View className="gap-2">
      <View className="min-h-8 flex-row items-center justify-between gap-2 px-4">
        <Typography type="body-xs" className="text-grouped-secondary">
          {title}
        </Typography>
        {actions ? <View className="flex-row items-center">{actions}</View> : null}
      </View>
      {plain ? children : <View className="overflow-hidden rounded-grouped bg-grouped p-2">{children}</View>}
    </View>
  );
}

export function HeadingAction({
  label,
  icon,
  disabled,
  onPress,
}: {
  label: string;
  icon: "reset" | "shuffle";
  disabled: boolean;
  onPress: () => void;
}) {
  const muted = useThemeColor("muted");
  const Icon = icon === "reset" ? RotateCcw : Shuffle;
  return (
    <Button
      isIconOnly
      size="sm"
      variant="ghost"
      accessibilityLabel={label}
      isDisabled={disabled}
      onPress={() => {
        void haptics.selection();
        onPress();
      }}
    >
      <Icon color={muted} size={18} />
    </Button>
  );
}

export function ChoiceCell({
  columns,
  label,
  checked,
  disabled,
  onPress,
  children,
}: {
  columns: number;
  label: string;
  checked: boolean;
  disabled: boolean;
  onPress: () => void;
  children: ReactNode;
}) {
  return (
    <Pressable
      style={{ width: `${100 / columns}%` as const }}
      className="aspect-square p-0.5"
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      onPress={() => {
        if (checked) return;
        void haptics.selection();
        onPress();
      }}
    >
      {({ pressed }) => (
        <View
          className={`flex-1 items-center justify-center rounded-xl ${checked ? "bg-foreground/10" : ""}`}
          style={{ opacity: pressed && !checked ? 0.6 : disabled ? 0.5 : 1 }}
        >
          {children}
        </View>
      )}
    </Pressable>
  );
}

const RobotPresetOptions = memo(function RobotPresetOptions({
  faceKey,
  preset,
  hue,
  color,
  disabled,
  onSelect,
  canReset,
  onReset,
  onShuffle,
}: {
  faceKey: string;
  preset: RobotPresetId;
  hue: AvatarHue | null;
  color: AvatarColor | null;
  disabled: boolean;
  onSelect: (preset: RobotPresetId) => void;
  canReset: boolean;
  onReset: () => void;
  onShuffle: () => void;
}) {
  const { t } = useText();
  const actions = (
    <>
      {canReset ? (
        <HeadingAction
          label={t("mobile.agent.appearance.resetFace")}
          disabled={disabled}
          icon="reset"
          onPress={onReset}
        />
      ) : null}
      <HeadingAction
        label={t("mobile.agent.appearance.randomFace")}
        disabled={disabled}
        icon="shuffle"
        onPress={onShuffle}
      />
    </>
  );
  return (
    <AppearanceSection title={t("mobile.agent.appearance.shape")} actions={actions}>
      <View
        className="flex-row flex-wrap"
        accessibilityRole="radiogroup"
        accessibilityLabel={t("mobile.agent.appearance.shape")}
      >
        {ROBOT_PRESET_IDS.map((option, index) => (
          <ChoiceCell
            key={option}
            columns={ROBOT_COLUMNS}
            label={t("mobile.agent.appearance.shapeOption", { number: index + 1 })}
            checked={option === preset}
            disabled={disabled}
            onPress={() => onSelect(option)}
          >
            <AvatarThumbnail seed={robotPresetSeed(faceKey, option)} hue={hue} color={color} size={36} />
          </ChoiceCell>
        ))}
      </View>
    </AppearanceSection>
  );
});

const AvatarColorOptions = memo(function AvatarColorOptions({
  seed,
  hue,
  color,
  disabled,
  onColorChange,
}: {
  seed: string;
  hue: AvatarHue | null;
  color: AvatarColor | null;
  disabled: boolean;
  onColorChange: (value: AgentColorValue) => void;
}) {
  const automatic = hue === null && color === null;
  const { t } = useText();
  return (
    <AppearanceSection title={t("mobile.agent.appearance.colorHeading")}>
      <View
        className="flex-row flex-wrap"
        accessibilityRole="radiogroup"
        accessibilityLabel={t("mobile.agent.appearance.color")}
      >
        {ROBOT_COLOR_CHOICES.map((choice) => {
          const checked = isRobotColorChoice(choice, seed, hue, color);
          return (
            <ChoiceCell
              key={choice.swatch}
              columns={COLOR_COLUMNS}
              label={t(avatarColorChoiceLabel(choice))}
              checked={checked}
              disabled={disabled}
              onPress={() => onColorChange({ hue: choice.hue, color: choice.color })}
            >
              <View className="size-6 rounded-full" style={{ backgroundColor: choice.swatch }} />
            </ChoiceCell>
          );
        })}
        <ChoiceCell
          columns={COLOR_COLUMNS}
          label={t("mobile.agent.appearance.automatic")}
          checked={automatic}
          disabled={disabled}
          onPress={() => onColorChange({ hue: null, color: null })}
        >
          <View className="size-6 items-center justify-center rounded-full border border-grouped-border">
            <Typography type="body-xs" className="font-semibold text-foreground">
              {t("mobile.agent.appearance.automaticShort")}
            </Typography>
          </View>
        </ChoiceCell>
      </View>
    </AppearanceSection>
  );
});
