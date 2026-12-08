# PR #13036 cfr60 frame check (Mac Mini rig)

- main ae637cca8538c3f07e9faa94d16c0137bdd56ba2 (round folders under `main/`)
- head 35c8643e6c37fad5c9275418f9ca3776fc2defad; merge tree 356fd64b34b60375f1edfba611aa382991789bd7 (commit b94fb1a3debe83893b5d4e3ea0f439b367ebed34), JS bundle over the fingerprint-matched main base (under `head/`)
- iPhone 18 Pro, iOS 27.2, light, busy account (`busy-account.sh --stub-in-app --seconds 20`)
- Round: Tasks > Unread > open first task row (title, `open.txt` epoch) > dwell ~3.5 s (2 s + recorder lead) > Back at (32,79) (`meta.txt` tap_start epoch).
- cfr60.mp4 is the simulator recording resampled to 60 fps; frame = 1/60 s from rec_start. Back tap is at frame ~91 (tap_offset_by_epoch in frames.txt).
- frames.txt: per frame index, time, scene score, `*` over 0.03 (a 0.0195 background blink sits under it).

| round | row opened | Unread on return | row change in window (Back to +3.2 s) | load start/end |
| --- | --- | --- | --- | --- |
| head r1 | Redesign the search index (2) | 121, row already gone | none | 4.53 / 4.32 |
| head r2 | Remove the release notes (6) | 120, row already gone | none | 4.05 / 3.81 |
| head r3 | Speed up the agent composer (8) | 119, row already gone | none | 3.46 / 3.26 |
| main r1 | Redesign the search index (2) | 122, row present | row drops out at 127, back at 131 | 4.11 / 3.78 |
| main r2 | Redesign the search index (2) | 122, row present | row drops out at 139, back at 145 | 3.66 / 3.52 |
| main r3 | Redesign the search index (2) | 122, row present | row drops out at 140, back at 146 | 3.28 / 3.18 |

Verdict: PASS. On head the opened row leaves Unread once, during the dwell, and no row moves after Back. On main it stays unread, and in every round it drops out for 4-6 frames and comes back, with every row below it jumping up and back.
