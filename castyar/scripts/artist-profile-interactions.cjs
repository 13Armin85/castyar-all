const { chromium } = require("../.cache/qa/node_modules/playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const origin = process.env.SITE_ORIGIN || "http://127.0.0.1:3111";
let browser;
(async () => {
  browser = await chromium.launch({ headless: true });
  const results = [];
  for (const width of [1440, 390])
    for (const plan of ["guest", "free", "silver", "gold"]) {
      const context = await browser.newContext({
        viewport: { width, height: 1000 },
        reducedMotion: "reduce",
      });
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      // Isolated browser fixtures only. Never authenticate or mutate a live account.
      if (plan !== "guest")
        await page.route(origin + "/api/v1/**", (route) => {
          const url = new URL(route.request().url()),
            api = url.pathname.slice("/api/v1".length);
          if (route.request().method() !== "GET")
            throw Error("Unexpected mutation: " + api);
          let body;
          if (api === "/me")
            body = {
              userId: "local-profile-qa",
              handle: "local-profile-qa",
              plan,
              version: 1,
              account: {
                first: "کاربر",
                last: "آزمایشی",
                gender: "",
                birth: null,
                province: "",
                city: "",
                email: "",
                instagram: "",
                imdb: "",
              },
              profile: {},
              preferences: { theme: "light" },
              entitlements: {
                id: plan,
                name: plan,
                canManageProjects: plan === "gold",
              },
            };
          if (
            ["/specialties", "/notifications", "/calls", "/projects"].includes(
              api,
            )
          )
            body = [];
          if (api === "/site/bookmarks") body = { items: [] };
          return body === undefined
            ? route.continue()
            : route.fulfill({ json: body });
        });
      await page.goto(origin + "/talent/mock_artist_1", {
        waitUntil: "networkidle",
      });
      if (plan !== "guest") await page.locator(".s-auth .s-user").waitFor();
      assert.equal(
        await page.locator(".upsell-side").count(),
        plan === "gold" ? 0 : 1,
      );
      if (plan === "silver") {
        assert.equal(
          (await page.locator(".upsell-side .btn").innerText()).trim(),
          "ارتقا به طلایی",
        );
        assert(await page.locator(".upsell-side .btn").isDisabled());
      }
      await page.locator(".pf-spec-tabs button").nth(1).click();
      await page.waitForFunction(
        () =>
          document
            .querySelectorAll(".pf-spec-tabs button")[1]
            ?.getAttribute("aria-selected") === "true",
      );
      await page.locator(".pf-specialties a[href*=directing]").click();
      await page.waitForURL("**group=directing");
      await page.waitForFunction(
        () =>
          document
            .querySelectorAll(".pf-spec-tabs button")[1]
            ?.getAttribute("aria-selected") === "true",
      );
      await page.locator(".pf-spec-tabs button").nth(2).click();
      assert((await page.locator(".pf-spec-panel:visible .chip").count()) > 0);
      await page.locator(".pf-acts .btn-accent").click();
      if (plan === "gold") {
        await page
          .locator("#invite-mock_artist_1.open")
          .waitFor({ state: "visible" });
        await page
          .locator('#invite-mock_artist_1 a[href="/projects/new"]')
          .waitFor();
      } else {
        await page
          .locator("#profile-access.open")
          .waitFor({ state: "visible" });
        assert.equal(
          await page.locator("#profile-access .up-ico.gold").count(),
          1,
        );
        assert(await page.locator("#profile-access .btn-accent").isDisabled());
      }
      await page.keyboard.press("Escape");
      await page.locator(".modal-wrap.open").waitFor({ state: "hidden" });
      if (plan === "guest") {
        await page.locator(".pf-acts .btn").nth(1).click();
        await page
          .locator("#profile-access.open")
          .waitFor({ state: "visible" });
        await page
          .locator("#profile-access")
          .getByText("ذخیره پروفایل‌ها", { exact: true })
          .waitFor();
        assert(
          await page
            .locator("#profile-access .up-body")
            .innerText()
            .then((t) => t.includes("ذخیره پروفایل‌ها")),
          await page.locator("#profile-access .up-body").innerText(),
        );
        assert(
          await page
            .locator("#profile-access .btn-accent")
            .getAttribute("href")
            .then((t) => t.startsWith("/login?next=")),
        );
        await page.keyboard.press("Escape");
        await page.locator(".modal-wrap.open").waitFor({ state: "hidden" });
        await page.locator(".reel").click();
        await page
          .locator("#profile-access.open")
          .waitFor({ state: "visible" });
        await page
          .locator("#profile-access .up-body p b")
          .filter({ hasText: "تماشای شوریل" })
          .waitFor();
        assert(
          await page
            .locator("#profile-access .up-body")
            .innerText()
            .then((t) => t.includes("تماشای شوریل")),
        );
        await page.keyboard.press("Escape");
      }
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      );
      assert.deepEqual(errors, []);
      results.push({ width, plan, passed: true });
      await context.close();
      await new Promise((resolve) => setTimeout(resolve, 3500));
    }
  const out = path.resolve(__dirname, "../.cache/design-audit-20261124");
  fs.writeFileSync(
    path.join(out, "interactions.json"),
    JSON.stringify(results, null, 2),
  );
  await browser.close();
  console.log(
    "PASS: profile tabs, specialty state, guest gates, free/silver/gold invitation access and mobile layout in 8 states",
  );
})().catch(async (e) => {
  console.error(e);
  if (browser) await browser.close();
  process.exitCode = 1;
});
