"""Validate the buildless site with Python and Node standard libraries."""
import hashlib
import html
import json
import re
import subprocess
import sys
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parents[1]


def asset(value):
    value = value.strip().strip("\"'")
    if not value or value.startswith("#") or urlparse(value).scheme:
        return
    assert not value.startswith("/"), f"Root-relative asset breaks project hosting: {value}"
    path = ROOT / value.split("?")[0].split("#")[0]
    assert path.is_file(), f"Missing asset: {value}"


class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids, self.references, self.labels = set(), [], []
        self.mode, self.buffer, self.script_type = None, "", None
        self.structured = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if "id" in attrs:
            assert attrs["id"] not in self.ids, f"Duplicate ID: {attrs['id']}"
            self.ids.add(attrs["id"])
        if tag == "label" and "for" in attrs:
            self.labels.append(attrs["for"])
        self.references.extend(attrs.get("aria-describedby", "").split())
        if "src" in attrs:
            asset(attrs["src"])
        if tag == "link" and "href" in attrs:
            asset(attrs["href"])
        if tag in {"script", "style"}:
            self.mode, self.buffer, self.script_type = tag, "", attrs.get("type")

    def handle_data(self, data):
        if self.mode:
            self.buffer += data

    def handle_endtag(self, tag):
        if tag != self.mode:
            return
        if tag == "script":
            if self.script_type == "application/ld+json":
                data = json.loads(self.buffer)
                assert data["@type"] in {"EventVenue", "FAQPage"}, f"Unexpected structured data: {data['@type']}"
                self.structured.append(data)
            else:
                subprocess.run(["node", "--check"], input=self.buffer, text=True, check=True)
        else:
            for value in re.findall(r"url\(([^)]+)\)", self.buffer):
                asset(value)
        self.mode = None


for name in ("index.html", "404.html"):
    page = Page()
    source = (ROOT / name).read_text()
    page.feed(source)
    assert set(page.references + page.labels) <= page.ids, f"Broken field reference in {name}"
    assert '<html lang="en"' in source
index = (ROOT / "index.html").read_text()
for value in re.findall(r'img:\s*"([^"]+)"', index):
    asset(value)
for value in re.findall(r'<meta[^>]+(?:property="og:image"|name="twitter:image")[^>]+content="([^"]+)"', index):
    assert value.startswith("https://"), "Social previews need absolute HTTPS image URLs"
manifest = json.loads((ROOT / "site.webmanifest").read_text())
assert manifest["start_url"] == "./"
for icon in manifest["icons"]:
    asset(icon["src"])
assert (ROOT / ".nojekyll").exists()

# FAQ structured data must say exactly what the visible FAQ says.
page = Page()
page.feed(index)
faq_ld = [d for d in page.structured if d["@type"] == "FAQPage"]
assert len(faq_ld) == 1, "Expected one FAQPage block"
panel = re.search(r'<div class="acc" data-panel="faq">(.*?)</div>', index, re.S).group(1)
visible = [(html.unescape(q), html.unescape(a)) for q, a in re.findall(r"<summary>(.*?)</summary><p>(.*?)</p>", panel)]
marked = [(q["name"], q["acceptedAnswer"]["text"]) for q in faq_ld[0]["mainEntity"]]
assert visible == marked, "FAQPage structured data is out of sync with the visible FAQ"

# Service worker: valid JavaScript, every precached file exists and gets published.
sw = (ROOT / "sw.js").read_text()
subprocess.run(["node", "--check", str(ROOT / "sw.js")], check=True)
precache = json.loads("[" + re.search(r"const PRECACHE = \[(.*?)\];", sw, re.S).group(1) + "]")
for value in precache:
    if value != "./":
        asset(value)
assert 'register("sw.js")' in index, "index.html must register sw.js"

# The cache name is a hash of the precached files. build-site.py stamps the correct value into the
# published _site/sw.js on every build, so a stale committed VERSION never blocks or breaks a deploy.
# `python3 scripts/check-site.py --update-sw` also rewrites the committed copy (optional, keeps it tidy).
digest = hashlib.sha256()
for value in precache:
    if value != "./":
        digest.update(value.encode() + b"\0" + (ROOT / value).read_bytes() + b"\0")
expected = "ww-" + digest.hexdigest()[:12]
version = re.search(r'const VERSION = "([^"]+)";', sw)
assert version, "sw.js must define const VERSION"
if version.group(1) != expected:
    if "--update-sw" in sys.argv:
        (ROOT / "sw.js").write_text(sw.replace(version.group(0), f'const VERSION = "{expected}";'))
        print(f"Updated sw.js VERSION {version.group(1)} -> {expected}")
    else:
        print(f"Note: committed sw.js VERSION is {version.group(1)}; build-site.py publishes {expected}. "
              "Optional: python3 scripts/check-site.py --update-sw")
build = (ROOT / "scripts" / "build-site.py").read_text()
assert '"sw.js"' in build and "const VERSION" in build, "build-site.py must stage sw.js and stamp its VERSION"
print("PASS: HTML references, assets, metadata, manifest, FAQ structured data, service worker and JavaScript syntax")
