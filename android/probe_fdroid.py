import sys, os, json, zipfile, urllib.request
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
WS = r"C:\Users\😊😊😊\Documents\deepseek-harness\default-workspace\android"
sys.path.insert(0, WS)
import dl_par
dest = os.path.join(WS, "downloads", "fdroid-index-v1.jar")
if not (os.path.exists(dest) and os.path.getsize(dest) == 18322150):
    print(dl_par.download("https://mirrors.tuna.tsinghua.edu.cn/fdroid/repo/index-v1.jar", dest), flush=True)
with zipfile.ZipFile(dest) as z:
    names = z.namelist()
    print("entries:", names, flush=True)
    data = json.loads(z.read("index-v1.json").decode("utf-8"))
pkgs = data.get("packages", {})
e = pkgs.get("org.fdroid.fdroid")
if e:
    vers = e["versions"]
    print("versions:", len(vers), flush=True)
    for v in vers[-3:]:
        print(" ", v.get("versionName"), v.get("versionCode"), v.get("apkName"), v.get("size"), flush=True)
else:
    print("org.fdroid.fdroid not found; sample keys:", list(pkgs)[:5], flush=True)
