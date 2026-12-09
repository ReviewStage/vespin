# STAG-11885 probe: does a resting transcript at its end snap back after a slow drag?

Dean's Mac Mini, simulator "Rig iPhone 18 Pro s11885" (iOS 27.2, light, 402x874 pt), fixture only
(`-fixture inbox -agent 81e2a425-6d3f-4a07-92df-9eafb0c1d2e8`, Release manager chat), service origin rig.invalid, no sign-in.

App: main 8d86f28ab4bbb2b2336a4ff3567aaefbc92c0e28 JS (contains 1d509d69), bundled over a copy of the Release
simulator base built natively at main dd0a15bd4ab1 (native fingerprint 4b20c4c3c713e5a5e0b62544b48d5a24b7625319,
equal to 8d86f28ab4's).

Answer: no case snaps back to the end. Every drag moves the list with the finger, and after the lift it stays
where the drag left it (d's rubber-band at the top edge goes back to the top edge, not the end).

Positions are y in points, top of the text line (OCR of 10 fps frames, `positions.csv`), or top of the element's bounds (hierarchy).
"Left" = "Left before it ships…", "last" = the last message, "And have an agent find out why the rounding test flakes…".
At rest at the end: Left 236 (hierarchy 229), last 664 (hierarchy 657).

| case | gesture | moved during the drag | after the lift | 3 s screenshot | hierarchy |
| --- | --- | --- | --- | --- | --- |
| a | Maestro swipe 50% 40%→55%, 1200 ms | yes, Left 236→358 over 1.1 s, with the finger | stays at 358 to the clip's end (≥3.8 s); no return | Left 358 | Left 349, last 777 |
| b | idb HID drag, same path (201,350→201,481 pt), 60 steps over 1.2 s, held still 0.3 s, lift | yes, Left 236→358 over 1.4 s, with the finger | stays at 358 for the 4 s recorded after; no return | Left 358 | Left 350, last 778 |
| c | Maestro flick 40%→70%, 200 ms | yes, then flung toward the top | decelerates and rests ~2 s after onset, "Today" header at 122 (27 pt short of the top edge); no return to the end | neither marker on screen | Left 858 (off screen below) |
| d | two Maestro flicks 40%→80% (300 ms, 2 s wait each), then b's drag | the flicks reach the top edge ("Today" 149); the drag pulls into the top overscroll, "Today" 149→210 (damped) | springs back to the top edge (149) within ~0.4 s of the lift: the top rubber-band, not a return to the end | top of the transcript | neither marker present |
| d2 (extra) | slow Maestro swipe 40%→70%, 1500 ms (lands mid-list, Left 481), then b's drag | yes, Left 481→603 over 1.4 s | stays at 603; no return | Left 603 | Left 600 |

d2 was added because d's flicks leave the list at its top edge, where the drag can only rubber-band.

Timing notes: the screenshot is at the stamped lift +3.6 s (c: +5.3 s); `maestro hierarchy` takes about 6 s here,
so the dumps finish at lift +5.8 s (b, d), +6.4 s (d2), +8.4 s (a), and +10.2 s (c). simctl's video clock is mapped to the wall
clock from "Recording started", and is off by up to ~0.7 s, so onsets in summary.json are from the video. Each clip starts
1.0 s before the first frame that moves and runs to the recording's end (stopped 4 s after the stamped lift). In c, the app sat
at rest ~13 min after its launch while the shared Maestro lock was held by another lane.

Files per case under case-<x>/: case-<x>.mp4 (h264, 604 px wide), after-3s.png, hierarchy.json (`maestro hierarchy`),
positions.csv (per-frame y), events.log (wall-clock stamps, `date +%s.%N`), summary.json; d and d2 also have pre-drag.png.
