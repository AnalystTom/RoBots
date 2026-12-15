const { existsSync, readFileSync } = require("node:fs");
const { join } = require("node:path");

// Android notifications come through Firebase Cloud Messaging, which needs the Firebase file of the
// app. The file is optional, so the app builds before the Firebase project exists, and such a build
// gets no notifications on Android. The file has public identifiers only; the account service has the
// key that sends.
const GOOGLE_SERVICES_FILE = "./google-services.json";

// A RoBots test or distribution build sets its own Android application id, so it installs next to the
// official OpenBot app (run.openbot.mobile) instead of colliding with it. Unset, the app id stays as in
// app.json.
function withAndroidApplicationId(config) {
  const applicationId = process.env.ROBOTS_ANDROID_APPLICATION_ID?.trim();
  if (!applicationId) return config;
  if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/u.test(applicationId)) {
    throw new Error(`ROBOTS_ANDROID_APPLICATION_ID "${applicationId}" is not an Android application id.`);
  }
  return { ...config, android: { ...config.android, package: applicationId } };
}

function googleServicesPackages() {
  const path = join(__dirname, GOOGLE_SERVICES_FILE);
  if (!existsSync(path)) return [];
  const services = JSON.parse(readFileSync(path, "utf8"));
  return (services.client ?? []).map((client) => client.client_info?.android_client_info?.package_name);
}

// The Google services Gradle plugin stops the build when the Firebase file has no client for the
// application id, so another id builds without the file and without Android remote push.
function withAndroidRemotePushWhenFirebaseKnowsThePackage(config) {
  const androidRemotePush = googleServicesPackages().includes(config.android?.package);
  const android = androidRemotePush ? { ...config.android, googleServicesFile: GOOGLE_SERVICES_FILE } : config.android;
  return { ...config, android, extra: { ...config.extra, androidRemotePush } };
}

/** @param {{ config: import('expo/config').ExpoConfig }} context */
module.exports = ({ config }) => withAndroidRemotePushWhenFirebaseKnowsThePackage(withAndroidApplicationId(config));
