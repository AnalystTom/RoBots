import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseDevRemoteInvocation } from "../dev-remote";
import {
  DEFAULT_ROBOTS_SERVER_CONFIG,
  parseRobotsServerConfig,
  readEmailList,
  robotsAccountAllowedEmails,
  robotsAccountAllowedHosts,
  robotsServerUrls,
} from "./config";
import { rebindTeamOwner } from "./host-profile";
import { tailnetServeConflicts, tailnetServes } from "./tailnet-serve";
import { renderRobotsServerUnit, renderRobotsServerWatchdogUnits } from "./units";
import { judgeWatchdogChecks, runWatchdog } from "./watchdog";

const TAILNET_HOST = "bigmachine1.tail3c0431.ts.net";
const config = parseRobotsServerConfig({
  ...DEFAULT_ROBOTS_SERVER_CONFIG,
  ownerEmail: "Owner@Example.com",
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

  it("publishes the account service, signal and host on their public hostnames when they are set", () => {
    const published = parseRobotsServerConfig({
      ...config,
      publicHosts: { account: "account.example.com", signal: "signal.example.com", host: "host.example.com" },
    });
    expect(robotsServerUrls(published)).toEqual({
      account: "https://account.example.com",
      signal: "wss://signal.example.com/v1/signal",
      host: "https://host.example.com",
      localAccount: "http://127.0.0.1:3195",
    });
    expect(robotsAccountAllowedHosts(published)).toBe(`${TAILNET_HOST},account.example.com`);
    expect(robotsAccountAllowedHosts(config)).toBe(TAILNET_HOST);
    expect(() =>
      parseRobotsServerConfig({ ...config, publicHosts: { ...published.publicHosts, host: "x.tail1.ts.net" } }),
    ).toThrow(/invalid/u);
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
      ownerEmail: null,
      passwordFile: null,
      syncToServer: true,
    });
    expect(parseDevRemoteInvocation([TAILNET_HOST, "--no-sync"]).syncToServer).toBe(false);
    expect(parseDevRemoteInvocation([TAILNET_HOST, "--email=Me@Example.com"]).ownerEmail).toBe("me@example.com");
    expect(() => parseDevRemoteInvocation(["russki@bigmachine1"])).toThrow(/Usage/u);
  });

  it("lets only the owner and the listed emails use RoBots sign-in", () => {
    expect(config.ownerEmail).toBe("owner@example.com");
    expect(config.allowedEmails).toEqual([]);
    expect(config.robotsAccountUrl).toBe("https://app.tryrobots.app");
    expect(
      robotsAccountAllowedEmails({ ...config, allowedEmails: readEmailList(" a@example.com,owner@example.com ") }),
    ).toBe("owner@example.com,a@example.com");
    expect(() => readEmailList("not-an-email")).toThrow(/email/u);
    expect(() => parseRobotsServerConfig({ ...config, ownerEmail: "nobody" })).toThrow(/invalid/u);
  });

  it("hands the active server of an adopted profile to the configured owner", () => {
    const owner = (accountId: string) => ({ id: accountId, role: "owner", accountId, email: "old@example.com" });
    const { file, server } = rebindTeamOwner(
      {
        version: 2,
        activeAccountId: "account-2",
        hosts: [
          { serverId: "one", serverName: "Old team", members: [owner("account-1")] },
          { serverId: "two", serverName: "Active", members: [owner("account-2"), { id: "m", role: "member" }] },
        ],
      },
      "owner@example.com",
    );
    expect(server).toEqual({ serverId: "two", serverName: "Active" });
    expect(JSON.parse(JSON.stringify(file))).toMatchObject({
      activeAccountId: null,
      hosts: [
        { members: [{ accountId: "account-1", email: "old@example.com" }] },
        { members: [{ email: "owner@example.com", username: "owner@example.com" }, { id: "m" }] },
      ],
    });
    expect(JSON.parse(JSON.stringify(file)).hosts[1].members[0].accountId).toBeUndefined();
  });

  it("gives the server units ten times the CPU and IO weight of a build", () => {
    const unit = renderRobotsServerUnit({
      service: "host",
      bun: "/usr/bin/bun",
      cli: "/repo/cli.ts",
      repoRoot: "/repo",
      dataDir: "/data",
      path: "/usr/bin",
    });
    expect(unit).toContain("CPUWeight=1000");
    expect(unit).toContain("IOWeight=1000");
  });

  it("runs the repo watchdog every 2 minutes", () => {
    const units = renderRobotsServerWatchdogUnits({
      bun: "/usr/bin/bun",
      cli: "/repo/cli.ts",
      dataDir: "/data",
      path: "/usr/bin",
    });
    expect(units.service).toContain("ExecStart=/usr/bin/bun /repo/cli.ts watchdog --data-dir=/data");
    expect(units.timer).toContain("OnUnitActiveSec=2min");
  });

  it("restarts a unit only on its third failed check in a row", () => {
    const first = judgeWatchdogChecks({ account: 0, host: 0 }, { account: false, host: true });
    const second = judgeWatchdogChecks(first.failedChecks, { account: false, host: true });
    const recovered = judgeWatchdogChecks(second.failedChecks, { account: true, host: true });
    const third = judgeWatchdogChecks(second.failedChecks, { account: false, host: true });
    expect([first.restart, second.restart, recovered.restart]).toEqual([[], [], []]);
    expect(recovered.failedChecks).toEqual({ account: 0, host: 0 });
    expect(third).toEqual({ failedChecks: { account: 0, host: 0 }, restart: ["account"] });
  });

  it("keeps an answering account service and restarts a silent host after three runs", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "robots-watchdog-"));
    const account = createServer((_, response) => response.end("ok"));
    await new Promise<void>((ready) => account.listen(0, "127.0.0.1", ready));
    const silentHost = createServer();
    await new Promise<void>((ready) => silentHost.listen(0, "127.0.0.1", ready));
    const port = (server: typeof account) => {
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("The test server has no port.");
      return address.port;
    };
    const watched = parseRobotsServerConfig({
      ...config,
      dataDir,
      localPorts: { ...config.localPorts, account: port(account), teamApi: port(silentHost) },
    });
    silentHost.close();
    const restarted: string[][] = [];
    try {
      for (let run = 0; run < 3; run += 1) await runWatchdog(watched, (units) => restarted.push(units));
    } finally {
      account.closeAllConnections();
      account.close();
      rmSync(dataDir, { recursive: true, force: true });
    }
    expect(restarted).toEqual([["robots-server-host.service"]]);
  });
});
