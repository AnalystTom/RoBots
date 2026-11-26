import { describe, expect, it } from "vitest";
import { parseDevRemoteInvocation } from "../dev-remote";
import { DEFAULT_ROBOTS_SERVER_CONFIG, parseRobotsServerConfig, robotsServerUrls } from "./config";
import { tailnetServeConflicts, tailnetServes } from "./tailnet-serve";
import { renderRobotsServerUnit } from "./units";

const TAILNET_HOST = "bigmachine1.tail3c0431.ts.net";
const config = parseRobotsServerConfig({
  ...DEFAULT_ROBOTS_SERVER_CONFIG,
  repoRoot: "/home/user/DEV/openbot",
  dataDir: "/home/user/.local/share/robots-server",
  tailnetHost: TAILNET_HOST,
});

describe("robots server", () => {
  it("publishes the account service, signal and host on their tailnet ports", () => {
    expect(robotsServerUrls(config)).toEqual({
      account: `https://${TAILNET_HOST}:10010`,
      signal: `wss://${TAILNET_HOST}:10011/v1/signal`,
      host: `https://${TAILNET_HOST}:10012`,
      localAccount: "http://127.0.0.1:3195",
    });
  });

  it("refuses a config with a host outside the tailnet", () => {
    expect(() => parseRobotsServerConfig({ ...config, tailnetHost: "example.com" })).toThrow(/invalid/u);
  });

  it("keeps existing serves and reports only a port that serves something else", () => {
    const current = tailnetServes(
      {
        TCP: { "10000": { HTTPS: true }, "10010": { HTTPS: true } },
        Web: {
          [`${TAILNET_HOST}:10000`]: { Handlers: { "/": { Proxy: "http://127.0.0.1:3000" } } },
          [`${TAILNET_HOST}:10010`]: { Handlers: { "/": { Proxy: "http://127.0.0.1:3195" } } },
        },
      },
      TAILNET_HOST,
    );
    expect(tailnetServeConflicts(current, [{ port: 10010, target: "http://127.0.0.1:3195" }])).toEqual([]);
    expect(tailnetServeConflicts(current, [{ port: 10000, target: "http://127.0.0.1:3195" }])).toEqual([
      { port: 10000, target: "http://127.0.0.1:3000" },
    ]);
  });

  it("starts the host after the account service and signal and restarts each unit", () => {
    const unit = renderRobotsServerUnit({
      service: "host",
      bun: "/usr/bin/bun",
      cli: "/repo/scripts/robots-server/cli.ts",
      repoRoot: "/repo",
      dataDir: "/data",
      path: "/usr/bin:/bin",
    });
    expect(unit).toContain("After=robots-server-account.service robots-server-signal.service");
    expect(unit).toContain("ExecStart=/usr/bin/bun /repo/scripts/robots-server/cli.ts run host --data-dir=/data");
    expect(unit).toContain("Restart=always");
  });

  it("refuses a unit value that systemd would expand", () => {
    expect(() =>
      renderRobotsServerUnit({
        service: "account",
        bun: "/usr/bin/bun",
        cli: "/repo/cli.ts",
        repoRoot: "/my repo",
        dataDir: "/data",
        path: "/usr/bin",
      }),
    ).toThrow(/systemd/u);
  });

  it("reads the dev:remote server as a tailnet name or URL", () => {
    expect(parseDevRemoteInvocation([`--server=https://${TAILNET_HOST}:10012/`])).toEqual({
      serverHost: TAILNET_HOST,
      accountUrl: `https://${TAILNET_HOST}:10010`,
      hostUrl: `https://${TAILNET_HOST}:10012`,
      signalUrl: `wss://${TAILNET_HOST}:10011/v1/signal`,
      ownerEmail: DEFAULT_ROBOTS_SERVER_CONFIG.ownerEmail,
    });
    expect(() => parseDevRemoteInvocation(["russki@bigmachine1"])).toThrow(/Usage/u);
  });
});
