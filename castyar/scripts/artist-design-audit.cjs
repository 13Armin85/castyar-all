/* Run against an isolated sanitized ZIP preview and the Next preview/live site. */
const { chromium } = require("../.cache/qa/node_modules/playwright");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const origin = process.env.SITE_ORIGIN || "https://185.26.32.132",
  reference = process.env.REFERENCE_ORIGIN || "http://127.0.0.1:3120";
const out = path.resolve(__dirname, "../.cache/design-audit-20261124");
fs.mkdirSync(out, { recursive: true });
const fixtures = JSON.parse(
  fs.readFileSync(
    path.resolve(__dirname, "../.cache/reference-portfolios.json"),
    "utf8",
  ),
);
const selectors = [
  ".pf-head",
  ".pf-photo",
  ".pf-head h1",
  ".pf-role",
  ".pf-facts",
  ".pf-acts",
  ".pf-layout",
  ".pf-main",
  ".pf-side",
  ".pf-metrics",
  ".pf-stats",
  ".pf-main .card",
  ".pf-gallery",
  ".gallery-tabs",
  ".gal",
  ".reel",
  ".pf-spec-box",
  ".pf-spec-tabs",
  ".pf-spec-rows",
  ".timeline",
  ".tl",
  ".t-body",
  ".upsell-side",
  ".sim",
  ".sim small",
  ".mem",
  ".mem b",
  ".mem small",
  ".plan-tag",
  ".pf-acts .btn",
  ".s-header-in",
  ".s-footer",
];
async function measure(page) {
  return page.evaluate(
    (sels) =>
      Object.fromEntries(
        sels.map((selector) => [
          selector,
          [...document.querySelectorAll(selector)].map((el) => {
            const b = el.getBoundingClientRect(),
              s = getComputedStyle(el);
            return {
              x: b.x,
              y: b.y,
              w: b.width,
              h: b.height,
              fontSize: s.fontSize,
              lineHeight: s.lineHeight,
              padding: s.padding,
              margin: s.margin,
              gap: s.gap,
              border: s.border,
              bg: s.backgroundColor,
              color: s.color,
              display: s.display,
              grid: s.gridTemplateColumns,
              ...(el.matches(
                ".pf-head h1,.pf-main .card,.timeline,.sim small,.upsell-side,.mem b,.mem small",
              )
                ? { text: el.innerText.replace(/\s/g, "") }
                : {}),
            };
          }),
        ]),
      ),
    selectors,
  );
}
function sameCSSValue(key, a, b) {
  if (a === b) return true;
  if (
    !["margin", "padding", "gap", "grid", "lineHeight", "fontSize"].includes(
      key,
    )
  )
    return false;
  // Chromium can distribute auto margins 1/64 px differently between the
  // source HTML and React's inline nodes. Keep real style changes detectable.
  const numbers = /-?\d+(?:\.\d+)?/g;
  if (a.replace(numbers, "#") !== b.replace(numbers, "#")) return false;
  const x = a.match(numbers)?.map(Number) || [],
    y = b.match(numbers)?.map(Number) || [];
  return (
    x.length > 0 &&
    x.length === y.length &&
    x.every((n, i) => Math.abs(n - y[i]) <= 0.05)
  );
}
let browser;
(async () => {
  browser = await chromium.launch({ headless: true });
  const api = await browser.newContext();
  const profiles = [];
  for (let i = 1; i <= fixtures.length; i++) {
    const r = await api.request.get(
      origin + "/api/v1/public/talents/mock_artist_" + i,
    );
    assert.equal(r.status(), 200);
    profiles.push(await r.json());
  }
  await api.close();
  const results = [];
  for (const width of (process.env.AUDIT_WIDTHS || "1440,390")
    .split(",")
    .map(Number)) {
    const context = await browser.newContext({
      viewport: { width, height: 1000 },
      reducedMotion: "reduce",
    });
    const ref = await context.newPage(),
      actual = await context.newPage();
    await ref.route("**/*", async (route) => {
      const u = new URL(route.request().url());
      if (u.origin !== reference) return route.abort();
      if (u.pathname.startsWith("/api/v1/public/media/"))
        return route.fulfill({
          response: await route.fetch({ url: origin + u.pathname }),
        });
      return route.continue();
    });
    await ref.goto(reference + "/#/talent/" + fixtures[0].id, {
      waitUntil: "networkidle",
    });
    // Align only server-dependent data, never markup, classes or styles.
    await ref.evaluate((ps) => {
      TALENTS.forEach((t, i) => {
        t.verified = ps[i].verified;
        t.views = ps[i].views;
        t.invites = ps[i].invites;
        t.available = ps[i].available;
      });
    }, profiles);
    for (
      let i = 0;
      i <
      Math.min(
        fixtures.length,
        Number(process.env.AUDIT_LIMIT || fixtures.length),
      );
      i++
    ) {
      const t = fixtures[i],
        p = profiles[i];
      for (const specialty of t.specialties) {
        const group =
          specialty.group === "camera"
            ? "image"
            : specialty.group === "manager"
              ? "talent_agent"
              : specialty.group;
        await ref.goto(
          reference + "/#/talent/" + t.id + "?group=" + specialty.group,
          {
            waitUntil: "networkidle",
          },
        );
        await ref.evaluate(() => route());
        await actual.goto(
          origin + "/talent/mock_artist_" + (i + 1) + "?group=" + group,
          {
            waitUntil: "networkidle",
          },
        );
        await Promise.all([
          ref.evaluate(() => document.fonts.ready),
          actual.evaluate(() => document.fonts.ready),
        ]);
        await ref.evaluate(() =>
          document
            .querySelectorAll(".reveal")
            .forEach((el) => el.classList.add("in")),
        );
        const a = await measure(ref),
          b = await measure(actual),
          differences = [];
        for (const selector of selectors) {
          if (a[selector].length !== b[selector].length)
            differences.push({
              selector,
              count: {
                reference: a[selector].length,
                actual: b[selector].length,
              },
            });
          for (
            let n = 0;
            n < Math.min(a[selector].length, b[selector].length);
            n++
          )
            for (const key of Object.keys(a[selector][n])) {
              const x = a[selector][n][key],
                y = b[selector][n][key];
              if (typeof x === "number" && typeof y === "number") {
                if (Math.abs(x - y) > 1)
                  differences.push({
                    selector,
                    n,
                    key,
                    reference: x,
                    actual: y,
                  });
              } else if (!sameCSSValue(key, x, y))
                differences.push({ selector, n, key, reference: x, actual: y });
            }
        }
        results.push({ width, id: t.id, group: specialty.group, differences });
        if ([0, 11, 24, 25].includes(i) && specialty === t.specialties[0]) {
          await ref.screenshot({
            path: path.join(out, `matched-reference-${i + 1}-${width}.png`),
            fullPage: true,
          });
          await actual.screenshot({
            path: path.join(out, `matched-next-${i + 1}-${width}.png`),
            fullPage: true,
          });
        }
        console.log(width, t.id, specialty.group, differences.length);
      }
    }
    await context.close();
  }
  fs.writeFileSync(
    path.join(out, "geometry-audit.json"),
    JSON.stringify(results, null, 2),
  );
  await browser.close();
  console.log("Audit written:", results.length, "profile/viewport comparisons");
  assert.equal(
    results.filter((r) => r.differences.length).length,
    0,
    "Reference layout discrepancies remain",
  );
})().catch(async (e) => {
  console.error(e);
  if (browser) await browser.close();
  process.exitCode = 1;
});
