const { existsSync } = require("node:fs");
const { join } = require("node:path");

const GOOGLE_SERVICES_FILE = "./google-services.json";

function withOptionalGoogleServices(config) {
  return existsSync(join(__dirname, GOOGLE_SERVICES_FILE))
    ? { ...config, android: { ...config.android, googleServicesFile: GOOGLE_SERVICES_FILE } }
    : config;
}

function withoutOpenBotUpdatesOnBuiltInServer(config) {
  return process.env.EXPO_PUBLIC_OPENBOT_API_URL
    ? { ...config, updates: { ...config.updates, enabled: false } }
    : config;
}

module.exports = ({ config }) => withoutOpenBotUpdatesOnBuiltInServer(withOptionalGoogleServices(config));
