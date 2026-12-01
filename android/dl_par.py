import os
import sys
import threading
import time
import urllib.request

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                    "(KHTML, like Gecko) Chrome/131.0 Safari/537.36"}
THREADS = 16
CHUNK = 4 * 1024 * 1024


def remote_size(url):
    req = urllib.request.Request(url, headers=dict(UA, Range="bytes=0-0"))
    with urllib.request.urlopen(req, timeout=30) as r:
        cr = r.headers.get("Content-Range") or ""
        if "/" in cr:
            return int(cr.split("/")[-1])
        return int(r.headers.get("Content-Length") or 0)


def download(url, dest, threads=THREADS):
    size = remote_size(url)
    if size <= 0:
        print("cannot determine size", flush=True)
        return 1
    parts = dest + ".parts"
    os.makedirs(parts, exist_ok=True)
    nchunks = (size + CHUNK - 1) // CHUNK
    total_mb = size / 1048576
    print(f"{os.path.basename(dest)}: {total_mb:.1f} MB, {nchunks} chunks of {CHUNK//1048576} MB, {threads} threads", flush=True)

    lock = threading.Lock()
    nxt = [0]
    done = [0]
    failed = []
    t_start = time.time()
    last_report = [time.time()]

    def chunk_path(i):
        return os.path.join(parts, f"{i:05d}.bin")

    def next_index():
        with lock:
            while nxt[0] < nchunks:
                i = nxt[0]
                nxt[0] += 1
                cp = chunk_path(i)
                if os.path.exists(cp) and os.path.getsize(cp) == min(CHUNK, size - i * CHUNK):
                    continue
                return i
            return None

    def worker():
        while True:
            i = next_index()
            if i is None:
                return
            start = i * CHUNK
            end = min(start + CHUNK, size) - 1
            want = end - start + 1
            cp = chunk_path(i)
            for attempt in range(1, 7):
                try:
                    req = urllib.request.Request(url, headers=dict(UA, Range=f"bytes={start}-{end}"))
                    with urllib.request.urlopen(req, timeout=45) as r:
                        data = r.read()
                    if len(data) != want:
                        raise IOError(f"short read {len(data)}/{want}")
                    tmp = cp + ".tmp"
                    with open(tmp, "wb") as f:
                        f.write(data)
                    os.replace(tmp, cp)
                    break
                except Exception as e:  # noqa: BLE001
                    if attempt == 6:
                        with lock:
                            failed.append((i, str(e)[:60]))
                        return
                    time.sleep(0.5 * attempt)
            with lock:
                done[0] += 1
                now = time.time()
                if now - last_report[0] > 15:
                    last_report[0] = now
                    got = done[0] * CHUNK / 1048576
                    el = now - t_start
                    print(f"  {done[0]}/{nchunks} chunks  ~{min(got,total_mb):.0f}/{total_mb:.0f} MB  {min(got,total_mb)/el:.2f} MB/s", flush=True)

    ths = [threading.Thread(target=worker) for _ in range(threads)]
    for t in ths:
        t.start()
    for t in ths:
        t.join()

    if failed:
        print("FAILED chunks:", failed[:5], "count", len(failed), flush=True)
        return 1

    print("assembling...", flush=True)
    tmp = dest + ".assembling"
    with open(tmp, "wb") as out:
        for i in range(nchunks):
            with open(chunk_path(i), "rb") as f:
                while True:
                    b = f.read(8 * 1024 * 1024)
                    if not b:
                        break
                    out.write(b)
    os.replace(tmp, dest)
    for i in range(nchunks):
        os.remove(chunk_path(i))
    os.rmdir(parts)
    got = os.path.getsize(dest)
    el = time.time() - t_start
    print(f"DONE {dest} {got/1048576:.1f} MB in {el:.0f}s ({got/1048576/el:.2f} MB/s) size_ok={got==size}", flush=True)
    return 0 if got == size else 1


if __name__ == "__main__":
    sys.exit(download(sys.argv[1], sys.argv[2]))
