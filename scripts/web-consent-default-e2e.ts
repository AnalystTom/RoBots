import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Page } from "playwright-core";
import { ready, startLocalAuthApi } from "./e2e-local-auth-api";

const root = fileURLToPath(new URL("../", import.meta.url));
const output = resolve(process.env.OPENBOT_E2E_OUTPUT ?? join(root, ".openbot-build/web-consent-default-e2e"));
const PREFERENCE_KEY = "openbot:web:error-reports-enabled";
const CONSENT_NAME = "Help make RoBots better";
const ANALYTICS_HOST = "analytics.openbot.run";
const CONSENT_TIMEOUT_MS = 20_000;
const STEP_TIMEOUT_MS = 45_000;

type Report = {
  locale: string;
  timeZone: string;
  consentVisible: boolean;
  consentChecked: boolean | null;
  preferenceAfterSignIn: string | null;
  requestCount: number;
  analyticsRequests: string[];
  failures: string[];
};

async function signInWithoutConsent(page: Page): Promise<void> {
  await page.getByRole("textbox", { name: "Email", exact: true }).fill(`openbot-e2e-${randomUUID()}@example.test`);
  await page.getByRole("button", { name: "Send sign-in code", exact: true }).click();
  const developmentCode = await page.getByText(/^Development code:/u).textContent();
  const code = developmentCode?.match(/Development code: ([\w-]+)/u)?.[1]?.replaceAll("-", "");
  if (!code) throw new Error("The local account service did not show a development code.");
  const oneTimeCode = page.getByRole("textbox", { name: "One-time code" });
  await oneTimeCode.fill(code);
  await oneTimeCode.waitFor({ state: "hidden" });
}

function judge(report: Omit<Report, "failures">): string[] {
  const failures: string[] = [];
  if (!report.consentVisible) failures.push("The consent checkbox is not visible on the web sign-in form.");
  if (report.consentChecked === true) failures.push("The consent checkbox starts checked.");
  if (report.preferenceAfterSignIn === "true") failures.push("The web reports preference is on after sign-in.");
  if (report.analyticsRequests.length > 0)
    failures.push(`The page sent ${report.analyticsRequests.length} request(s) to ${ANALYTICS_HOST}.`);
  return failures;
}

async function run(): Promise<Report> {
  const profile = await mkdtemp(join(tmpdir(), "openbot-web-consent-"));
  const home = join(profile, "home");
  await mkdir(home);
  await mkdir(output, { recursive: true });
  try {
    const api = await startLocalAuthApi(root, profile, { ...process.env, HOME: home, CI: "1" }, "inherit");
    try {
      await ready(`${api.origin}/app`, api.exit);
      const browser = await chromium.launch({ headless: true });
      try {
        const context = await browser.newContext({ locale: "en-US", timezoneId: "America/New_York" });
        const page = await context.newPage();
        page.setDefaultTimeout(STEP_TIMEOUT_MS);
        const requestUrls: string[] = [];
        await page.route("**/*", async (route) => {
          requestUrls.push(route.request().url());
          await route.continue();
        });
        await page.goto(`${api.origin}/app`);
        const consent = page.getByRole("checkbox", { name: CONSENT_NAME });
        const consentVisible = await consent.waitFor({ state: "visible", timeout: CONSENT_TIMEOUT_MS }).then(
          () => true,
          () => false,
        );
        const consentChecked = consentVisible ? await consent.isChecked() : null;
        await page.screenshot({ path: join(output, "web-sign-in-consent.png") });
        await signInWithoutConsent(page);
        const preferenceAfterSignIn = await page.evaluate((key) => localStorage.getItem(key), PREFERENCE_KEY);
        const analyticsRequests = requestUrls.filter((url) => new URL(url).hostname === ANALYTICS_HOST);
        const measured = {
          locale: "en-US",
          timeZone: "America/New_York",
          consentVisible,
          consentChecked,
          preferenceAfterSignIn,
          requestCount: requestUrls.length,
          analyticsRequests,
        };
        return { ...measured, failures: judge(measured) };
      } finally {
        await browser.close();
      }
    } finally {
      api.stop();
      await api.exit;
    }
  } finally {
    await rm(profile, { recursive: true, force: true });
  }
}

const report = await run();
await writeFile(join(output, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
if (report.failures.length > 0) throw new Error(report.failures.join(" "));
