import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { developmentRemoteConnectionPath } from "../src/main/development-runtime-directory";
import { readDevStackRecords } from "./dev-automation/stack-registry";

const projectRoot = resolve(import.meta.dirname, "..");

export interface DevShareInfo {
  authApiPort: number;
  connection: string;
}

function readShareInfo(): DevShareInfo {
  const stacks = readDevStackRecords().filter(
    (record) => record.projectRoot === projectRoot && record.services.includes("api"),
  );
  for (const stack of stacks.sort((left, right) => right.startedAt - left.startedAt)) {
    const authApiPort = stack.ports.find((port) => port.name === "api")?.port;
    if (authApiPort === undefined) continue;
    const path = developmentRemoteConnectionPath({ ...process.env, OPENBOT_DEV_STACK_ID: String(stack.supervisorPid) });
    try {
      return { authApiPort, connection: readFileSync(path, "utf8").trim() };
    } catch {}
  }
  throw new Error(`No shared dev stack runs in ${projectRoot}. Start one there with \`bun run dev:share\`.`);
}

process.stdout.write(`${JSON.stringify(readShareInfo())}\n`);
