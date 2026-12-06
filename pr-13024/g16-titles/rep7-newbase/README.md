# #13024 rep7: Search title on the new native base

- App: #13024 head b1beccd29a92cc55da6b0f29c5df11a858a3bfb7 merged onto exactly main ae637cca8538c3f07e9faa94d16c0137bdd56ba2 (holds #13033), merge 173f2b28eb689a31d67c7daa49e2b730b4494307, tree 2d7b89f7e703c19ec61743500bcc8e3a96ec60f1; verdict from `git merge-tree --write-tree` (clean).
- Base: native Release simulator build of main ae637cca8538c3f07e9faa94d16c0137bdd56ba2, fingerprint 91b686997c95b8353d11a089c79afc22e748b450; the merge's fingerprint 91b686997c95b8353d11a089c79afc22e748b450 matched, so its JS was bundled over a copy of that base.
- Device: Rig iPhone 18 Pro clone, iOS 27.2, light, `-fixture inbox`, alone on the Mini (no other booted simulator, no xcodebuild, no bundle; load at start ≤ 10).
- Cold: fresh install, launch, Back, then the Search tab tap, recorded 1.5 s before and 3.5 s after the tap. Warm: after a first Search visit, the collapsed tab button → Agents → Inbox (OCR gate, gate.png kept), then the Search tap.
- Frames: cfr60 re-encode; 0 ms = first frame changed after the tap. Flat = body blank; header in = first frame with the Search title or its Recent/Clear row (Vision OCR on every frame); large = "Search" at the large-title place (x<0.25, 0.10<y<0.20).

| run | load start / end | first changed frame | header in | "Search" large every frame to the end | recorded past header |
|---|---|---|---|---|---|
| search-cold1 | 9.05 / 8.41 | f90: flat, 11 blank frames (f90-f100) | f101 (+183 ms) | yes (to f144) | 717 ms |
| search-cold2 | 7.32 / 6.89 | f94: flat, 11 blank frames (f94-f104) | f105 (+183 ms) | yes (to f148) | 717 ms |
| search-cold3 | 5.72 / 5.34 | f94: flat, 11 blank frames (f94-f104) | f105 (+183 ms) | yes (to f148) | 717 ms |
| search-warm1 | 4.32 / 4.05 | f96: prepared body | f96 (+0 ms) | yes (to f145) | 817 ms |

Files: `<run>.jpg` every-frame sheet from 3 frames before the first change to the end of the recording, `<run>.mp4` the cfr60 clip, `results.json` (frame change and blank analysis), `ana7.json` (title OCR per run), `search-warm1-gate.png` the Inbox gate before the warm tap.

Fixture-host frames only.

Note on clip length: `simctl recordVideo` writes a frame only when the screen changes, so each clip ends at the last change (about +0.72 to +0.82 s past the header in every run). The recording itself was stopped 3.5 s after the tap, so the screen stood unchanged from the clip's last frame until then, but those unchanged frames are not in the files.
