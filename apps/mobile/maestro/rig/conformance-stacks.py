#!/usr/bin/env python3
"""Aggregate main-thread Time Profiler stacks of an xctrace export.

Usage:
  xcrun xctrace export --input X.trace --xpath \
    '/trace-toc/run[@number="1"]/data/table[@schema="time-profile"]' > tp.xml
  python3 -I conformance-stacks.py tp.xml [--app Vespin] [--min-run 40] [--from S --to S]

Prints every main-thread busy run of at least --min-run ms (samples less than
--gap ms apart), and for each: its share in swift conformance lookups, the leaf
frames, the binaries, and the heaviest caller paths above the lookups.
"""

import argparse
import collections
import re
import sys
import xml.etree.ElementTree as ET

CONFORMANCE = re.compile(r"conformsToProtocol|ConformanceState|_conformsToProtocol|swift_getTypeByMangledName|instantiateWitnessTable|swift_getGenericMetadata|swift_getWitnessTable|swift_dynamicCast|getForeignTypeMetadata")
LOOKUP = re.compile(r"swift_conformsToProtocolMaybeInstantiateSuperclasses")
RUNTIME_BINARIES = re.compile(r"^(libswiftCore|libsystem_|libdyld|dyld|libobjc|libc\+\+|libswift_Concurrency)")


def parse(path):
    ids = {}
    rows = []

    def resolve(el):
        ref = el.get("ref")
        if ref is not None:
            return ids[ref]
        return el

    def remember(el):
        for sub in el.iter():
            i = sub.get("id")
            if i is not None:
                ids[i] = sub

    for _, el in ET.iterparse(path, events=("end",)):
        if el.tag != "row":
            continue
        remember(el)
        time = thread = backtrace = None
        weight = 1_000_000
        for child in el:
            c = resolve(child)
            if child.tag == "sample-time":
                time = int(c.text) / 1e9
            elif child.tag == "thread":
                thread = c.get("fmt", "")
            elif child.tag == "weight":
                weight = int(c.text)
            elif child.tag in ("backtrace", "tagged-backtrace"):
                inner = next((resolve(sub) for sub in c if sub.tag == "backtrace"), c)
                frames = []
                for f in inner:
                    if f.tag != "frame":
                        continue
                    fr = resolve(f)
                    binary = ""
                    for b in fr:
                        if b.tag == "binary":
                            binary = resolve(b).get("name", "")
                    if not binary and fr.get("_binary"):
                        binary = fr.get("_binary")
                    fr.set("_binary", binary)
                    frames.append((fr.get("name", fr.get("addr", "?")), binary))
                backtrace = frames
        if time is not None and thread is not None and backtrace is not None:
            rows.append((time, thread, weight / 1e6, backtrace))
    return rows


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("xml")
    ap.add_argument("--app", default="Vespin")
    ap.add_argument("--min-run", type=float, default=40.0)
    ap.add_argument("--gap", type=float, default=4.0)
    ap.add_argument("--from", dest="start", type=float, default=None)
    ap.add_argument("--to", dest="end", type=float, default=None)
    ap.add_argument("--paths", type=int, default=20)
    ap.add_argument("--depth", type=int, default=30)
    a = ap.parse_args()

    rows = parse(a.xml)
    main_rows = sorted(
        (r for r in rows if r[1].startswith("Main Thread") and a.app in r[1]),
        key=lambda r: r[0],
    )
    if a.start is not None:
        main_rows = [r for r in main_rows if r[0] >= a.start]
    if a.end is not None:
        main_rows = [r for r in main_rows if r[0] <= a.end]
    print(f"main-thread samples: {len(main_rows)} of {len(rows)}")

    runs = []
    current = []
    for r in main_rows:
        if current and (r[0] - current[-1][0]) * 1000 > a.gap:
            runs.append(current)
            current = []
        current.append(r)
    if current:
        runs.append(current)

    for run in runs:
        ms = sum(r[2] for r in run)
        if ms < a.min_run:
            continue
        print("=" * 100)
        print(f"RUN {run[0][0]:.3f}s..{run[-1][0]:.3f}s  wall {(run[-1][0]-run[0][0])*1000:.0f} ms  sampled {ms:.0f} ms  samples {len(run)}")
        in_lookup = [r for r in run if any(LOOKUP.search(n) for n, _ in r[3])]
        in_runtime_meta = [r for r in run if any(CONFORMANCE.search(n) for n, _ in r[3])]
        print(f"  in swift_conformsToProtocolMaybeInstantiateSuperclasses: {sum(r[2] for r in in_lookup):.0f} ms ({100*len(in_lookup)/len(run):.0f}%)")
        print(f"  in any swift metadata/conformance/cast runtime frame:   {sum(r[2] for r in in_runtime_meta):.0f} ms ({100*len(in_runtime_meta)/len(run):.0f}%)")

        leaf = collections.Counter()
        leaf_bin = collections.Counter()
        for r in run:
            if r[3]:
                leaf[r[3][0][0]] += r[2]
                leaf_bin[r[3][0][1]] += r[2]
        print("  -- leaf binaries (ms)")
        for k, v in leaf_bin.most_common(12):
            print(f"    {v:7.1f}  {k}")
        print("  -- leaf frames (ms)")
        for k, v in leaf.most_common(25):
            print(f"    {v:7.1f}  {k}")

        requester = collections.Counter()
        app_frame = collections.Counter()
        ui_frame = collections.Counter()
        paths = collections.Counter()
        for r in in_lookup:
            bt = r[3]
            at = next(i for i, (n, _) in enumerate(bt) if LOOKUP.search(n))
            above = bt[at + 1:]
            first_outside = next(((n, b) for n, b in above if not RUNTIME_BINARIES.match(b or "")), ("?", "?"))
            requester[f"{first_outside[1]}: {first_outside[0]}"] += r[2]
            app = next(((n, b) for n, b in above if b == a.app or "Expo" in n or "expo" in b.lower()), ("?", "?"))
            app_frame[f"{app[1]}: {app[0]}"] += r[2]
            ui = next(((n, b) for n, b in above if re.match(r"^(SwiftUI|SwiftUICore|AttributeGraph|UIKitCore)$", b or "")), ("?", "?"))
            ui_frame[f"{ui[1]}: {ui[0]}"] += r[2]
            paths[tuple(f"{b}: {n}" for n, b in bt[at:at + a.depth])] += r[2]
        print("  -- first caller outside the Swift runtime, above the lookup (ms)")
        for k, v in requester.most_common(25):
            print(f"    {v:7.1f}  {k}")
        print("  -- first app/Expo frame above the lookup (ms)")
        for k, v in app_frame.most_common(25):
            print(f"    {v:7.1f}  {k}")
        print("  -- first SwiftUI/AttributeGraph/UIKit frame above the lookup (ms)")
        for k, v in ui_frame.most_common(15):
            print(f"    {v:7.1f}  {k}")
        print(f"  -- heaviest {a.paths} paths from the lookup outward ({a.depth} frames)")
        for p, v in paths.most_common(a.paths):
            print(f"    [{v:.1f} ms]")
            for f in p:
                print(f"        {f}")

        top = collections.Counter()
        for r in run:
            bt = r[3]
            inner = next((f"{b}: {n}" for n, b in bt if b == a.app or "Expo" in n), None)
            if inner is not None:
                top[inner] += r[2]
        print("  -- deepest app/Expo frame per sample (ms): which app code holds the run")
        for k, v in top.most_common(20):
            print(f"    {v:7.1f}  {k}")


if __name__ == "__main__":
    main()
