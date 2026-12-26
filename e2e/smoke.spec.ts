import { expect, test } from "@playwright/test";

test("E2E smoke: sign up, watch score change, predict, chat", async ({
  page,
}) => {
  const uniqueEmail = `e2e-fan-${Date.now()}@example.com`;

  // 1. Sign up
  await page.goto("/signup", { waitUntil: "networkidle" });
  await page.getByLabel("Name").fill("E2E Fan");
  await page.getByLabel("Email").fill(uniqueEmail);
  await page.getByLabel("Password (min 8 chars)").fill("Password123!");
  await page.getByRole("button", { name: "Sign Up" }).click();

  await expect(page).toHaveURL(/\/matches\/demo/);
  await expect(page.getByText("LIVE", { exact: true })).toBeVisible({
    timeout: 15_000,
  });

  // 2. Watch the score/overs change live
  const scoreboard = page.getByLabel("Live Scoreboard");
  await expect(scoreboard).toBeVisible();
  const initialSnapshot = await scoreboard.innerText();

  await expect
    .poll(async () => await scoreboard.innerText(), {
      timeout: 20_000,
      intervals: [500],
    })
    .not.toBe(initialSnapshot);

  // 3. Submit an over prediction
  const predictSection = page.getByLabel("Over Prediction");
  await expect(predictSection).toBeVisible();
  await predictSection.getByRole("radio", { name: "6-10" }).click();
  await predictSection.getByRole("button", { name: /Predict 6-10 Runs/i }).click();
  await expect(predictSection.getByText(/Locked in "6-10"/i)).toBeVisible({
    timeout: 10_000,
  });

  // 4. Send a chat message and see it in Fan Chat
  const chatSection = page.getByLabel("Fan Chat");
  const chatMsg = `Go Strikers E2E ${Date.now()}`;
  await chatSection.getByLabel("Fan chat message").fill(chatMsg);
  await chatSection.getByRole("button", { name: "Send chat message" }).click();
  await expect(chatSection.getByText(chatMsg)).toBeVisible({
    timeout: 10_000,
  });
});
