# run as root: count each value of /dev/shm/needles (one per line) on every raw disk, deleted files included
set -eu
sync; echo 3 > /proc/sys/vm/drop_caches
python3 - $(lsblk -dnpo NAME,TYPE | awk '$2=="disk"{print $1}') <<'PY'
import sys, time
needles = [n for n in open("/dev/shm/needles", "rb").read().split(b"\n") if n]
keep = max(map(len, needles)) - 1
for disk in sys.argv[1:]:
    counts, tail, read, began = [0] * len(needles), b"", 0, time.time()
    with open(disk, "rb", buffering=0) as f:
        while chunk := f.read(1 << 25):
            read += len(chunk)
            data = tail + chunk
            for i, n in enumerate(needles):
                counts[i] += data.count(n)
            tail = data[-keep:]
    print("raw", disk, f"{read / 2**30:.1f}GiB", f"{time.time() - began:.0f}s", "counts", *counts)
PY
