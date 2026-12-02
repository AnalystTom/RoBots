import { ROBOTS_COLORS, ROBOTS_MARK, ROBOTS_MARK_SIZE } from "@openbot/brand/robots-mark";
import type { ComponentProps } from "react";
import { Pressable, View } from "react-native";
import Animated from "react-native-reanimated";
import Svg, { Circle, Rect } from "react-native-svg";
import { useCSSVariable } from "uniwind";

import { type AppLogoAnimation, useAppLogoMotion } from "@/features/auth/components/use-app-logo-motion";
import { useText } from "@/shared/lib/text";

export interface AppLogoProps {
  animation?: AppLogoAnimation;
  interactive?: boolean;
  size?: number;
}

const DEFAULT_SIZE = 240;
const PANEL_RADIUS_SHARE = 50 / DEFAULT_SIZE;
const MARK_SCALE = 0.78;

export function AppLogo({ animation = "none", interactive = false, size = DEFAULT_SIZE }: AppLogoProps) {
  const { t } = useText();
  const panelColor = String(useCSSVariable("--openbot-logo-production") ?? ROBOTS_COLORS.panel);
  const { handlePressIn, leftEyeAnimatedStyle, rightEyeAnimatedStyle } = useAppLogoMotion({ animation, size });
  const unit = (size * MARK_SCALE) / ROBOTS_MARK_SIZE;
  const inset = (size - size * MARK_SCALE) / 2;
  const at = (value: number) => inset + value * unit;
  const { antennaStem, antennaBall, head, face, leftEye, rightEye } = ROBOTS_MARK;
  const eye = (
    center: { cx: number; cy: number; r: number },
    animatedStyle: ComponentProps<typeof Animated.View>["style"],
  ) => (
    <Animated.View
      pointerEvents="none"
      style={[
        { height: size, left: 0, position: "absolute", top: 0, width: size },
        { transformOrigin: [at(center.cx), at(center.cy), 0] },
        animatedStyle,
      ]}
    >
      <Svg width={size} height={size}>
        <Circle cx={at(center.cx)} cy={at(center.cy)} r={center.r * unit} fill={ROBOTS_COLORS.eye} />
      </Svg>
    </Animated.View>
  );

  const logo = (
    <View
      style={{ height: size, width: size }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Svg width={size} height={size}>
        <Rect width={size} height={size} rx={size * PANEL_RADIUS_SHARE} fill={panelColor} />
        <Rect
          x={at(antennaStem.x)}
          y={at(antennaStem.y)}
          width={antennaStem.width * unit}
          height={antennaStem.height * unit}
          rx={antennaStem.rx * unit}
          fill={ROBOTS_COLORS.antennaStem}
        />
        <Circle
          cx={at(antennaBall.cx)}
          cy={at(antennaBall.cy)}
          r={antennaBall.r * unit}
          fill={ROBOTS_COLORS.antennaBall}
        />
        <Rect
          x={at(head.x)}
          y={at(head.y)}
          width={head.width * unit}
          height={head.height * unit}
          rx={head.rx * unit}
          fill={ROBOTS_COLORS.head}
          stroke={ROBOTS_COLORS.headStroke}
          strokeWidth={head.strokeWidth * unit}
        />
        <Rect
          x={at(face.x)}
          y={at(face.y)}
          width={face.width * unit}
          height={face.height * unit}
          rx={face.rx * unit}
          fill={ROBOTS_COLORS.face}
        />
      </Svg>

      {eye(leftEye, leftEyeAnimatedStyle)}

      {eye(rightEye, rightEyeAnimatedStyle)}
    </View>
  );

  if (!interactive) return logo;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("mobile.auth.logo.animate")}
      accessibilityHint={t("mobile.auth.logo.animateHint")}
      onPressIn={handlePressIn}
      pressRetentionOffset={12}
    >
      {logo}
    </Pressable>
  );
}
