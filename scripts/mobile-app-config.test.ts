import { createRequire } from "node:module";
import { resolve } from "node:path";
import type { ExpoConfig } from "expo/config";
import { afterEach, describe, expect, it } from "vitest";

const mobileRoot = resolve(import.meta.dirname, "../apps/mobile");
const require = createRequire(import.meta.url);
const appConfig: (context: { config: ExpoConfig }) => {
  android: { package: string; googleServicesFile?: string };
  extra: { androidRemotePush: boolean };
} = require(resolve(mobileRoot, "app.config.js"));
const { expo }: { expo: ExpoConfig } = require(resolve(mobileRoot, "app.json"));

describe("mobile app config", () => {
  afterEach(() => {
    delete process.env.ROBOTS_ANDROID_APPLICATION_ID;
  });

  it("keeps the app.json application id and Firebase by default", () => {
    const config = appConfig({ config: expo });
    expect(config.android.package).toBe("run.openbot.mobile");
    expect(config.android.googleServicesFile).toBe("./google-services.json");
    expect(config.extra.androidRemotePush).toBe(true);
  });

  it("builds another application id without the Firebase file it does not match", () => {
    process.env.ROBOTS_ANDROID_APPLICATION_ID = "app.tryrobots.team";
    const config = appConfig({ config: expo });
    expect(config.android.package).toBe("app.tryrobots.team");
    expect(config.android.googleServicesFile).toBeUndefined();
    expect(config.extra.androidRemotePush).toBe(false);
  });

  it("refuses a value that is not an Android application id", () => {
    process.env.ROBOTS_ANDROID_APPLICATION_ID = "RoBots";
    expect(() => appConfig({ config: expo })).toThrow("is not an Android application id");
  });
});
