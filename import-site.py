#!/usr/bin/env python3
"""Import the verified static game into this repository; never runs Git commands.

Four download workers, an initial attempt plus three retries per file, and strict
size/SHA-256 verification. A nonzero exit must prevent later commit/deploy steps.
No target files are replaced until every pending download has been verified.
"""
from __future__ import annotations

import concurrent.futures
import hashlib
import json
import os
import pathlib
import re
import sys
import tempfile
import time
import urllib.parse
import urllib.request

SOURCE_ORIGIN = "https://amaurot-eternal-night-1211.ericxia911.chatgpt.site/"
WORKERS = 4
RETRIES = 3
CHUNK_BYTES = 1024 * 1024
REPOSITORY_ROOT = pathlib.Path(__file__).resolve().parent
PROTECTED_ROOTS = {".git", ".github", "scripts", "import-site.py", "import-manifest.json", "README.md", "COPY-VERIFICATION.json", ".nojekyll", "_headers"}


def safe_path(root: pathlib.Path, name: str) -> pathlib.Path:
    if not isinstance(name, str) or not name or "\\" in name or ":" in name or any(ord(c) < 32 for c in name):
        raise ValueError(f"Unsafe relative path: {name!r}")
    parts = name.split("/")
    if any(part in ("", ".", "..") or part.startswith(".") or part.endswith((".", " ")) for part in parts):
        raise ValueError(f"Unsafe relative path: {name!r}")
    if parts[0] in PROTECTED_ROOTS:
        raise ValueError(f"Protected repository path: {name}")
    target = root.joinpath(*parts)
    # Refuse parent symlinks as well as final-file symlinks before resolving them.
    check = root
    for part in parts:
        check = check / part
        if check.is_symlink():
            raise ValueError(f"Symlink path is forbidden: {name}")
    resolved = target.resolve()
    if root.resolve() not in resolved.parents:
        raise ValueError(f"Path escaped repository root: {name}")
    return target


def digest(file: pathlib.Path) -> str:
    result = hashlib.sha256()
    with file.open("rb") as stream:
        for block in iter(lambda: stream.read(CHUNK_BYTES), b""):
            result.update(block)
    return result.hexdigest()


def matches(file: pathlib.Path, entry: dict) -> bool:
    return file.is_file() and file.stat().st_size == entry["bytes"] and digest(file) == entry["sha256"]


def load_manifest(root: pathlib.Path) -> list[dict]:
    document = json.loads((root / "import-manifest.json").read_text(encoding="utf-8"))
    if document.get("formatVersion") != 1 or document.get("sourceOrigin") != SOURCE_ORIGIN:
        raise ValueError("Unsupported manifest format or unexpected source origin")
    entries = document.get("files")
    if not isinstance(entries, list) or not entries:
        raise ValueError("Manifest has no files")
    seen = set()
    for entry in entries:
        if not isinstance(entry, dict):
            raise ValueError("Invalid manifest entry")
        name = entry.get("path")
        safe_path(root, name)
        if name.casefold() in seen:
            raise ValueError(f"Duplicate/case-conflicting path: {name}")
        seen.add(name.casefold())
        if type(entry.get("bytes")) is not int or entry["bytes"] < 0:
            raise ValueError(f"Invalid byte count: {name}")
        if not isinstance(entry.get("sha256"), str) or not re.fullmatch(r"[0-9a-f]{64}", entry["sha256"]):
            raise ValueError(f"Invalid SHA-256: {name}")
    if document.get("fileCount") != len(entries) or document.get("totalBytes") != sum(entry["bytes"] for entry in entries):
        raise ValueError("Manifest totals do not match its entries")
    return entries


def download(entry: dict, staging_root: pathlib.Path) -> pathlib.Path:
    target = safe_path(staging_root, entry["path"])
    target.parent.mkdir(parents=True, exist_ok=True)
    url = SOURCE_ORIGIN + urllib.parse.quote(entry["path"], safe="/")
    for attempt in range(RETRIES + 1):
        try:
            request = urllib.request.Request(url, headers={"User-Agent": "Amaurot-Pages-Importer/1", "Accept-Encoding": "identity"})
            checksum = hashlib.sha256()
            received = 0
            with urllib.request.urlopen(request, timeout=90) as response:
                if response.status != 200:
                    raise ValueError(f"Unexpected HTTP status {response.status}")
                if urllib.parse.urlsplit(response.url).scheme != "https":
                    raise ValueError("Source redirected to an insecure URL")
                length = response.headers.get("Content-Length")
                if length is not None and int(length) != entry["bytes"]:
                    raise ValueError(f"Content-Length mismatch: expected {entry['bytes']}, received {length}")
                with target.open("wb") as output:
                    while True:
                        block = response.read(CHUNK_BYTES)
                        if not block:
                            break
                        received += len(block)
                        if received > entry["bytes"]:
                            raise ValueError("Downloaded data exceeds expected size")
                        checksum.update(block)
                        output.write(block)
            if received != entry["bytes"] or checksum.hexdigest() != entry["sha256"]:
                raise ValueError(f"Size/SHA-256 mismatch ({received} bytes)")
            if not matches(target, entry):
                raise ValueError("Saved file failed verification")
            return target
        except Exception as error:
            # This file is under our new staging directory and never a live asset.
            if target.exists():
                target.unlink()
            if attempt == RETRIES:
                raise RuntimeError(f"Failed after {RETRIES + 1} attempts: {entry['path']}: {error}") from error
            print(f"Retry {attempt + 1}/{RETRIES}: {entry['path']}: {error}", file=sys.stderr, flush=True)
            time.sleep(2 ** attempt)
    raise AssertionError("Unreachable")


def main() -> int:
    root = REPOSITORY_ROOT
    entries = load_manifest(root)
    pending = [entry for entry in entries if not matches(safe_path(root, entry["path"]), entry)]
    skipped = len(entries) - len(pending)
    print(f"Manifest verified: {len(entries)} files; {skipped} already match; {len(pending)} to download", flush=True)
    failures = []
    # Same-filesystem staging permits atomic replacements after all downloads pass.
    with tempfile.TemporaryDirectory(prefix=".site-import-stage-", dir=root) as stage_name:
        stage = pathlib.Path(stage_name).resolve()
        if root.resolve() not in stage.parents:
            raise ValueError("Staging directory escaped repository root")
        with concurrent.futures.ThreadPoolExecutor(max_workers=WORKERS) as pool:
            futures = {pool.submit(download, entry, stage): entry for entry in pending}
            completed = 0
            for future in concurrent.futures.as_completed(futures):
                try:
                    future.result()
                    completed += 1
                    if completed % 20 == 0 or completed == len(pending):
                        print(f"Downloaded and SHA-256 verified: {completed}/{len(pending)}", flush=True)
                except Exception as error:
                    failures.append(str(error))
                    print(str(error), file=sys.stderr, flush=True)
        if failures:
            print(f"Import failed: {len(failures)} files. No staged assets were installed; do not commit or deploy.", file=sys.stderr)
            return 1
        for entry in pending:
            target = safe_path(root, entry["path"])
            target.parent.mkdir(parents=True, exist_ok=True)
            safe_path(root, entry["path"])
            os.replace(safe_path(stage, entry["path"]), target)
        # Recheck the complete repository asset set before reporting success.
        for entry in entries:
            if not matches(safe_path(root, entry["path"]), entry):
                raise ValueError(f"Final repository verification failed: {entry['path']}")
    print(json.dumps({"success": True, "verifiedFiles": len(entries), "downloaded": len(pending), "skipped": skipped,
                      "verifiedBytes": sum(entry["bytes"] for entry in entries)}, ensure_ascii=False), flush=True)
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as error:
        print(f"Import failed: {error}. Do not commit or deploy.", file=sys.stderr)
        raise SystemExit(1)
