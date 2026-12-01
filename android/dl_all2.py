import os
import sys

sys.stdout.reconfigure(encoding="utf-8", errors="replace")
WS = r"C:\Users\😊😊😊\Documents\deepseek-harness\default-workspace\android"
sys.path.insert(0, WS)
import dl_par  # noqa: E402

DLDIR = os.path.join(WS, "downloads")
BASE = "https://mirrors.cloud.tencent.com/AndroidSDK/"
FILES = [
    ("emulator-windows_x64-16982698.zip", BASE + "emulator-windows_x64-16982698.zip", 451667809),
    ("platform-35_r02.zip", BASE + "platform-35_r02.zip", 64273788),
    ("x86_64-35_r09.zip", BASE + "sys-img/google_apis/x86_64-35_r09.zip", 1738815903),
]

rc = 0
for name, url, size in FILES:
    dest = os.path.join(DLDIR, name)
    stale = dest + ".part"
    if os.path.exists(stale):
        os.remove(stale)
    if os.path.exists(dest) and os.path.getsize(dest) == size:
        print(f"SKIP {name} complete", flush=True)
        continue
    print(f"=== {name} ===", flush=True)
    r = dl_par.download(url, dest)
    if r != 0:
        rc = 1
        print(f"FAILED {name}", flush=True)
    got = os.path.getsize(dest) if os.path.exists(dest) else -1
    if got != size:
        print(f"SIZE MISMATCH {name}: {got} != {size}", flush=True)
        rc = 1

print("ALL DONE rc=", rc, flush=True)
sys.exit(rc)
