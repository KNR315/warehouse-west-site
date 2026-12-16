# Warehouse West Event Collective

Static venue website for Warehouse West, 1397 Hamilton Ave, St. Louis. HTML, CSS and JavaScript live in `index.html`; images, fonts and app icons are self-hosted. No framework, database or package installation is required.

**Live website:** [WarehouseWest — Official Event Collective Website](https://knr315.github.io/warehouse-west-site/)

**Unique site address:** `https://knr315.github.io/warehouse-west-site/`. This project-specific GitHub Pages URL is the current public address. A standalone custom domain requires domain ownership and DNS configuration before it can replace this address.

## Publish on GitHub Pages

1. Open [Settings → Pages](https://github.com/KNR315/warehouse-west-site/settings/pages).
2. Under **Build and deployment**, set **Source** to **GitHub Actions**.
3. Open [Actions → WarehouseWest — Validate and publish](https://github.com/KNR315/warehouse-west-site/actions/workflows/pages.yml), select **Run workflow**, and run it on `main`. Future pushes to `main` validate and publish automatically. Pull requests validate without deploying.
4. Confirm both `validate` and `deploy` are green, then open the publication URL.

The workflow checks HTML field references, local assets, metadata, the app manifest and JavaScript syntax, then runs the browser tests (below). Any failure stops the run before the Pages artifact is uploaded, so a broken site is never deployed. It stages an explicit list of public site files in `_site/`; README files, scripts, tests, `package.json`/`node_modules` and Git metadata are excluded (`build-site.py` fails if any of them end up in `_site/`). If `Configure Pages` reports that the site is missing, complete step 2 and rerun the failed workflow.

## Local checks and preview

Requires Python 3 and Node.js for checks; serving the website only requires Python 3.

```sh
python3 scripts/check-site.py
python3 scripts/build-site.py
python3 -m http.server 8000 --directory _site
```

Open `http://localhost:8000/`. Check Home, Spaces, Events, Book and Info at desktop and phone widths. The 404 page's base path targets the GitHub project URL; test its links there after publication.

## Browser tests

`tests/e2e.mjs` drives headless Chromium through the staged `_site/`, served under `/warehouse-west-site/` like GitHub Pages. It covers the booking flow, drafts, the calendar hold, the failure and offline fallbacks, focus handling and the service worker. FormSubmit is always mocked and every other off-site request is blocked, so tests never send a real request. The clock is fixed to Dec 16, 2026 and the browser runs in the Asia/Tokyo time zone, which checks that St. Louis times don't shift for out-of-town visitors.

```sh
npm ci
npx playwright install chromium   # or set CHROME_PATH to an installed Chrome
npm test                          # rebuilds _site/, then runs the tests
```

Node.js and Playwright are only needed for testing; the site itself still has no build step or runtime dependencies.

## Edit venue details

**Venue phone:** 314-276-2959 (call or text). Keep `CONFIG.phone`, structured-data `telephone`, and the JavaScript-disabled fallback in `index.html` aligned with this number.

Find `SITE SETTINGS` near the bottom of `index.html`. `SPACES` contains rates, descriptions and features. `CONFIG` contains the booking inbox, delivery endpoint, phone and Instagram. Update both `bookingEmail` and `endpoint` when changing the inbox. Keep head metadata, structured data, visible address and FAQ text consistent with changed venue details.

## Upcoming dated events

`UPCOMING` in `SITE SETTINGS` is empty by default, and nothing extra shows on the site while it is. Add an entry only once a date is confirmed:

```js
const UPCOMING = [
  { name:"Comedy Night", date:"2027-02-14", start:"20:00", end:"23:00", space:"stage", desc:"Doors at 7:30.", url:"https://example.com/tickets" }
];
```

`date` is `YYYY-MM-DD` and times are 24-hour `HH:MM` in St. Louis time. `end` (default: 3 hours after the start; an end before the start means after midnight), `space` (a `SPACES` id), `desc` and `url` (`https://` links only) are optional. When at least one entry is today or later, the Events tab shows an **Upcoming** list with an **Add to calendar** `.ics` download per event, and the page adds schema.org `Event` structured data for each one. Entries whose date has passed (St. Louis date) are hidden automatically; malformed entries are skipped with a console warning. Editing `UPCOMING` changes `index.html`, so run `python3 scripts/check-site.py --update-sw` afterwards. The browser tests exercise this with a temporary fixture injected at test time; the committed list stays empty.

## Booking delivery

The three-step form sends requests to **Warehousewest@icloud.com** through **FormSubmit**. Each notification includes a **Website** field with the official live URL (`CONFIG.siteUrl`); the copy/email fallback includes the same link. Contact fields and date are validated before sending. If sending fails or times out, the request remains available on the page to copy or open in an email app. Navigation to another space restores the form after a submission result.

The inbox owner must click FormSubmit's one-time **Activate Form** email on the first live submission. A successful API response means the service accepted the request; it does not prove the email arrived. Confirm activation and receipt with a real booking test before relying on delivery. Automated verification must mock the endpoint and never send customer or test data to the live inbox.

Booking requests are not stored in this repository or a site database. FormSubmit processes the submitted contact details. The form is an inquiry, not a reservation or payment. There is no live availability calendar, admin dashboard or payment backend.

## Offline support, drafts and calendar holds

- `sw.js` caches the site so it opens without a connection. Pages are fetched fresh first (edits appear right away); fonts and images come from the cache. `check-site.py` confirms every precached file exists and is staged.
- **Service worker version guard.** `VERSION` in `sw.js` is a hash of the precached files (`ww-` + the first 12 hex digits of SHA-256 over each file's path and bytes, in `PRECACHE` order). Visitors' old caches are cleared only when `VERSION` changes, so `check-site.py`, and therefore the deploy workflow, fails when any precached file (including `index.html`) changed without a matching `VERSION`. After editing those files, run `python3 scripts/check-site.py --update-sw` to rewrite `VERSION`, and commit `sw.js` with the change. `.gitattributes` keeps LF line endings so the hash is the same on every OS.
- An unsent booking request survives a reload in the same tab (`sessionStorage`, cleared after sending or starting over). Nothing is kept after the tab closes.
- If the visitor is offline when they press Send, the page skips the network and opens the copy/email fallback with an offline note.
- After a successful send, **Hold the date in my calendar** downloads a `.ics` entry marked TENTATIVE (3-hour placeholder in St. Louis time). It says the date is confirmed only when the venue replies.
- FAQ structured data (`FAQPage`) sits in the page head. `check-site.py` fails if it drifts from the visible FAQ, so edit both together.

## Other hosts and custom domains

Netlify and Cloudflare Pages can serve `_site/` without a framework build. Run `python3 scripts/build-site.py` as the build command and use `_site` as the publish directory. `_headers` adds security and caching headers on those hosts; GitHub Pages ignores it.

Before changing the public hostname or path, update `CONFIG.siteUrl` (the booking email link), canonical, `og:url`, social image URLs and structured data in `index.html`, plus the `<base>` path in `404.html` (use `/` for a root-domain deployment). For a GitHub Pages custom domain, configure the domain in Pages settings, follow GitHub's DNS instructions and add `CNAME` to the repository root. The staging script includes it when present.

See [AUDIT.md](AUDIT.md) for the launch review and verification limits.
