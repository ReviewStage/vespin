# STAG-14504 6b: idb short-hold sweep, as run on the Mac Mini (Dec 19, 2026)

Scratch branch, not for merge. Files are byte-for-byte what ran under `~/vespin-mini-rig/`.

- `p14504-6b.sh` (md5 ef38f5b6…): ran MAIN thread 0.25–0.70 s ×3 and MAIN catch 0.25 s r1, as
  `bash p14504-6b.sh "main fix" "thread catch" "0.25 0.30 0.35 0.40 0.50 0.70" 3`.
- `p14504-6b2.sh` (md5 5d736263…): same run1/judge, driven by `plan2.txt` in order, with a deadline epoch:
  `bash p14504-6b2.sh plan2.txt <epoch>`. Adds: chip point cached once two hierarchy reads agree
  (dropped and the run redone if a cached-point run reads `neither`), `simctl io recordVideo` on runs
  marked `rec`, start load per run, the Maestro near-zero swipe try (`mswipe`), and the step-6 pilot.
  No `idb ui describe-all` per run.
- `p14504-common.sh`: rig env (`sc`, `load1`, `guard`, paths). `tools/ocr.swift`: the rig's Vision OCR
  (`swiftc -O tools/ocr.swift -o tools/ocr`), prints `== <file>: line | line | …`.

## How each piece works

1. **Install** (`prep`): dark appearance, clean install, notification permission primed then unset,
   then `maestro/warm/link-consent.yaml` once per build.
2. **Reach the chip** (`p14504-mh-nav-{thread,catch}.yaml`, copied into `apps/mobile/maestro/`):
   - thread: `launchApp clearState` with `fixture: inbox`, `pullRequestChips: "true"`, then
     `subflows/open-invite-recording.yaml` and `subflows/scroll-to.yaml` to `.*is up for your review.*`.
   - Catch up: `fixture: inbox`, `catchUp: "true"`, `pullRequestChips: "true"`, wait for `10 left` and
     `.*sends the invite; withdrawing one is next.*`.
   - Every run relaunches with clearState, so each press starts from the same screen.
3. **Chip point** (`chip()`): `maestro --udid $U hierarchy > h.json`; bounds there are **points**
   (iPhone 18 Pro = 402×874 pt; screenshots are 1206×2622 px, 3×). It takes the smallest element whose
   text or accessibilityText matches the pattern and prints `x = round(x1 + 3% of width)`,
   `y = round(mid y)`: the leading PR glyph of the chip. Thread came out at 78,613 (element
   [68,601][386,625]); Catch up at 89,347.
4. **Press**: `idb ui tap --udid $U --duration $d $x $y` (fb-idb 1.1.7; x,y must be integers, in points).
   idb_companion is started by hand per UDID (`idb_companion --udid $U --grpc-domain-sock
   /tmp/idb/${U}_companion.sock --only simulator`). rc 1 with describe-all still working = stale HID link:
   restart that companion, discard the run, redo it (not counted). Any other non-zero rc = invalid run.
5. **Frames**: a poller loops `xcrun simctl io $U screenshot` (~2–3 fps) from 0.6 s before the press to
   3.2 s after release, each file named by its epoch.
6. **Classify** (`judge()`): OCR every frame from −1.0 s (relative to release); card/menu = `Copy link`
   or `Open link`; PR page = `ada/relay` (the PR page's `ada/relay › #128` path; neither card word
   appears on it). Verdict: `both` (card and PR page seen in the window), `card`, `pr-page`, `neither`.
   Also logs card@+1 s and PR@+2 s. Fully automatic; I checked a sample of frames by eye.
