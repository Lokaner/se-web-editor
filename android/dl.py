#!/usr/bin/env python
"""Resumable downloader that uses OpenSSL (urllib) instead of Schannel."""
import os
import sys
import time
import urllib.request

try:  # console is GBK on this machine and paths contain emoji
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

UA = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0 Safari/537.36"
}


def human(n):
    for unit in ("B", "KB", "MB", "GB"):
        if n < 1024:
            return f"{n:.1f}{unit}"
        n /= 1024
    return f"{n:.1f}TB"


def download(url, dest, retries=4):
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    part = dest + ".part"
    for attempt in range(1, retries + 1):
        have = os.path.getsize(part) if os.path.exists(part) else 0
        headers = dict(UA)
        if have:
            headers["Range"] = f"bytes={have}-"
        try:
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=30) as r:
                total = int(r.headers.get("Content-Length") or 0) + have
                mode = "ab" if (have and r.status == 206) else "wb"
                if mode == "wb":
                    have = 0
                    total = int(r.headers.get("Content-Length") or 0)
                print(f"[{time.strftime('%H:%M:%S')}] attempt {attempt} {r.status} "
                      f"total={human(total)} start={human(have)}", flush=True)
                last = time.time()
                with open(part, mode) as f:
                    while True:
                        chunk = r.read(1024 * 512)
                        if not chunk:
                            break
                        f.write(chunk)
                        have += len(chunk)
                        if time.time() - last > 3:
                            last = time.time()
                            pct = (have / total * 100) if total else 0
                            print(f"  {human(have)} / {human(total)} ({pct:.1f}%)", flush=True)
            if total and have < total:
                print(f"incomplete: {have}/{total}, retrying", flush=True)
                continue
            os.replace(part, dest)
            print(f"DONE {dest} {human(os.path.getsize(dest))}", flush=True)
            return 0
        except Exception as e:  # noqa: BLE001
            print(f"attempt {attempt} failed: {type(e).__name__}: {e}", flush=True)
            time.sleep(2 * attempt)
    print("FAILED", flush=True)
    return 1


if __name__ == "__main__":
    sys.exit(download(sys.argv[1], sys.argv[2]))
