import Constants from "expo-constants";
import { expoGoOnAndroid } from "@/shared/lib/expo-go";
import type { PushNotificationsNative } from "./push-notifications-native.types";

// app.config.js leaves out Firebase when it does not know the application id; such a build cannot get a push token.
function buildHasRemotePush(): boolean {
  return Constants.expoConfig?.extra?.androidRemotePush === true;
}

function load(): PushNotificationsNative | null {
  if (expoGoOnAndroid() || !buildHasRemotePush()) return null;
  const native: typeof import("./android-push-notifications.android") = require("./android-push-notifications.android");
  return native.androidPushNotifications;
}

export const pushNotificationsNative: PushNotificationsNative | null = load();
