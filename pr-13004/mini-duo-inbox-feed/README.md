# #13004 Mini Duo gate: inbox-feed.yaml

Fixture-host frames only (`-fixture inbox`). Simulators on iOS 27.2: a fresh clone "Rig iPhone Duo s13004" (folded; FLOATING_TABS=false DYNAMIC_ISLAND=false ROTATES=false SIDE_RAIL=true) and "Rig iPhone 18 Pro s13004" (false true true false).

- #13004 head a8c4d0f01a, merged onto main ae637cca85 → merge e1af2147f6 (tree 8d0a563eff); the verdict came from merge-tree itself (clean).
- JS bundle over a copy of Vmain-ae637cca85.app; fingerprint 91b686997c matched the base.
- Every timed run started with no other simulator booted, no xcodebuild, no bundler, and a 1-minute load under 10.
- a38d6b79's TF120 xcodebuild ran 13:56–14:00:27 UTC, during setup and the load wait only, before any run started.

| run | result | secs | load start → end | holdsPlace (pt @ s since the flow's 2nd launchApp) |
| --- | --- | --- | --- | --- |
| duo-light | PASS | 243 | 9.58 → 4.28 | 211.3 @ 58.20 |
| duo-dark | PASS | 243 | 4.28 → 3.44 | 211.3 @ 58.20; 520.7 @ 66.27 |
| duo-dark-rec (recorded) | PASS | 247 | 8.65 → 14.56 (ffmpeg at the end) | 211.3 @ 58.25 |
| iphone-light | PASS | 230 | 9.99 → 4.53 | 211.3 @ 42.13 |
| iphone-dark | PASS | 244 | 4.53 → 4.08 | 211.3 @ 42.24 |

No move of 1000 pt or more in any run. The cut copy (without the "On it. The invitations agent" scrollUntilVisible) never ran.

duo-dark's recordVideo failed ("Cannot choose between 2 displays"), so duo-dark-rec reran the same look with `--display=1` (the 1398×2034 outer display): `duo-dark-rec.cfr60.mp4`, 60 fps constant, 250 s.

Files: `duo-dark-shots/` (duo-dark's takeScreenshot frames), `commands/<run>.commands.json`, `holds/<run>.holds.ndjson` (timestamp and message of each holdsPlace log line), `analysis.txt` (each hold against the nearest swipe end and the step running).
