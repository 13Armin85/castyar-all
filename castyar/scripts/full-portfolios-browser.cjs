const origin = process.env.SITE_ORIGIN || "https://185.26.32.132";
const { chromium } = require("../.cache/qa/node_modules/playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const source = JSON.parse(
  fs.readFileSync(
    path.resolve(__dirname, "../.cache/reference-portfolios.json"),
    "utf8",
  ),
);
const out = path.resolve(
  __dirname,
  "../.cache/full-portfolios-20261123/browser",
);
fs.mkdirSync(out, { recursive: true });
let browser;
(async () => {
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  const errors = [],
    failed = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => {
    if (r.status() >= 400 && !r.url().endsWith("/api/v1/me"))
      failed.push({ status: r.status(), url: r.url() });
  });
  for (let i = 0; i < source.length; i++) {
    const t = source[i],
      s = t.specialties[0],
      url = origin + "/talent/mock_artist_" + (i + 1);
    const response = await page.goto(url, { waitUntil: "networkidle" });
    assert.equal(response.status(), 200);
    assert(
      await page
        .locator("h1")
        .innerText()
        .then((x) => x.includes(t.name)),
    );
    assert.equal(
      await page.locator(".gallery-tabs button").count(),
      s.level === "interested" ? 1 : t.galleries.length,
      t.id + " galleries",
    );
    assert.equal(
      await page.locator(".pf-specialties a").count(),
      t.specialties.length - 1,
      t.id + " specialties",
    );
    assert.equal(
      await page.locator(".timeline .yr").count(),
      s.credits.length,
      t.id + " credits",
    );
    assert.equal(
      await page
        .getByRole("heading", { name: "جوایز و افتخارات", exact: true })
        .count(),
      s.level !== "interested" && t.awards.length ? 1 : 0,
      t.id + " awards",
    );
    assert.equal(
      await page.getByRole("heading", { name: /ویدیوی معرفی/ }).count(),
      s.level !== "interested" && t.group !== "voice" ? 1 : 0,
      t.id + " reel",
    );
    assert.equal(
      await page.locator(".voice audio").count(),
      t.voiceDemo ? 1 : 0,
      t.id + " voice",
    );
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
    if ([0, 3, 24, 25].includes(i))
      await page.screenshot({
        path: path.join(out, "profile-" + (i + 1) + "-desktop.png"),
        fullPage: true,
      });
    await page.waitForTimeout(150);
  }
  await page.goto(origin + "/talent/mock_artist_1", {
    waitUntil: "networkidle",
  });
  await page.locator(".pf-specialties a[href*=directing]").click();
  await page.waitForURL("**group=directing");
  assert(
    await page
      .locator(".pf-facts")
      .innerText()
      .then((x) => x.includes("۲ سال سابقه")),
  );
  await page.locator(".pf-specialties a[href*=writing]").click();
  await page.waitForURL("**group=writing");
  assert.equal(await page.locator(".gallery-tabs button").count(), 1);
  assert.equal(
    await page.getByRole("heading", { name: /ویدیوی معرفی/ }).count(),
    0,
  );
  await page.goto(origin + "/talent/mock_artist_1", {
    waitUntil: "networkidle",
  });
  await page.locator(".gallery-tabs button").nth(2).click();
  assert.equal(
    await page.locator(".gal img").first().getAttribute("src"),
    source[0].galleries[2].images[0],
  );
  await page.locator(".gal button").first().click();
  await page.locator(".lightbox.open").waitFor({ state: "visible" });
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Escape");
  await page.locator(".reel").first().click();
  await page.locator("#profile-access").waitFor({ state: "visible" });
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 390, height: 844 });
  for (const i of [1, 25, 26]) {
    await page.goto(origin + "/talent/mock_artist_" + i, {
      waitUntil: "networkidle",
    });
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
    await page.screenshot({
      path: path.join(out, "profile-" + i + "-mobile.png"),
      fullPage: true,
    });
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(failed, []);
  fs.writeFileSync(
    path.join(out, "verification.json"),
    JSON.stringify(
      {
        passed: true,
        profiles: source.length,
        specialtySwitching: true,
        credits: true,
        awards: true,
        reels: true,
        voice: true,
        galleries: true,
        errors,
        failed,
      },
      null,
      2,
    ),
  );
  console.log(
    "PASS: all 26 source portfolios, all galleries, specialties, credits, awards, reel previews, audio and mobile layout",
  );
  await browser.close();
})().catch(async (e) => {
  console.error(e);
  if (browser) await browser.close();
  process.exitCode = 1;
});
