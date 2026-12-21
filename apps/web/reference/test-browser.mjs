import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  for (const width of [1280, 768, 375]) {
    const page = await browser.newPage({ viewport: { width, height: 960 }, colorScheme: width === 768 ? "dark" : "light" });
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
    page.on("request", r => { if (!r.url().startsWith("file:")) errors.push(r.url()); });
    await page.context().setOffline(true);
    await page.goto(new URL("../../../liquidity-lab.html", import.meta.url).href);
    const expectText = async (selector, part) => {
      const content = await page.locator(selector).innerText();
      assert.ok(content.includes(part), selector + " missing " + part + " in " + content);
    };
    const fits = async () => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.deepEqual(errors, []);
    await expectText("#total", "$2,000.00");
    await fits();
    if (process.env.SCREENSHOTS) {
      await mkdir("dist", { recursive: true });
      await page.screenshot({ path: "dist/demo-" + width + ".png", fullPage: true });
    }
    await page.click("#send");
    await expectText("#feedback", "Settled");
    await expectText("#records", "$100.00 USDC + $150.00 BNB + $101.25 SOL");
    await expectText("#plp", "1,648.75");
    await expectText("#remaining", "$48.75");
    await page.click("#send");
    await expectText("#feedback", "Declined");
    await expectText("#total", "$1,648.75");
    await expectText("#remaining", "$48.75");
    await fits();
    await page.getByText("Verify receipt").click();
    await expectText("#details", "350.00 USDC");
    await page.keyboard.press("Escape");
    await page.click("#setup");
    await page.fill("#fund0", "10");
    await page.fill("#fund3", "780");
    await page.uncheck("#authorized");
    await page.click("#settings .primary");
    await expectText("#total", "$1,638.75");
    await expectText("#remaining", "$48.75");
    await expectText("#records", "Verify receipt");
    await page.fill("#amount", "1");
    await page.click("#send");
    await expectText("#feedback", "Agent unavailable");
    await page.click("#reset");
    await page.click("#setup");
    await page.fill("#budget", "350");
    await page.click("#settings .primary");
    await page.click("#send");
    await expectText("#feedback", "Declined");
    await expectText("#total", "$2,000.00");
    await page.click("#setup");
    await page.fill("#budget", "400");
    await page.check("#protect2");
    await page.click("#settings .primary");
    await page.click("#send");
    await expectText("#feedback", "Insufficient eligible liquidity");
    await page.selectOption("#merchant", "other");
    await page.click("#send");
    await expectText("#feedback", "Invalid authorization");
    await page.fill("#amount", "0.001");
    await page.press("#amount", "Enter");
    await expectText("#error", "two decimal places");
    for (const [id, amount] of [["receive", "$199.00"], ["provide", "−$3.88"], ["shares", "$5,000.00"]]) {
      await page.click('[aria-controls="' + id + '"]');
      await expectText("#" + id, amount);
      await fits();
    }
    assert.deepEqual(errors, []);
    await page.close();
    console.log(width + "px offline flow passed");
  }
} finally {
  await browser.close();
}
