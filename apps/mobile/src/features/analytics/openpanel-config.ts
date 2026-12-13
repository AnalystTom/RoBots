import { readOpenPanelConfig } from "@openbot/contracts/openpanel";
import { Platform } from "react-native";

export function mobileOpenPanelConfig() {
  const platform = Platform.OS;
  if (__DEV__ || process.env.EXPO_PUBLIC_APP_ENV !== "production" || (platform !== "ios" && platform !== "android"))
    return null;
  const config = readOpenPanelConfig(
    process.env.EXPO_PUBLIC_OPENPANEL_API_URL,
    process.env.EXPO_PUBLIC_OPENPANEL_CLIENT_ID,
  );
  const clientSecret = process.env.EXPO_PUBLIC_OPENPANEL_CLIENT_SECRET?.trim();
  return config && clientSecret ? { options: { ...config, clientSecret }, platform } : null;
}
