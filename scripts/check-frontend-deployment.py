#!/usr/bin/env python3
"""Verify that a deployed frontend page and its JavaScript/CSS assets are served."""

import sys
import time
from html.parser import HTMLParser
from urllib.error import HTTPError, URLError
from urllib.parse import urljoin, urlsplit
from urllib.request import Request, urlopen


ATTEMPTS = 5
RETRY_SECONDS = 10
TIMEOUT_SECONDS = 15
JAVASCRIPT_TYPES = {
    "application/ecmascript",
    "application/javascript",
    "application/x-javascript",
    "text/ecmascript",
    "text/javascript",
}


class AssetParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.scripts = []
        self.stylesheets = []

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        if tag.lower() == "script" and values.get("src"):
            self.scripts.append(values["src"])
        if tag.lower() == "link" and "stylesheet" in values.get("rel", "").lower().split():
            if values.get("href"):
                self.stylesheets.append(values["href"])


def request(url, include_body=True):
    req = Request(url, headers={"User-Agent": "aura-vault-deployment-check"})
    with urlopen(req, timeout=TIMEOUT_SECONDS) as response:
        body = response.read() if include_body else response.read(1)
        return response.headers.get_content_type().lower(), body


def safe_path(url):
    parsed = urlsplit(url)
    if parsed.scheme and parsed.scheme not in {"http", "https"}:
        return "<unsupported-asset>"
    return parsed.path or "/"


def verify_asset(base_url, source, allowed_types):
    asset_url = urljoin(base_url, source)
    if urlsplit(asset_url).scheme not in {"http", "https"}:
        return False, safe_path(asset_url), "unsupported asset URL scheme"
    content_type, _ = request(asset_url, include_body=False)
    if content_type not in allowed_types:
        return False, safe_path(asset_url), f"unexpected content type: {content_type}"
    return True, safe_path(asset_url), ""


def check_page(page_url):
    content_type, body = request(page_url)
    if content_type != "text/html":
        return False, safe_path(page_url), f"unexpected content type: {content_type}"

    parser = AssetParser()
    parser.feed(body.decode("utf-8", errors="replace"))
    if not parser.scripts:
        return False, safe_path(page_url), "no script reference found"
    if not parser.stylesheets:
        return False, safe_path(page_url), "no stylesheet reference found"

    for source, allowed, label in (
        (parser.scripts[0], JAVASCRIPT_TYPES, "script"),
        (parser.stylesheets[0], {"text/css"}, "stylesheet"),
    ):
        try:
            ok, path, reason = verify_asset(page_url, source, allowed)
        except (HTTPError, URLError, TimeoutError, OSError):
            return False, safe_path(urljoin(page_url, source)), f"{label} request failed"
        if not ok:
            return False, path, reason
    return True, "", ""


def main():
    if len(sys.argv) != 3:
        print("Usage: check-frontend-deployment.py <deployment-url> <revision>", file=sys.stderr)
        return 2
    page_url, revision = sys.argv[1:]
    if urlsplit(page_url).scheme != "https":
        print("Deployment URL must use HTTPS.", file=sys.stderr)
        return 2

    print(f"Checking deployed frontend revision {revision}")
    last_path = safe_path(page_url)
    last_reason = "page request failed"
    for attempt in range(1, ATTEMPTS + 1):
        try:
            ok, path, reason = check_page(page_url)
        except (HTTPError, URLError, TimeoutError, OSError):
            ok, path, reason = False, safe_path(page_url), "page request failed"
        if ok:
            print(f"Frontend revision {revision} is serving its page, script, and stylesheet.")
            return 0
        last_path, last_reason = path, reason
        if attempt < ATTEMPTS:
            print(f"Probe {attempt}/{ATTEMPTS} failed for {last_path}; retrying.")
            time.sleep(RETRY_SECONDS)

    print(
        f"Frontend revision {revision} failed after {ATTEMPTS} attempts; "
        f"asset path: {last_path}; reason: {last_reason}",
        file=sys.stderr,
    )
    return 1


if __name__ == "__main__":
    sys.exit(main())
