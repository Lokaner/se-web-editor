import os
import shutil
import sys
import time
import zipfile

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

WS = r"C:\Users\😊😊😊\Documents\deepseek-harness\default-workspace\android"
DL = os.path.join(WS, "downloads")
SDK = r"D:\Android\Sdk"

JOBS = [
    # (zip name, extraction root, expected top-level dirs, final check path)
    ("platform-tools_r37.0.3-win.zip", SDK, ["platform-tools"], os.path.join(SDK, "platform-tools", "adb.exe")),
    ("emulator-windows_x64-16982698.zip", SDK, ["emulator"], os.path.join(SDK, "emulator", "emulator.exe")),
    ("platform-35_r02.zip", os.path.join(SDK, "platforms"), ["android-35"], os.path.join(SDK, "platforms", "android-35", "android.jar")),
    ("x86_64-35_r09.zip", os.path.join(SDK, "system-images", "android-35", "google_apis"), ["x86_64"], os.path.join(SDK, "system-images", "android-35", "google_apis", "x86_64", "source.properties")),
]


def top_level(zf):
    tops = set()
    for n in zf.namelist():
        tops.add(n.split("/")[0])
    return tops


rc = 0
for name, root, expected_tops, final in JOBS:
    zpath = os.path.join(DL, name)
    print(f"=== {name} -> {root} ===", flush=True)
    if not os.path.exists(zpath):
        print("  MISSING ZIP", flush=True)
        rc = 1
        continue
    try:
        with zipfile.ZipFile(zpath) as zf:
            bad = zf.testzip()
            if bad is not None:
                print("  CORRUPT, first bad entry:", bad, flush=True)
                rc = 1
                continue
            tops = top_level(zf)
            print("  top-level entries:", sorted(tops)[:6], "count:", len(zf.namelist()), flush=True)
            if not set(expected_tops).issubset(tops):
                print("  WARNING unexpected layout", flush=True)
            # remove target top-level dirs first
            for t in expected_tops:
                dst = os.path.join(root, t)
                if os.path.isdir(dst):
                    shutil.rmtree(dst, ignore_errors=True)
            os.makedirs(root, exist_ok=True)
            t0 = time.time()
            zf.extractall(root)
            print(f"  extracted in {time.time()-t0:.0f}s", flush=True)
    except Exception as e:  # noqa: BLE001
        print("  EXTRACT FAILED:", type(e).__name__, e, flush=True)
        rc = 1
        continue
    print("  check", final, "->", os.path.exists(final), flush=True)
    if not os.path.exists(final):
        rc = 1

print("EXTRACT DONE rc=", rc, flush=True)
sys.exit(rc)
