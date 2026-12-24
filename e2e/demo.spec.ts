import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";

// The demo script, scene by scene. It resets the dashboard and the studio first, and runs without models unless MODELS=on.
const models = process.env.MODELS === "on";
test("the demo script", async ({ page }) => {
  execFileSync("node", ["scripts/reset.mjs", ...(models ? [] : ["--no-models"])]);
  await page.addInitScript(() => {
    // Speech recognition can't hear a test, so this stands in for it and says what the test sets.
    class Speech { onresult?: (e: unknown) => void; onend?: () => void; start() { setTimeout(() => this.onresult?.({ results: [[{ transcript: (window as any).say }]] }), 100); } stop() { this.onend?.(); } abort() {} }
    // No real microphone, so macOS has nothing to ask about.
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new Error("off in tests"));
    (window as any).webkitSpeechRecognition = (window as any).SpeechRecognition = Speech;
  });
  await page.goto("/");
  const card = (id: string) => page.locator(`[data-card="${id}"]`);
  const tabs = page.locator(".side .tab");
  const say = async (text: string) => { await page.evaluate((t) => { (window as any).say = t; (document.activeElement as HTMLElement)?.blur(); }, text); await page.keyboard.down("Space"); await expect(page.locator(".transcript")).toContainText(text); await page.keyboard.up("Space"); };

  /** The id of the video the player holds, asked through its own tool. */
  const loaded = () => page.evaluate(() => new Promise<string>((done) => {
    const callId = crypto.randomUUID();
    const frame = document.querySelector<HTMLIFrameElement>('[data-card="video"] iframe')!;
    const answer = (e: MessageEvent) => { if (e.data?.callId === callId) { removeEventListener("message", answer); done(e.data.result?.result?.videoId ?? ""); } };
    addEventListener("message", answer);
    setTimeout(() => { removeEventListener("message", answer); done(""); }, 2000);
    frame.contentWindow!.postMessage({ type: "webmcp.call", callId, tool: "now", args: {} }, new URL(frame.src).origin);
  }));
  await test.step("cold open: filled cards", async () => {
    await expect(card("package-headphones")).toContainText("Delivered", { timeout: 40_000 });
    await expect(card("video").getByRole("button", { name: "Play video" })).toBeVisible({ timeout: 20_000 });
  });
  await test.step("arrival: it opens at the top of the inbox when that's in sight", async () => {
    execFileSync("node", ["scripts/reset.mjs", "open-spot"]);
    const first = page.locator(".inbox li").first();
    await expect(first).toContainText("A spot opened Thursday 7:00 pm", { timeout: 40_000 });
    await expect(first).toContainText("Just now");
    await expect(page.locator(".peek-line")).toHaveCount(0);
    await page.waitForTimeout(800);
    await page.screenshot({ path: "test-results/arrived.png" });
    await expect(card("class-thu-1900-reformer")).toContainText("Reformer pilates");
  });
  await test.step("arrival: taken by someone else, then open again with the inbox out of sight", async () => {
    execFileSync("node", ["scripts/reset.mjs", "fill-spot"]);
    await expect(card("class-thu-1900-reformer")).toHaveCount(0, { timeout: 40_000 });
    await expect(page.locator(".inbox")).not.toContainText("Thursday 7:00 pm");
    await page.getByLabel("Ask or tell me what to do").fill("what pilates classes are on friday");
    await page.keyboard.press("Enter");
    await expect(card("classes-friday")).toContainText("Friday", { timeout: 30_000 });
    await card("paper").getByRole("button", { name: /^Read / }).first().click();
    execFileSync("node", ["scripts/reset.mjs", "open-spot"]);
    const peek = page.locator(".peek-line");
    await expect(peek).toContainText("Take this instead of Friday", { timeout: 40_000 });
    await page.waitForTimeout(800);
    await page.screenshot({ path: "test-results/peek.png" });
    await page.locator(".view-head").getByRole("button", { name: "Close" }).click();
    await expect(peek).toHaveCount(0);
    await page.evaluate(() => scrollTo(0, 0));
    await page.screenshot({ path: "test-results/choice.png" });
    await page.locator(".inbox").getByRole("button", { name: /^Keep / }).click();
    await expect(page.locator(".choice")).toHaveCount(0);
  });
  await test.step("package: a live tab shows the work, and the page stays put", async () => {
    const left = () => page.locator(".shell").evaluate((e) => e.getBoundingClientRect().left);
    const before = await left();
    await page.getByLabel("Ask or tell me what to do").fill("did my headphones arrive?");
    await page.keyboard.press("Enter");
    const tab = tabs.filter({ has: page.getByRole("button", { name: /^did my headphones arrive\?/ }) });
    await expect(tab).toHaveAttribute("data-live", "true", { timeout: 15_000 });
    await tab.hover({ position: { x: 5, y: 20 } });
    await expect(tab).toContainText("track_package(", { timeout: 30_000 });
    await expect(tab.locator("img")).toBeVisible();
    expect(await left()).toBe(before);
    await page.screenshot({ path: "test-results/live.png" });
    await expect(tab).toHaveAttribute("data-live", "false", { timeout: 30_000 });
    await page.mouse.move(900, 20);
    await expect(page.locator(".peek")).toHaveCount(0);
    await expect(card("package-headphones")).toContainText("Delivered");
  });
  await test.step("inbox: a summary, each line leading to its card", async () => {
    const lines = page.locator(".inbox a");
    await expect(lines).toHaveCount(5, { timeout: 40_000 });
    for (const [text, id] of [["It's time for your daily scroll of 𝕏", "x"], ["Time to read a paper", "paper"], ["Your headphones were delivered", "package-headphones"]] as const) {
      await page.getByRole("link", { name: text }).click();
      await expect(card(id)).toHaveAttribute("data-linked", "true");
      await expect(card(id)).toBeInViewport({ ratio: 0.5 });
    }
    await expect(page.getByText("2 things to look at")).toBeVisible();
  });
  await test.step("scroll: one press opens X in its own window", async () => {
    await page.context().route(/x\.com/, (r) => r.fulfill({ body: "x" }));
    const [x] = await Promise.all([page.context().waitForEvent("page"), card("x").getByRole("button", { name: "Start scrolling" }).click()]);
    await expect.poll(() => x.url()).toBe("https://x.com/home");
    await x.close();
    await expect(card("x")).toHaveCount(0, { timeout: 6000 });
  });
  await test.step("paper: it opens beside notes, which are still there next time", async () => {
    const read = card("paper").getByRole("button", { name: /^Read / }).first();
    const notes = page.locator(".points textarea");
    await read.click();
    await expect(notes).toBeFocused();
    await page.keyboard.type("a point\nanother");
    await page.keyboard.press("Escape");
    await read.click();
    await expect(notes).toHaveCount(2);
    await expect(notes.last()).toHaveValue("another");
    await expect(page.frameLocator(".reader-page").locator("body")).not.toBeEmpty({ timeout: 20_000 });
    // It isn't pressed: once connected, this would write to the real page.
    await expect(page.getByRole("button", { name: /^(Save to|Connect) Notion$/ })).toBeVisible();
    await page.screenshot({ path: "test-results/paper.png" });
    await page.locator(".view-head").getByRole("button", { name: "Close" }).click();
  });
  await test.step("class: approval before booking", async () => {
    await card("class-thu-1900-reformer").getByRole("button", { name: "Book 7:00 pm" }).click();
    const bar = page.getByRole("dialog", { name: "Book this class?" });
    await expect(bar).toContainText("$32", { timeout: 15_000 });
    await bar.getByRole("button", { name: "Approve" }).click();
    await expect(card("class-thu-1900-reformer")).toContainText("Booked", { timeout: 20_000 });
    const line = page.locator('.inbox li[data-leaving="true"]');
    await expect(line).toContainText("You're booked for reformer pilates");
    await page.evaluate(() => scrollTo(0, 0));
    await page.waitForTimeout(700);
    await page.screenshot({ path: "test-results/crossed-out.png" });
    await expect(card("class-thu-1900-reformer")).toHaveCount(0, { timeout: 6000 });
    await expect(line).toHaveCount(0);
    await page.waitForTimeout(500);
    await page.screenshot({ path: "test-results/after.png" });
    await page.getByRole("button", { name: "Finished" }).click();
    await expect(page.locator(".finished")).toContainText("confirmation AP-");
    await expect(page.locator(".finished")).toContainText("Today");
    await page.screenshot({ path: "test-results/finished.png" });
    await page.getByRole("button", { name: "Back to inbox" }).click();
  });
  await test.step("table: another source, booked the same way", async () => {
    await page.getByLabel("Ask or tell me what to do").fill("find a table for 2 on friday");
    await page.keyboard.press("Enter");
    await expect(card("tables-friday")).toContainText("Saffron Yard", { timeout: 30_000 });
    await page.waitForTimeout(600);
    await page.screenshot({ path: "test-results/tables.png" });
    await card("tables-friday").getByRole("button", { name: "Book 6:00 pm" }).click();
    const bar = page.getByRole("dialog", { name: "Book this table?" });
    await expect(bar).toContainText("Friday 6:00 pm", { timeout: 15_000 });
    await bar.getByRole("button", { name: "Approve" }).click();
    await expect(page.locator('.inbox li[data-leaving="true"]')).toContainText("You have a table at Saffron Yard", { timeout: 20_000 });
    await expect(card("tables-friday")).toHaveCount(0, { timeout: 6000 });
  });
  await test.step("video: voice plays it, then answers", async () => {
    await say("play the new video and skip to the review");
    await expect(card("video").locator("iframe")).toBeVisible({ timeout: 45_000 });
    // The player has to accept the video, not just appear. YouTube's clock stays at zero in a
    // browser driven by Playwright, so check by eye that the picture moves.
    await expect.poll(loaded, { timeout: 30_000 }).toMatch(/^[\w-]{11}$/);
    await expect(page.locator(".notice")).toHaveCount(0);
    await say("what did he say about battery?");
    await expect(card("video-answer").locator(".answer")).toBeVisible({ timeout: 60_000 });
  });
  await test.step("video: spans the window while it plays, and closing leaves the offer", async () => {
    const wide = await card("video").locator("iframe").evaluate((f) => f.getBoundingClientRect().width / innerWidth);
    expect(wide).toBeGreaterThan(0.98);
    // The answer lands under the video with a short scroll. Both have to end up in view.
    const settled = () => page.evaluate(async () => { const v = document.querySelector(".view")!, y = v.scrollTop; await new Promise((r) => setTimeout(r, 300)); return v.scrollTop === y; });
    await expect.poll(settled).toBe(true);
    await expect(card("video-answer").locator(".answer")).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole("button", { name: "Close video" })).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.querySelector(".view")!.scrollTop)).toBeLessThan(260);
    await page.screenshot({ path: "test-results/answer.png" });
    await page.getByRole("button", { name: "Close video" }).click();
    await expect(page.locator(".view")).toHaveCount(0);
    await expect(card("video").getByRole("button", { name: "Play video" })).toBeVisible();
    await say("play the new video");
    await expect(card("video").locator("iframe")).toBeVisible({ timeout: 45_000 });
  });
  await test.step("video: still plays on request after a reload", async () => {
    await page.reload();
    // A reloaded page has no player running, so the video is an offer again.
    await expect(card("video").getByRole("button", { name: "Play video" })).toBeVisible({ timeout: 15_000 });
    await say("play the new video");
    await expect(card("video").locator("iframe")).toBeVisible({ timeout: 45_000 });
    await expect.poll(loaded, { timeout: 30_000 }).toMatch(/^[\w-]{11}$/);
  });
  await test.step("tabs: pointing at one pulls out that one, wherever it is", async () => {
    await page.getByRole("button", { name: "Close video" }).click();
    const n = await tabs.count();
    expect(n).toBeGreaterThanOrEqual(3);
    for (const i of [1, n - 1]) {
      await tabs.nth(i).hover({ position: { x: 5, y: 20 } });
      await expect(page.locator('.tab[data-out="true"]')).toHaveCount(1);
      await page.waitForTimeout(400);
      const widths = await page.locator(".tab-row").evaluateAll((e) => e.map((x) => x.getBoundingClientRect().width));
      expect(widths[i]).toBeGreaterThan(250);
      expect(Math.max(...widths.filter((_, k) => k !== i))).toBeLessThan(45);
      await expect(page.locator(".peek .steps li").last()).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: `test-results/tab${i === 1 ? "" : "-last"}.png` });
    }
  });
});
