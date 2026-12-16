"""Stage only public website files for deployment."""
import hashlib
import json
import re
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEST = ROOT / "_site"
if DEST.exists():
    shutil.rmtree(DEST)
DEST.mkdir()
for name in (
    "index.html", "404.html", "sw.js", ".nojekyll", "_headers", "robots.txt",
    "site.webmanifest", "favicon.ico", "favicon.svg", "apple-touch-icon.png",
    "icon-192.png", "icon-512.png", "og-image.jpg",
):
    shutil.copy2(ROOT / name, DEST / name)
for name in ("img", "fonts"):
    shutil.copytree(ROOT / name, DEST / name)
if (ROOT / "CNAME").exists():
    shutil.copy2(ROOT / "CNAME", DEST / "CNAME")
# Stamp the published sw.js with a hash of the precached files as staged, so every deploy that changes
# any of them gets a new cache name (and visitors' old caches are cleared), even if the committed
# VERSION was not updated (for example after an edit made in GitHub's web editor).
sw_path = DEST / "sw.js"
sw = sw_path.read_text()
precache = json.loads("[" + re.search(r"const PRECACHE = \[(.*?)\];", sw, re.S).group(1) + "]")
digest = hashlib.sha256()
for value in precache:
    if value != "./":
        digest.update(value.encode() + b"\0" + (DEST / value).read_bytes() + b"\0")
version = re.search(r'const VERSION = "([^"]+)";', sw)
assert version, "sw.js must define const VERSION"
sw_path.write_text(sw.replace(version.group(0), f'const VERSION = "ww-{digest.hexdigest()[:12]}";'))
# Development-only files must never be published.
for name in ("tests", "node_modules", "package.json", "package-lock.json", "scripts", "README.md", "AUDIT.md", ".github"):
    assert not (DEST / name).exists(), f"Development file staged for publishing: {name}"
print(f"Staged {sum(p.is_file() for p in DEST.rglob('*'))} public files in _site/")
