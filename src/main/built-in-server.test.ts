import { describe, expect, it } from "vitest";
import { applyBuiltInServer, builtInServerUserData, readBuiltInServer } from "./built-in-server";

const server = {
  accountUrl: "https://bigmachine1.tail3c0431.ts.net:10010",
  signalUrl: "wss://bigmachine1.tail3c0431.ts.net:10011/v1/signal",
};

describe("built-in server", () => {
  it("reads both URLs or none", () => {
    expect(readBuiltInServer({})).toBeNull();
    expect(
      readBuiltInServer({
        ROBOTS_BUILT_IN_ACCOUNT_URL: `${server.accountUrl}/`,
        ROBOTS_BUILT_IN_SIGNAL_URL: server.signalUrl,
      }),
    ).toEqual(server);
    expect(() => readBuiltInServer({ ROBOTS_BUILT_IN_ACCOUNT_URL: server.accountUrl })).toThrow(/both/u);
  });

  it("refuses an account service without TLS and a signal without wss", () => {
    expect(() =>
      readBuiltInServer({
        ROBOTS_BUILT_IN_ACCOUNT_URL: "http://100.101.248.110:10010",
        ROBOTS_BUILT_IN_SIGNAL_URL: server.signalUrl,
      }),
    ).toThrow(/https/u);
    expect(() =>
      readBuiltInServer({
        ROBOTS_BUILT_IN_ACCOUNT_URL: server.accountUrl,
        ROBOTS_BUILT_IN_SIGNAL_URL: "ws://bigmachine1.tail3c0431.ts.net:10011/v1/signal",
      }),
    ).toThrow(/wss/u);
  });

  it("uses the built-in server unless the person starts the app with their own", () => {
    const empty: NodeJS.ProcessEnv = {};
    applyBuiltInServer(empty, server);
    expect(empty).toEqual({ OPENBOT_AUTH_API_URL: server.accountUrl, OPENBOT_REMOTE_SIGNAL_URL: server.signalUrl });

    const chosen: NodeJS.ProcessEnv = { OPENBOT_AUTH_API_URL: "https://api.example.com" };
    applyBuiltInServer(chosen, server);
    expect(chosen).toEqual({ OPENBOT_AUTH_API_URL: "https://api.example.com" });
  });
});

describe("built-in server profile", () => {
  it("keeps its own folder apart from other RoBots and OpenBot apps", () => {
    expect(builtInServerUserData("/Users/tom/Library/Application Support")).toBe(
      "/Users/tom/Library/Application Support/RoBots Team",
    );
  });
});
