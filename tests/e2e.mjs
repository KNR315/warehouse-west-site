// Browser tests for the staged site (_site/), served under the GitHub Pages project path.
// FormSubmit is always mocked and every other off-site request is blocked, so no real request is ever sent.
// Run: npm test   (builds _site/ first). Set CHROME_PATH to use an installed Chrome instead of Playwright's.
import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const SITE = join(ROOT, "_site");
const PREFIX = "/warehouse-west-site/";
const TIMEZONE = "Asia/Tokyo";                      // far from St. Louis on purpose: calendar times must not shift
const NOW = new Date("2026-12-16T12:00:00Z");       // fixed "today" (Dec 16, 2026 in St. Louis and Tokyo)
const TYPES = { ".html":"text/html; charset=utf-8", ".js":"text/javascript", ".webmanifest":"application/manifest+json",
  ".svg":"image/svg+xml", ".png":"image/png", ".jpg":"image/jpeg", ".webp":"image/webp", ".ico":"image/x-icon",
  ".woff2":"font/woff2", ".txt":"text/plain" };

let failures = 0;
const ok = (cond, msg) => { console.log(cond ? "ok  " : "FAIL", msg); if (!cond) failures++; };

// Static server that behaves like GitHub Pages for a project site.
const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (path === PREFIX.slice(0, -1)) { res.writeHead(301, { Location: PREFIX }); return res.end(); }
  let file = null;
  if (path.startsWith(PREFIX)) {
    const rel = normalize(path.slice(PREFIX.length) || "index.html");
    const candidate = join(SITE, rel.endsWith("/") ? rel + "index.html" : rel);
    if (candidate.startsWith(SITE) && await stat(candidate).then(s => s.isFile(), () => false)) file = candidate;
  }
  const status = file ? 200 : 404;
  file ||= join(SITE, "404.html");
  res.writeHead(status, { "Content-Type": TYPES[extname(file)] || "application/octet-stream", "Cache-Control": "no-cache" });
  res.end(await readFile(file));
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const BASE = `http://127.0.0.1:${server.address().port}${PREFIX}`;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });

// Every test context: fixed clock and time zone, FormSubmit mocked, everything else off-site blocked.
async function newContext({ formsubmit = "ok" } = {}) {
  const ctx = await browser.newContext({ acceptDownloads: true, timezoneId: TIMEZONE, locale: "en-US" });
  await ctx.clock.setFixedTime(NOW);
  ctx.posts = []; ctx.formsubmit = formsubmit;
  await ctx.route(url => !url.href.startsWith(BASE.slice(0, BASE.indexOf(PREFIX))), route => {
    const req = route.request();
    if (!req.url().startsWith("https://formsubmit.co/")) return route.abort("blockedbyclient");
    if (req.method() === "POST") ctx.posts.push(req.postData());
    if (ctx.formsubmit === "abort") return route.abort();
    if (ctx.formsubmit === "error") return route.fulfill({ status: 500, body: "x" });
    return route.fulfill({ status: 200, contentType: "application/json",
      headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" }, body: '{"success":"true"}' });
  });
  return ctx;
}
const readDownload = async dl => readFileSync(await dl.path(), "utf8");

try {
  /* ---------- booking flow, drafts, calendar hold ---------- */
  const ctx = await newContext();
  const page = await ctx.newPage();
  const errors = []; page.on("pageerror", e => errors.push(e.message));
  await page.goto(BASE + "#book");
  ok(await page.locator("#bookWrap").isVisible(), "book view opens from #book");
  ok(await page.getAttribute("#fDate", "min") === "2026-12-16", "date minimum is today (fixed clock)");
  ok(await page.locator("#upcoming").isHidden() && await page.locator("#upcomingLd").count() === 0,
    "with UPCOMING empty: no Upcoming list and no Event structured data");

  await page.click('#pick [data-space="bar"]');
  await page.click('[data-step="1"] [data-next]');
  await page.fill("#fDate", "2027-03-14");          // US DST starts this day
  await page.selectOption("#fTime", "22");
  await page.selectOption("#fType", "Comedy night");
  await page.reload();
  ok(await page.inputValue("#fDate") === "2027-03-14", "draft date restored after reload");
  ok(await page.evaluate(() => S.step === 2 && S.space === "bar"), "draft step and space restored");

  await page.goto(BASE + "#events");
  await page.click('[data-event="Wedding reception"]');
  await page.reload();
  ok(await page.inputValue("#fType") === "Wedding reception" && await page.evaluate(() => S.space) === "both",
    "event picked outside the form survives reload");

  await page.evaluate(() => { const d = JSON.parse(sessionStorage.getItem("ww-draft")); d.fDate = "2020-01-01"; d.step = 3; sessionStorage.setItem("ww-draft", JSON.stringify(d)); });
  await page.reload();
  ok(await page.inputValue("#fDate") === "" && await page.evaluate(() => S.step) === 2, "past draft date dropped, back to step 2");
  await page.evaluate(() => { const d = JSON.parse(sessionStorage.getItem("ww-draft")); d.fType = "Removed event"; sessionStorage.setItem("ww-draft", JSON.stringify(d)); });
  await page.reload();
  ok(await page.inputValue("#fType") !== "", "unknown event type in draft ignored");

  await page.goto(BASE + "#book");
  await page.fill("#fDate", "2027-03-14"); await page.selectOption("#fTime", "22");
  // The custom option is added only after the hash navigation to #book has settled, then confirmed before moving on,
  // so the SUMMARY check below tests escaping rather than which option happened to be selected.
  await page.waitForFunction(() => !document.querySelector("#book").hidden && S.step === 2);
  await page.evaluate(() => { const o = new Option("Comedy night; afterparty"); $("#fType").append(o); $("#fType").value = o.value; $("#fType").dispatchEvent(new Event("change", { bubbles:true })); });
  ok(await page.inputValue("#fType") === "Comedy night; afterparty", "custom event type selected before sending");
  await page.click('[data-step="2"] [data-next]');
  await page.fill("#fName", "Test Person"); await page.fill("#fPhone", "314-555-0100"); await page.fill("#fEmail", "t@example.com");
  await page.fill("#fMsg", "Line one, with comma; and semicolon\nline two ✨ ünïcödé " + "x".repeat(80));
  await page.click("#send");
  await page.waitForSelector("#done:not([hidden])");
  ok(ctx.posts.length === 1, "exactly one (mocked) FormSubmit POST");
  const body = JSON.parse(ctx.posts[0] || "{}");
  ok(body.Website === "https://knr315.github.io/warehouse-west-site/" && body.Email === "t@example.com", "POST carries website link and contact");
  ok(body["Event type"] === "Comedy night; afterparty", "POST carries the selected event type: " + body["Event type"]);
  const doneText = await page.textContent("#done");
  ok(/submitted/.test(doneText) && !/(delivered|confirmed|reserved|booked)\b/i.test(await page.textContent("#doneMsg")),
    "success text says submitted, never delivered or reserved");
  ok(await page.evaluate(() => document.activeElement.matches("#done h3")), "focus moves to the result heading");
  ok(await page.evaluate(() => sessionStorage.getItem("ww-draft")) === null, "draft cleared after send");

  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#hold")]);
  const ics = await readDownload(dl);
  ok(await page.evaluate(() => sessionStorage.getItem("ww-draft")) === null, "draft still clear after the calendar click");
  const lines = ics.split("\r\n");
  ok(!/[^\r]\n/.test(ics) && ics.endsWith("\r\n"), ".ics uses CRLF only, with a trailing CRLF");
  ok(lines.every(l => Buffer.byteLength(l) <= 75), ".ics lines are at most 75 octets");
  const unfolded = ics.replace(/\r\n /g, "");
  ok(unfolded.includes("DTSTART;TZID=America/Chicago:20270314T220000"), "DTSTART is St. Louis wall clock from a Tokyo browser");
  ok(unfolded.includes("DTEND;TZID=America/Chicago:20270315T010000"), "DTEND crosses midnight");
  ok(unfolded.includes("DTSTAMP:20261216T120000Z") && /UID:.+@warehousewest/.test(unfolded), "DTSTAMP in UTC and UID present");
  ok(unfolded.includes("STATUS:TENTATIVE") && unfolded.includes("Not confirmed"), "hold is TENTATIVE and says not confirmed");
  const summary = unfolded.split("\r\n").find(l => l.startsWith("SUMMARY:"));
  ok(summary === "SUMMARY:TENTATIVE: Comedy night\\; afterparty at Warehouse West", "semicolon escaped in SUMMARY: " + summary);
  await page.reload();
  ok(await page.inputValue("#fName") === "", "reload after sending shows an empty form");

  ctx.formsubmit = "error";
  await page.goto(BASE + "#book"); await page.click('[data-step="1"] [data-next]');
  await page.fill("#fDate", "2027-05-01"); await page.click('[data-step="2"] [data-next]');
  await page.fill("#fName", "Test Person"); await page.fill("#fPhone", "314-555-0100"); await page.fill("#fEmail", "t@example.com");
  await page.click("#send"); await page.waitForSelector("#fallback:not([hidden])");
  ok(!(await page.textContent("#fbWhy")).includes("offline"), "server error opens the copy/email fallback");
  ok(await page.evaluate(() => !!sessionStorage.getItem("ww-draft")), "draft kept after a failed send");

  ctx.formsubmit = "abort"; const before = ctx.posts.length;
  await page.click("#fbBack"); await ctx.setOffline(true);
  await page.click("#send"); await page.waitForSelector("#fallback:not([hidden])");
  ok((await page.textContent("#fbWhy")).includes("offline") && ctx.posts.length === before, "offline: no request sent, offline note shown");
  await ctx.setOffline(false);

  await page.goto(BASE + "#home"); await page.click('.tabs a[href="#info"]');
  await page.waitForFunction(() => document.activeElement.matches("#info h2"));
  ok(true, "focus moves to the view heading on navigation");
  ok(errors.length === 0, "no page errors " + errors.join(" | "));
  await ctx.close();

  /* ---------- dated events (temporary fixture, never committed to the site) ---------- */
  const FIXTURE = `const UPCOMING = [
    { name:"Spring <b>Showcase</b>", date:"2027-03-20", start:"19:30", space:"stage", desc:"Fixture; not a real event", url:"javascript:alert(1)" },
    { name:"Yesterday Show", date:"2026-12-15", start:"20:00" },
    { name:"Tonight Show", date:"2026-12-16", start:"20:00", end:"01:00", space:"bar", url:"https://example.com/tickets" },
    { name:"Malformed", date:"03/01/2027", start:"8pm" },
    { name:"No such day", date:"2027-02-30", start:"20:00" }
  ];`;
  const evCtx = await newContext();
  await evCtx.route(url => url.href.startsWith(BASE) && /\/warehouse-west-site\/(index\.html)?$/.test(url.pathname), async route => {
    const res = await route.fetch(); const html = await res.text();
    if (!html.includes("const UPCOMING = [];")) throw new Error("UPCOMING setting not found");
    route.fulfill({ response: res, body: html.replace("const UPCOMING = [];", FIXTURE) });
  });
  const ep = await evCtx.newPage();
  const evErrors = []; ep.on("pageerror", e => evErrors.push(e.message));
  await ep.goto(BASE + "#events");
  const items = await ep.$$eval("#upList .up h4", hs => hs.map(h => h.textContent));
  ok(await ep.locator("#upcoming").isVisible(), "Upcoming list shows when UPCOMING has future events");
  ok(JSON.stringify(items) === JSON.stringify(["Tonight Show", "Spring <b>Showcase</b>"]),
    "past and malformed events hidden, soonest first, names shown as text: " + JSON.stringify(items));
  ok(await ep.locator("#upList a[href^='javascript']").count() === 0 && await ep.locator("#upList a[href='https://example.com/tickets']").count() === 1,
    "only https detail links are rendered");
  const ld = JSON.parse(await ep.textContent("#upcomingLd"));
  ok(ld.length === 2 && ld.every(e => e["@type"] === "Event" && e.location.address.streetAddress === "1397 Hamilton Ave"), "one schema.org Event per upcoming event");
  ok(ld[0].startDate === "2026-12-16T20:00:00-06:00" && ld[0].endDate === "2026-12-17T01:00:00-06:00", "Event JSON-LD times: CST, end after midnight");
  ok(ld[1].startDate === "2027-03-20T19:30:00-05:00" && ld[1].endDate === "2027-03-20T22:30:00-05:00", "Event JSON-LD times: CDT after the DST change, 3-hour default");
  ok(ld[1].url === "https://knr315.github.io/warehouse-west-site/#events", "unsafe URL falls back to the site's Events link");
  const [evDl] = await Promise.all([ep.waitForEvent("download"), ep.click('[data-up-ics="0"]')]);
  const evIcs = await readDownload(evDl), evUnfolded = evIcs.replace(/\r\n /g, "");
  ok(evIcs.split("\r\n").every(l => Buffer.byteLength(l) <= 75) && evIcs.endsWith("\r\n"), "event .ics is folded with CRLF");
  ok(evUnfolded.includes("DTSTART;TZID=America/Chicago:20261216T200000") && evUnfolded.includes("DTEND;TZID=America/Chicago:20261217T010000"),
    "event .ics times in St. Louis from a Tokyo browser");
  ok(evUnfolded.includes("UID:2026-12-16-tonight-show@warehousewest") && evUnfolded.includes("STATUS:CONFIRMED") && evUnfolded.includes("SUMMARY:Tonight Show at Warehouse West"),
    "event .ics has a stable UID and the event name");
  await evCtx.clock.setFixedTime(new Date("2026-12-17T12:00:00Z"));   // next day in St. Louis
  await ep.click('.tabs a[href="#home"]'); await ep.click('.tabs a[href="#events"]');
  const dropped = await ep.waitForFunction(() => [...document.querySelectorAll("#upList .up h4")].map(h => h.textContent).join("|") === "Spring <b>Showcase</b>",
    null, { timeout: 3000 }).then(() => true, () => false);
  ok(dropped, "an event drops off the list once its date has passed (re-checked when Events opens)");
  ok(evErrors.length === 0, "no page errors with the fixture " + evErrors.join(" | "));
  await evCtx.close();

  /* ---------- accessibility (axe, WCAG 2.1 A/AA) ---------- */
  // No rule is disabled or excluded: every reported violation fails the run.
  const axeCheck = async (pg, label) => {
    const { violations } = await new AxeBuilder({ page: pg }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    ok(violations.length === 0, `axe: no WCAG 2.1 AA violations: ${label}` +
      violations.map(v => `\n      ${v.id}: ${v.nodes.map(n => n.target.join(" ")).join(", ")}`).join(""));
  };
  for (const [width, height, size] of [[1280, 800, "desktop"], [390, 844, "phone"]]) {
    const aCtx = await newContext();
    const ap = await aCtx.newPage();
    await ap.setViewportSize({ width, height });
    // Reduced motion (the site honours it) so axe sees settled colours, not the tab pill or the toast mid-transition.
    await ap.emulateMedia({ reducedMotion: "reduce" });
    for (const view of ["home", "spaces", "events", "book", "info"]) {
      await ap.goto(BASE + "#" + view);
      await ap.waitForFunction(v => !document.getElementById(v).hidden, view);
      await axeCheck(ap, `${view} view (${size})`);
    }
    await ap.goto(BASE + "#book");
    await ap.waitForFunction(() => !document.querySelector("#book").hidden && S.step === 1);
    await axeCheck(ap, `booking step 1 (${size})`);
    await ap.click('[data-step="1"] [data-next]');
    await ap.waitForSelector('[data-step="2"]:not([hidden])');
    await axeCheck(ap, `booking step 2 (${size})`);
    await ap.click('[data-step="2"] [data-next]');            // no date yet: the date error shows
    await axeCheck(ap, `booking step 2 with a field error (${size})`);
    await ap.fill("#fDate", "2027-05-01"); await ap.click('[data-step="2"] [data-next]');
    await ap.waitForSelector('[data-step="3"]:not([hidden])');
    await axeCheck(ap, `booking step 3 (${size})`);
    await ap.click("#send");                                  // empty contact fields: errors show
    await axeCheck(ap, `booking step 3 with field errors (${size})`);
    await ap.fill("#fName", "Test Person"); await ap.fill("#fPhone", "314-555-0100"); await ap.fill("#fEmail", "t@example.com");
    await ap.click("#send"); await ap.waitForSelector("#done:not([hidden])");
    await axeCheck(ap, `success panel (${size})`);
    aCtx.formsubmit = "error";
    await ap.click("#again");
    await ap.waitForSelector('[data-step="1"]:not([hidden])');
    await ap.click('[data-step="1"] [data-next]'); await ap.fill("#fDate", "2027-05-01"); await ap.click('[data-step="2"] [data-next]');
    await ap.fill("#fName", "Test Person"); await ap.fill("#fPhone", "314-555-0100"); await ap.fill("#fEmail", "t@example.com");
    await ap.click("#send"); await ap.waitForSelector("#fallback:not([hidden])");
    await axeCheck(ap, `fallback panel (${size})`);
    await aCtx.close();
  }

  /* ---------- service worker under the project path ---------- */
  const { createHash } = await import("node:crypto");
  const siteSw = readFileSync(join(SITE, "sw.js"), "utf8"), h = createHash("sha256");
  for (const f of JSON.parse("[" + siteSw.match(/const PRECACHE = \[(.*?)\];/s)[1] + "]")) if (f !== "./") h.update(Buffer.concat([Buffer.from(f + "\0"), readFileSync(join(SITE, f)), Buffer.from("\0")]));
  ok(siteSw.includes(`const VERSION = "ww-${h.digest("hex").slice(0, 12)}";`), "published sw.js VERSION matches the published precached files");

  const swCtx = await newContext();
  const p = await swCtx.newPage();
  await p.goto(BASE);
  const scope = await p.evaluate(async () => { const r = await navigator.serviceWorker.register("sw.js"); await navigator.serviceWorker.ready; return r.scope; });
  ok(scope === BASE, "service worker scope is the project path");
  await p.reload();
  ok(await p.evaluate(() => !!navigator.serviceWorker.controller), "page is controlled after reload");
  const cachedHome = () => p.evaluate(async () => { const r = await caches.match("index.html"); return r ? (await r.text()).includes("More than a venue") : null; });
  const precache = JSON.parse("[" + readFileSync(join(ROOT, "sw.js"), "utf8").match(/const PRECACHE = \[(.*?)\];/s)[1] + "]");
  ok(await p.evaluate(async () => (await (await caches.open((await caches.keys())[0])).keys()).length) >= precache.length, "every precached file is cached");
  const p2 = await swCtx.newPage();
  for (const path of ["404.html", "img/bar.jpg", "sw.js", "missing/page"]) { await p2.goto(BASE + path); await p2.waitForTimeout(200); }
  ok(await cachedHome() === true, "opening 404.html, an image or sw.js does not replace the offline home page");
  await swCtx.setOffline(true);
  const r = await p2.goto(BASE + "#book");
  ok(r && r.fromServiceWorker() && (await p2.content()).includes("Three steps"), "home page opens offline from the service worker");
  ok(await p2.evaluate(async () => (await fetch("img/floor.jpg")).ok), "images load offline");
  await swCtx.close();
} finally {
  await browser.close();
  server.close();
}
console.log(failures ? `\n${failures} check(s) failed` : "\nAll browser checks passed");
process.exit(failures ? 1 : 0);
