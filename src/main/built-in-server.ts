import { join } from "node:path";

export const BUILT_IN_SERVER_APP = {
  productName: "RoBots Team",
  appId: "app.openbot.desktop.team",
  androidApplicationId: "app.tryrobots.team",
} as const;

export interface BuiltInServer {
  accountUrl: string;
  signalUrl: string;
}

export function readBuiltInServer(environment: NodeJS.ProcessEnv): BuiltInServer | null {
  const accountUrl = environment.ROBOTS_BUILT_IN_ACCOUNT_URL?.trim() || null;
  const signalUrl = environment.ROBOTS_BUILT_IN_SIGNAL_URL?.trim() || null;
  if (!accountUrl && !signalUrl) return null;
  if (!accountUrl || !signalUrl) {
    throw new Error("Set both ROBOTS_BUILT_IN_ACCOUNT_URL and ROBOTS_BUILT_IN_SIGNAL_URL, or neither.");
  }
  const account = new URL(accountUrl);
  if (account.protocol !== "https:" || account.pathname !== "/" || account.search || account.hash) {
    throw new Error(
      "ROBOTS_BUILT_IN_ACCOUNT_URL must be an https origin, such as https://server.example.ts.net:10010.",
    );
  }
  const signal = new URL(signalUrl);
  if (signal.protocol !== "wss:" || signal.username || signal.password) {
    throw new Error("ROBOTS_BUILT_IN_SIGNAL_URL must be a wss: URL without credentials.");
  }
  return { accountUrl: account.origin, signalUrl: signal.href };
}

export function applyBuiltInServer(environment: NodeJS.ProcessEnv, server: BuiltInServer | null): void {
  if (!server || environment.OPENBOT_AUTH_API_URL || environment.OPENBOT_REMOTE_SIGNAL_URL) return;
  environment.OPENBOT_AUTH_API_URL = server.accountUrl;
  environment.OPENBOT_REMOTE_SIGNAL_URL = server.signalUrl;
}

export function builtInServerUserData(appDataDirectory: string): string {
  return join(appDataDirectory, BUILT_IN_SERVER_APP.productName);
}
