"""Minimal stdlib HTTP helper (zero third-party dependency required)."""

from __future__ import annotations
import json
import ssl
import urllib.request
from typing import Any


def http_get_bytes(url: str, headers: dict[str, str] | None = None, timeout: int = 15) -> bytes:
    req = urllib.request.Request(url, headers=headers or {})
    ctx = ssl.create_default_context()
    with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
        return resp.read()


def http_get_json(url: str, headers: dict[str, str] | None = None, timeout: int = 15) -> Any:
    raw = http_get_bytes(url, headers=headers, timeout=timeout)
    return json.loads(raw.decode("utf-8"))
