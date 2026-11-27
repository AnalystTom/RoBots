import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

const TEAM_FILE = "openbot-team-server-v2.json";

const MACHINE_BOUND_ENTRIES = [
  "SingletonLock",
  "SingletonCookie",
  "SingletonSocket",
  "DevToolsActivePort",
  "openbot-central-auth-v1.bin",
  "openbot-remote-sessions-v1.bin",
  "openbot-remote-servers-v1.json",
  "openbot-run-marker-v1.json",
  "openbot-start-attempts-v1.json",
] as const;

const memberSchema = z.looseObject({ role: z.string(), accountId: z.string().nullish(), email: z.string().nullish() });
const teamFileSchema = z.looseObject({
  activeAccountId: z.string().nullish(),
  hosts: z.array(z.looseObject({ serverId: z.string(), serverName: z.string(), members: z.array(memberSchema) })),
});

export function rebindTeamOwner(teamFile: unknown, ownerEmail: string) {
  const file = teamFileSchema.parse(teamFile);
  const owned = file.hosts.filter((host) => host.members.some((member) => member.role === "owner"));
  const active =
    owned.find((host) =>
      host.members.some((member) => member.role === "owner" && member.accountId === file.activeAccountId),
    ) ?? (owned.length === 1 ? owned[0] : undefined);
  if (!active) throw new Error("The profile has no active server to take over.");
  const owner = active.members.find((member) => member.role === "owner");
  if (!owner) throw new Error("The profile's server has no owner.");
  owner.accountId = undefined;
  owner.email = ownerEmail;
  owner.username = ownerEmail;
  file.activeAccountId = null;
  return { file, server: { serverId: active.serverId, serverName: active.serverName } };
}

export function adoptHostProfile(input: { source: string; destination: string; ownerEmail: string }) {
  const teamPath = join(input.source, TEAM_FILE);
  if (!existsSync(teamPath)) throw new Error(`${input.source} is not a RoBots profile: it has no ${TEAM_FILE}.`);
  if (existsSync(join(input.source, "SingletonLock"))) {
    const lock = spawnSync("readlink", [join(input.source, "SingletonLock")], { encoding: "utf8" }).stdout.trim();
    const pid = Number(lock.split("-").at(-1));
    if (Number.isInteger(pid) && pid > 0 && spawnSync("kill", ["-0", String(pid)]).status === 0) {
      throw new Error(`A RoBots app (pid ${pid}) still uses ${input.source}. Stop it first.`);
    }
  }
  const previous = existsSync(input.destination) ? `${input.destination}.before-${Date.now()}` : null;
  if (previous) renameSync(input.destination, previous);
  const copy = spawnSync("cp", ["-a", "--", input.source, input.destination], { encoding: "utf8" });
  if (copy.status !== 0) throw new Error(`Copying the profile failed: ${copy.stderr.trim()}`);
  for (const entry of MACHINE_BOUND_ENTRIES) rmSync(join(input.destination, entry), { force: true });
  const { file, server } = rebindTeamOwner(
    JSON.parse(readFileSync(join(input.destination, TEAM_FILE), "utf8")),
    input.ownerEmail,
  );
  writeFileSync(join(input.destination, TEAM_FILE), `${JSON.stringify(file, null, 2)}\n`, { mode: 0o600 });
  return { previous, server };
}
