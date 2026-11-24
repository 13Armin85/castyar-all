const { chromium } = require("../.cache/qa/node_modules/playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const origin = process.env.SITE_ORIGIN || "https://185.26.32.132";
const reference = process.env.REFERENCE_ORIGIN || "http://127.0.0.1:3120";
const out = path.resolve(__dirname, "../.cache/profile-server-20261124");
const selectors = [
  ".gal",
  ".gal img",
  ".pf-spec-panel:not([hidden])",
  ".pf-spec-panel:not([hidden]) .chip",
  ".modal-wrap.open .modal",
  ".modal-wrap.open .up-body",
  ".modal-wrap.open .up-price",
  ".modal-wrap.open .up-feats",
  ".modal-wrap.open .modal-foot",
];
async function measure(page) {
  return page.evaluate(
    (sels) =>
      Object.fromEntries(
        sels.map((selector) => [
          selector,
          [...document.querySelectorAll(selector)].map((e) => {
            const b = e.getBoundingClientRect(),
              s = getComputedStyle(e);
            return {
              x: b.x,
              y: b.y,
              w: b.width,
              h: b.height,
              padding: s.padding,
              fontSize: s.fontSize,
              color: s.color,
              bg: s.backgroundColor,
              text: selector.includes(".gal")
                ? ""
                : e.innerText.replace(/\s/g, ""),
            };
          }),
        ]),
      ),
    selectors,
  );
}
let browser;
(async () => {
  browser = await chromium.launch({ headless: true });
  const results = [];
  for (const width of [1440, 390]) {
    const context = await browser.newContext({
      viewport: { width, height: 1000 },
      reducedMotion: "reduce",
    });
    const ref = await context.newPage(),
      actual = await context.newPage();
    await ref.route("**/*", (route) =>
      new URL(route.request().url()).origin === reference
        ? route.continue()
        : route.abort(),
    );
    await ref.goto(reference + "/#/talent/farhad-amini", {
      waitUntil: "networkidle",
    });
    await actual.goto(origin + "/talent/farhad-amini?group=acting", {
      waitUntil: "networkidle",
    });
    const response = await context.request.get(
      origin + "/api/v1/public/talents/farhad-amini?group=acting",
    );
    assert.equal(response.status(), 200);
    const payload = await response.json();
    assert.equal(payload.profile.galleries.length, 3);
    assert.equal(payload.profile.specifications.length, 8);
    assert.equal(payload.profile.credits.length, 4);
    assert.equal(payload.profile.awards.length, 2);
    assert.equal(payload.profile.memberOf.length, 2);
    assert.equal(
      (
        await context.request.get(
          origin + "/api/v1/site/talents/mock_artist_10/reel?group=acting",
        )
      ).status(),
      401,
    );
    async function compare(state) {
      await Promise.all([
        ref.evaluate(() => document.fonts.ready),
        actual.evaluate(() => document.fonts.ready),
      ]);
      // Source reveal animation and browser focus do not change the design.
      for (const page of [ref, actual])
        await page.evaluate(() => {
          document
            .querySelectorAll(".reveal")
            .forEach((e) => e.classList.add("in"));
          document.activeElement?.blur();
        });
      const a = await measure(ref),
        b = await measure(actual),
        differences = [];
      for (const selector of selectors) {
        if (a[selector].length !== b[selector].length) {
          differences.push({
            selector,
            count: [a[selector].length, b[selector].length],
          });
          continue;
        }
        for (let i = 0; i < a[selector].length; i++)
          for (const key of Object.keys(a[selector][i])) {
            const x = a[selector][i][key],
              y = b[selector][i][key];
            if (typeof x === "number" ? Math.abs(x - y) > 1 : x !== y)
              differences.push({ selector, i, key, reference: x, actual: y });
          }
      }
      results.push({ width, state, differences });
      fs.writeFileSync(
        path.join(out, "state-audit.json"),
        JSON.stringify(results, null, 2),
      );
      console.log(width, state, differences.length);
    }
    for (let i = 0; i < 3; i++) {
      await ref.locator(".gallery-tabs button").nth(i).click();
      await actual.locator(".gallery-tabs button").nth(i).click();
      await actual.waitForFunction(
        (n) => document.querySelectorAll(".gal img").length === n,
        payload.profile.galleries[i].images.length,
      );
      await compare("gallery-" + i);
      assert.deepEqual(
        await ref
          .locator(".gal img")
          .evaluateAll((es) =>
            es.map((e) =>
              e.getAttribute("src").replace(/^img\//, "/site/img/"),
            ),
          ),
        await actual
          .locator(".gal img")
          .evaluateAll((es) => es.map((e) => e.getAttribute("src"))),
      );
    }
    for (let i = 0; i < 3; i++) {
      await ref.locator(".pf-spec-tabs button").nth(i).click();
      await actual.locator(".pf-spec-tabs button").nth(i).click();
      await actual.waitForFunction(
        (n) =>
          document
            .querySelectorAll(".pf-spec-tabs button")
            [n]?.getAttribute("aria-selected") === "true",
        i,
      );
      await compare("specifications-" + i);
    }
    for (const [state, refSelector, actualSelector] of [
      ["invite", "[data-invite]", ".pf-acts .btn-accent"],
      ["save", "[data-save]", ".pf-acts .btn:not(.btn-accent)"],
      ["reel", "[data-reel]", ".reel"],
    ]) {
      await ref.locator(refSelector).first().click();
      await actual.locator(actualSelector).first().click();
      await ref.locator("#modalWrap.open").waitFor();
      await actual.locator("#profile-access.open").waitFor();
      await actual
        .locator("#profile-access .up-body p b")
        .waitFor({ state: "visible" });
      await actual.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          ),
      );
      await compare(state + "-gate");
      if (state === "invite")
        assert(
          await actual.locator("#profile-access .btn-accent").isDisabled(),
        );
      await ref.locator("#modalWrap .modal-x").click();
      await actual.locator("#profile-access .modal-x").click();
      await actual.locator("#profile-access.open").waitFor({ state: "hidden" });
    }
    // The current API response itself must contain everything needed for the
    // tabs; no legacy reference adapter participates in the browser.
    assert.deepEqual(
      payload.profile.specifications.map((r) => r[0]),
      [
        "نوع اجرا",
        "نقش",
        "شهر فعالیت",
        "سطح تجربه",
        "قد",
        "رنگ مو",
        "رنگ چشم",
        "جنسیت",
      ],
    );
    assert.deepEqual(payload.profile.languages, ["فارسی", "انگلیسی"]);
    await context.close();
  }
  fs.writeFileSync(
    path.join(out, "state-audit.json"),
    JSON.stringify(results, null, 2),
  );
  await browser.close();
  assert.equal(
    results.filter((r) => r.differences.length).length,
    0,
    "Original profile states differ",
  );
  console.log(
    "PASS: 18 original gallery/tab/modal states; full Go payload and server-side reel login gate",
  );
})().catch(async (e) => {
  console.error(e);
  if (browser) await browser.close();
  process.exitCode = 1;
});
