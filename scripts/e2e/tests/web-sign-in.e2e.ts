import { randomUUID } from "node:crypto";
import { expect, test } from "e2e";

test("web requests an email sign-in code", async ({ app, agent, screen }) => {
  await app.open();
  const email = screen.getByRole("textbox", { name: "Email", exact: true });
  await expect(email).toBeVisible();
  await email.fill(`openbot-e2e-${randomUUID()}@example.test`);
  await agent.act('Click the "Send sign-in code" button once. Stop when "Check your inbox" appears.');
  await expect(screen.getByRole("heading", { name: "Check your inbox" })).toBeVisible();
  await expect(screen.getByRole("textbox", { name: "One-time code" })).toBeVisible();
});
