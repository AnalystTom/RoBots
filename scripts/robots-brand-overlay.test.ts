import { describe, expect, it } from "vitest";
import { isEnglishText, rebrandProse } from "./robots-brand-overlay";

describe("rebrandProse", () => {
  it.each([
    ["Open OpenBot settings.", "Open RoBots settings."],
    ["OpenBot's agents", "RoBots's agents"],
    ["An OpenBot agent and an OpenBot server", "A RoBots agent and a RoBots server"],
    ["Die OpenBot-App", "Die RoBots-App"],
    ["die OpenBot- und Browser-Werkzeuge", "die RoBots- und Browser-Werkzeuge"],
    ["OpenBot Host Manager", "RoBots Host Manager"],
    ["mention @OpenBot in Slack", "mention @OpenBot in Slack"],
    ["OpenBot Dev profile", "OpenBot Dev profile"],
    ["OpenBot.app", "OpenBot.app"],
    ["OpenBotError and openbot://join", "OpenBotError and openbot://join"],
    ["Connected.\\n\\nOpenBot lets people write.", "Connected.\\n\\nRoBots lets people write."],
    ["Credits come from OpenBot\\nAgents use them", "Credits come from RoBots\\nAgents use them"],
  ])("rewrites prose %j", (input, output) => {
    expect(rebrandProse(input)).toBe(output);
  });

  it.each([
    [`throw new Error("OpenBot could not read the file.");`, `throw new Error("RoBots could not read the file.");`],
    [`join(homedir(), "OpenBot", "Servers")`, `join(homedir(), "OpenBot", "Servers")`],
    [`headers.get("OpenBot-Signature")`, `headers.get("OpenBot-Signature")`],
    ["  // OpenBot keeps the file.", "  // OpenBot keeps the file."],
    ["   * OpenBot keeps the file.", "   * OpenBot keeps the file."],
    [`const label = "Add to OpenBot"; // OpenBot`, `const label = "Add to RoBots"; // OpenBot`],
    ["`C:\\\\Users\\\\user\\\\OpenBot\\\\Agents`", "`C:\\\\Users\\\\user\\\\OpenBot\\\\Agents`"],
    ["/(?:^|\\/)OpenBot\\/Shared\\//u", "/(?:^|\\/)OpenBot\\/Shared\\//u"],
    ["/webhooks for OpenBot\\. @Bob/u", "/webhooks for RoBots\\. @Bob/u"],
    ["'refuses OpenBot\\'s own bot'", "'refuses RoBots\\'s own bot'"],
  ])("keeps code identifiers and comments in %j", (input, output) => {
    expect(rebrandProse(input, "code")).toBe(output);
  });

  it("leaves articles alone outside English", () => {
    expect(rebrandProse("um sie an OpenBot zu senden", "prose", false)).toBe("um sie an RoBots zu senden");
  });

  it("is idempotent", () => {
    const once = rebrandProse("An OpenBot agent asks OpenBot-Bot.");
    expect(rebrandProse(once)).toBe(once);
  });
});

describe("isEnglishText", () => {
  it.each([
    ["packages/i18n/src/messages/en/app.ts", true],
    ["packages/i18n/src/messages/de/app.ts", false],
    ["src/renderer/src/features/updates/whats-new/fr.json", false],
    ["src/renderer/src/features/updates/whats-new-releases.json", true],
    ["src/main/index.ts", true],
  ])("%s is English: %s", (path, english) => {
    expect(isEnglishText(path)).toBe(english);
  });
});
