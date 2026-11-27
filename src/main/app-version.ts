import { app } from "electron";
import { version as sourceVersion } from "../../package.json";
import { buildCommit } from "./build-commit";

export function reportedAppVersion(environment: NodeJS.ProcessEnv = process.env): string {
  if (app.isPackaged) return app.getVersion();
  const commit = buildCommit(environment);
  return commit ? `${sourceVersion}+${commit}` : sourceVersion;
}
