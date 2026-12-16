# Warehouse West launch review

Reviewed the original launch commit `735883a36eeefa2880fec65a3101e0fbda06b0a6` and all 27 tracked files: the README, both HTML documents, inline CSS and JavaScript, header policy, robots rules, app manifest, favicon artwork, six raster icons/social assets, four venue images and ten local font files. The repository originally had one branch, one commit, no open pull requests and no Actions runs. The intended public URL returned HTTP 404 before these changes.

## Architecture

This is a buildless, single-document site with five hash-routed views: Home, Spaces, Events, Book and Info. Its data is configured in `CONFIG`, `SPACES`, `GROUPS` and `EVENTS`. Layouts switch between desktop navigation and a phone tab bar. The three-step booking form posts JSON to FormSubmit and offers a copy/email fallback. There is no server, database, authentication, payment processing or availability system in this repository. No credentials or customer records were found in the tracked source.

## Changes

| Finding | Resolution |
| --- | --- |
| No deployment configuration | Added a GitHub Pages workflow for validated `main` pushes and manual runs; pull requests only validate. |
| Entire source directory described as the live site | Added explicit public-file staging to exclude documentation, scripts and Git metadata. |
| 404 assets and home link targeted the account root | Set a project-relative base for nested missing URLs. |
| Relative social-preview image | Added absolute HTTPS canonical, Open Graph, Twitter and structured-data URLs. |
| Returning to step 3 could bypass an invalid date | Validate forward step navigation and revalidate the date at final submission. |
| Date threshold was frozen when the page loaded | Recompute today's minimum at validation time. |
| Phone validation accepted arbitrarily long digit strings | Require ten US digits with an optional leading 1. |
| Selecting a new space after a result kept the form hidden | Restore the form and hide stale result panels when starting another booking. |
| Programmatic repeated submissions could race | Guard pending submission and mark the form busy. |
| Failed fetch could leave its timeout pending | Always clear the timeout in `finally`. |
| Errors lacked programmatic field relationships | Add required contact fields, error descriptions, invalid-state attributes and focus on final validation failure. |
| Success text claimed verified inbox delivery | Describe submission acceptance and provide phone follow-up. |

## Verification

- Python/Node checks pass for HTML identifiers and field references, local assets, structured data, app manifest, absolute social image URLs and JavaScript syntax.
- The deployment staging script produces 26 public files and excludes source-control and documentation files.
- A local DOM smoke harness executed the complete application script with mocked browser APIs and a mocked FormSubmit endpoint. It passed all five views, four space selections, event filtering, rules switching, date/contact validation, step-navigation validation, submission success/failure, safe fallback rendering, result recovery, duplicate-submit prevention and request-timeout cleanup.
- Raster asset dimensions were inspected: social image 1200×630, touch icon 180×180, app icons 192×192 and 512×512. All referenced local assets are present.
- `git diff --check` passes.

The DOM harness does not verify visual layout, native browser date controls or clipboard behavior. A browser runtime could not be downloaded in that environment, so desktop/phone visual QA was unverified at launch; see the December 16 2026 upgrade below, which added real headless-browser tests. No live booking request was sent. FormSubmit activation and actual inbox receipt require the inbox owner's live test. Security response headers in `_headers` are supported by Netlify/Cloudflare Pages and are ignored by GitHub Pages.

## Hosting prerequisite

The Pages workflow requires **Settings → Pages → Source: GitHub Actions**. Creating commits does not enable that repository setting. If the deployment job reports a missing Pages site, enable the source and rerun the workflow. Only a successful deployment and HTTP response at the public URL establish that publication is complete.

## December 16 2026 upgrade

Branch `venue-upgrade` (PR #3, base `main` `2b789d3`), reviewed in four rounds. The FormSubmit endpoint and booking email are unchanged.

### Findings and fixes

| Finding | Resolution |
| --- | --- |
| No offline support; offline sends waited 12 s for a timeout | `sw.js` service worker (network-first pages, cache-first fonts/images); offline Send goes straight to the copy/email fallback and makes no request. |
| Unsent requests were lost on reload | Draft kept in `sessionStorage` for the tab only; cleared on send or reset; past dates and removed options are dropped on restore. |
| No way to keep the requested date | Tentative `.ics` hold after a successful send, clearly marked not confirmed. |
| Opening `404.html`, an image or `sw.js` replaced the offline home page | Only home navigations refresh the cached `index.html`; only same-origin basic responses are cached. |
| `.ics` lines were not RFC 5545 compliant and times shifted with the visitor's time zone | 75-octet folding without splitting UTF-8, CRLF, escaped text; St. Louis wall-clock times computed in UTC. |
| No browser tests; nothing stopped a broken deploy | Playwright tests (`tests/e2e.mjs`, `npm test`) run in the Pages workflow before the artifact upload; FormSubmit mocked, all other off-site requests blocked, clock and time zone fixed. |
| Old visitor caches were never cleared after edits | `VERSION` is a content hash of the precached files. |
| (Round 4) The content hash had to be updated by hand: any `index.html` edit failed CI and blocked deploys unless someone ran a Python command, which the owner cannot do from GitHub's web editor | `build-site.py` now stamps the correct `VERSION` into the published `_site/sw.js` on every build; `check-site.py` only notes a stale committed value; a browser test checks the published value matches the published files. |
| (Round 4) An `UPCOMING` entry with an impossible date such as `2027-02-30` was shown and produced invalid `Event` structured data | Dates must exist on the calendar; covered by the test fixture. |
| (Round 4) The "semicolon escaped" check flaked once in an earlier ad-hoc harness | Not reproducible: 17 consecutive runs of the current suite passed, 9 of them three at a time in parallel. The current suite already fixes the clock and serves the staged build with `no-cache`, which the earlier harness did not. The test now waits for the Book view, confirms the custom event type is selected and that the POST carries it, and compares the whole `SUMMARY` line, printing it on failure, so a recurrence would show whether the selection or the escaping is at fault. |
| No dated-event support | Optional `UPCOMING` list, empty by default; per-event `.ics` and schema.org `Event` data with CST/CDT offsets; past and malformed entries hidden; text escaped; `https://` links only. |
| FAQ had no structured data | `FAQPage` JSON-LD; `check-site.py` fails if it differs from the visible FAQ. |

### Verification

- `python3 scripts/check-site.py` and `python3 scripts/build-site.py` pass (27 public files staged; development files rejected).
- `npm test` with local headless Chrome: 48 checks, all passing on three consecutive runs after the round-4 changes. Covers booking, drafts, the calendar hold (CRLF, folding, St. Louis times from an Asia/Tokyo browser, DST, escaping), server-error and offline fallbacks, focus, the service worker under `/warehouse-west-site/` (scope, offline home page and images, cache not polluted by 404/image/`sw.js`), the published `VERSION`, and `UPCOMING` with a temporary fixture.
- GitHub Actions runs the same checks and browser tests on every pull request and on pushes to `main`; deployment needs them to pass. Round-3 commit `ac530f9` passed in CI; the round-4 result is recorded in PR #3.
- Simulated an `index.html` edit without updating `sw.js`: `check-site.py` passes with a note, and the staged `_site/sw.js` gets the new hash.

### Remaining limits

- No live booking request was sent. FormSubmit activation and inbox receipt still need the inbox owner's live test.
- `.ics` files were checked structurally, not imported into Apple Calendar or Google Calendar.
- Offline behaviour was tested in headless Chromium only, not Safari/iOS or Firefox; it has not yet been checked on the deployed site.
- Event structured data is added by JavaScript; search engines that do not run scripts will not see it. It was not run through Google's Rich Results Test.
- `_headers` still has no effect on GitHub Pages.
