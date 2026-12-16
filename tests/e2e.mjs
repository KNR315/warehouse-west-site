// Browser tests for the staged site (_site/), served under the GitHub Pages project path.
// FormSubmit is always mocked and every other off-site request is blocked, so no real request is ever sent.
// Run: npm test   (builds _site/ first). Set CHROME_PATH to use an installed Chrome instead of Playwright's.
import { chromium } from "playwright";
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
  await page.evaluate(() => { const o = new Option("Comedy night; afterparty"); $("#fType").append(o); $("#fType").value = o.value; });
  await page.click('[data-step="2"] [data-next]');
  await page.fill("#fName", "Test Person"); await page.fill("#fPhone", "314-555-0100"); await page.fill("#fEmail", "t@example.com");
  await page.fill("#fMsg", "Line one, with comma; and semicolon\nline two ✨ ünïcödé " + "x".repeat(80));
  await page.click("#send");
  await page.waitForSelector("#done:not([hidden])");
  ok(ctx.posts.length === 1, "exactly one (mocked) FormSubmit POST");
  const body = JSON.parse(ctx.posts[0] || "{}");
  ok(body.Website === "https://knr315.github.io/warehouse-west-site/" && body.Email === "t@example.com", "POST carries website link and contact");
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
  ok(unfolded.includes("Comedy night\\; afterparty"), "semicolon escaped in SUMMARY");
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

  /* ---------- service worker under the project path ---------- */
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
