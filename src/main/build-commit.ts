export const BUILD_COMMIT_VARIABLE = "OPENBOT_BUILD_COMMIT";

export function buildCommit(environment: NodeJS.ProcessEnv): string | null {
  const commit = environment[BUILD_COMMIT_VARIABLE]?.trim().toLowerCase() ?? "";
  return /^[0-9a-f]{7,40}$/u.test(commit) ? commit : null;
}
