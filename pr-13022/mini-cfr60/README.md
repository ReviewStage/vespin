# #13022 cfr60 launch clips: quiet against build load (Mac Mini)

- PR arm: #13022 head 2e550a9eec merged onto main 718051ba7f as merge c5bf6751ee, tree 04cc2a27c1. Head 2e550a9eec is an empty-diff rerun over 36cbea7d9f, so the app tree is the one measured earlier. MAIN arm: 718051ba7f. Both are JS bundles over copies of Vpr13001-main-718051ba7f.app (fp c3922665).
- Device: Rig iPhone 18 Pro clone, iOS 27.2, light, `-fixture inbox`, a cold launch per clip; `simctl recordVideo` then an ffmpeg re-encode to constant 60 fps.
- Quiet: no other booted simulator, no xcodebuild (load 8.66 and 8.27 at start). Build: three pairs recorded during a native xcodebuild of main ae637cca85 (232 s; the earlier build took 366 s), at loads of 7.5 to 63.
- Reads per clip: duplicate frames (framemd5 inside the launch-to-rows window), raw frame gaps over 25 ms in the source recording, and rows_ms = launch to the first frame where OCR finds the Chief of Staff page's rows.

| clip | load start | rows_ms | duplicate frames | raw gaps > 25 ms | longest raw gap |
|---|---|---|---|---|---|
| quiet MAIN | 8.66 | 4483 | 0 | 8 | 1590 ms |
| quiet PR | 8.27 | 4533 | 0 | 10 | 1575 ms |
| build1 MAIN | 7.48 | 3617 | 0 | 8 | 1893 ms |
| build1 PR | 15.39 | 3867 | 0 | 8 | 1850 ms |
| build2 MAIN | 40.61 | 5717 | 0 | 14 | 1808 ms |
| build2 PR | 54.02 | 5717 | 4 (1.0%) | 14 | 1775 ms |
| build3 MAIN | 63.22 | 5983 | 0 | 13 | 1982 ms |
| build3 PR | 56.56 | 6367 | 1 (0.3%) | 14 | 1908 ms |

`recordVideo` writes a frame only when the screen changes, so a raw gap is a stretch with no new frame. Most of these gaps are the splash standing still, not dropped frames.

Files: `<clip>.mp4` (cfr60), `sheet-<clip>.jpg` (contact sheet), `results.json`. Fixture-host frames only.
