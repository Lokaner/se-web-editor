import os
import sys
import time

sys.stdout.reconfigure(encoding="utf-8", errors="replace")
sys.stderr.reconfigure(encoding="utf-8", errors="replace")

WS = r"C:\Users\😊😊😊\Documents\deepseek-harness\default-workspace\android"
sys.path.insert(0, WS)
import dl  # noqa: E402

DLDIR = os.path.join(WS, "downloads")
BASE = "https://mirrors.cloud.tencent.com/AndroidSDK/"
FILES = [
    ("platform-tools_r37.0.3-win.zip", 8188601),
    ("emulator-windows_x64-16982698.zip", 451667809),
    ("platform-35_r02.zip", 64273788),
    ("x86_64-35_r09.zip", 1738815903),
]

rc = 0
for name, size in FILES:
    dest = os.path.join(DLDIR, name)
    if os.path.exists(dest) and os.path.getsize(dest) == size:
        print(f"SKIP {name} already complete ({size})", flush=True)
        continue
    print(f"=== {name} ({size/1048576:.1f} MB) ===", flush=True)
    t0 = time.time()
    r = dl.download(BASE + name, dest)
    if r != 0:
        print(f"FAILED {name}", flush=True)
        rc = 1
        continue
    got = os.path.getsize(dest)
    print(f"OK {name} {got} bytes in {time.time()-t0:.0f}s ({got/1048576/max(time.time()-t0,1):.2f} MB/s)", flush=True)
    if got != size:
        print(f"SIZE MISMATCH {name}: {got} != {size}", flush=True)
        rc = 1

print("ALL DONE rc=", rc, flush=True)
sys.exit(rc)
