const { existsSync, readFileSync } = require("node:fs");
const { join } = require("node:path");

const GOOGLE_SERVICES_FILE = "./google-services.json";

function withAndroidApplicationId(config) {
  const applicationId = process.env.ROBOTS_ANDROID_APPLICATION_ID?.trim();
  if (!applicationId) return config;
  return { ...config, android: { ...config.android, package: applicationId } };
}

function googleServicesPackages() {
  const path = join(__dirname, GOOGLE_SERVICES_FILE);
  if (!existsSync(path)) return [];
  const services = JSON.parse(readFileSync(path, "utf8"));
  return (services.client ?? []).map((client) => client.client_info?.android_client_info?.package_name);
}

function withAndroidRemotePushWhenFirebaseKnowsThePackage(config) {
  const androidRemotePush = googleServicesPackages().includes(config.android?.package);
  const android = androidRemotePush ? { ...config.android, googleServicesFile: GOOGLE_SERVICES_FILE } : config.android;
  return { ...config, android, extra: { ...config.extra, androidRemotePush } };
}

module.exports = ({ config }) => withAndroidRemotePushWhenFirebaseKnowsThePackage(withAndroidApplicationId(config));
