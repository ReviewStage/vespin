"""python3 -I held.py <scrub.log>: scrub seeks AVPlayer held open over 0.3 s (they normally take about 0.1), and how each round after ended."""
import re, sys
rows = [l.rstrip() for l in open(sys.argv[1])]
start, held = {}, []
for i, l in enumerate(rows):
    at = float(l.split()[0])
    if m := re.search(r"SEEK start (\S+)", l): start[m[1]] = at
    elif m := re.search(r"SEEK done (\S+) finished=(\w+)", l):
        age = at - start.pop(m[1])
        if age > 0.3: held.append((i, m[1], round(age, 2), m[2]))
for i, seek, age, finished in held:
    print(f"held {seek} for {age}s finished={finished}; next:", next((r for r in rows[i:] if " SOAK " in r), "none"))
print(f"held={len(held)} never_done={len(start)}", [r for r in rows if "SOAK DONE" in r])
