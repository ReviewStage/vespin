# #13024 rep6 control (Mac Mini)

Fixture host only (`-fixture inbox`), iPhone 18 Pro 27.2 clone, light. No other simulator booted, no xcodebuild or bundle running during any timed run; each run started at a 1-minute load of 10 or less.

- PR arm: #13024 head b1beccd29a, bundled over a copy of Vpr13001-main-718051ba7f (fp c3922665).
- MAIN arm: Vpr13001-main-718051ba7f as built (main 718051ba7f).
- Warm runs: cold launch, Back, the cold tap (recorded as coldN), then (Search) tap the collapsed tab button at the bottom left to return to Agents, tap Inbox (up to 3 tries), and an OCR check that the Inbox title and the 4-tab bar show before the warm tap. `gate.png` is that check's screenshot.
- 0 ms is the first frame that changes after the tap. Each sheet starts 3 frames before it. Settle is the last change within 2.5 s followed by 20 still frames.
- Blank: consecutive frames from the first change on whose body (below the header, above the tab bar) is one flat color.

## Runs

| run | app | load at start | load at end | Inbox tries | settle ms | blank frames | blank ms |
|---|---|---|---|---|---|---|---|
| automations-cold1 | PR | 5.32 | 5.70 |  | 400 | 14 (f95–f108) | 233 |
| automations-cold2 | PR | 5.20 | 5.11 |  | 367 | 15 (f95–f109) | 250 |
| automations-cold3 | PR | 4.33 | 4.07 |  | 383 | 14 (f95–f108) | 233 |
| automations-warm1 | PR | 5.56 | 5.27 | 1 | 267 | 0  | 0 |
| automations-warm2 | PR | 5.18 | 4.92 | 1 | 283 | 0  | 0 |
| automations-warm3 | PR | 3.90 | 4.39 | 1 | 283 | 0  | 0 |
| search-cold1 | PR | 8.61 | 8.08 |  | not settled | 0  | 0 |
| search-cold2 | PR | 5.45 | 5.42 |  | 483 | 10 (f96–f105) | 167 |
| search-cold3 | PR | 4.41 | 3.97 |  | not settled | 11 (f94–f104) | 183 |
| search-maincold1 | MAIN | 5.34 | 4.99 |  | 433 | 11 (f94–f104) | 183 |
| search-maincold2 | MAIN | 4.37 | 4.26 |  | 467 | 11 (f95–f105) | 183 |
| search-warm1 | PR | 6.77 | 6.30 | 1 | 250 | 0  | 0 |
| search-warm2 | PR | 4.47 | 4.19 | 1 | 267 | 0  | 0 |
| search-warm3 | PR | 3.03 | 3.59 | 1 | 383 | 0  | 0 |
| tasks-cold1 | PR | 6.30 | 5.88 |  | 517 | 18 (f95–f112) | 300 |
| tasks-cold2 | PR | 5.02 | 4.94 |  | 533 | 18 (f94–f111) | 300 |
| tasks-cold3 | PR | 4.13 | 4.60 |  | 517 | 17 (f95–f111) | 283 |
| tasks-maincold1 | MAIN | 4.25 | 4.55 |  | 533 | 17 (f94–f110) | 283 |
| tasks-maincold2 | MAIN | 4.39 | 4.28 |  | 517 | 18 (f95–f112) | 300 |
| tasks-warm1 | PR | 5.73 | 5.43 | 1 | 383 | 0  | 0 |
| tasks-warm2 | PR | 4.79 | 4.96 | 1 | 233 | 0  | 0 |
| tasks-warm3 | PR | 4.47 | 4.35 | 1 | 383 | 0  | 0 |

## rep5 blank counts (b1beccd29a, existing recordings)

| run | load at start | blank frames | blank ms |
|---|---|---|---|
| automations-cold1 | 3.05 | 14 (f95–f108) | 233 |
| automations-cold2 | 3.06 | 14 (f95–f108) | 233 |
| automations-cold3 | 3.95 | 15 (f95–f109) | 250 |
| search-cold1 | 3.04 | 11 (f90–f100) | 183 |
| search-cold2 | 3.28 | 11 (f94–f104) | 183 |
| search-cold3 | 4.40 | 10 (f95–f104) | 167 |
| tasks-cold1 | 3.82 | 17 (f93–f109) | 283 |
| tasks-cold2 | 3.75 | 17 (f94–f110) | 283 |
| tasks-cold3 | 3.63 | 16 (f95–f110) | 267 |

## rep5 warm runs, re-checked

From the frames just before each run's first change (f0−3 and f0−1, OCR):

- tasks-warm1/2/3 and automations-warm1/2/3: valid. The Inbox title, the 4-tab bar and the Resend card show before the reveal.
- search-warm1/2/3: invalid. They still show Search (the Recent list, no tab bar), so none was a reveal from the Inbox.
- An earlier probe at 0.5 s into each recording had called all 9 invalid; that frame came before the Inbox tap and was the wrong test.

## Notes

- Search warm: the first pass (4 tries, 13:06–13:10 UTC) aborted every time at the Inbox check. On the Search tab the tab bar collapses into the search field, so the Inbox tap at the bottom focused the field and raised the keyboard; those recordings were never made and are not counted. The supplement (from 13:20 UTC, same clone, same gates) leaves Search by tapping the collapsed tab button at the bottom left, which returns to Agents, then taps Inbox, and passes the same OCR check before the warm tap.
- Side finding, untimed probe on the same clone (2 launches per arm, 13:17 UTC): after Search → Agents → Inbox, MAIN 718051ba7f drew the Inbox title inline (collapsed) 2 of 2 times, and the PR kept it large 2 of 2. After a further Tasks → Inbox both arms showed it large.
- search-cold1 (PR) drew Search's body from its first changed frame with no flat frame, then moved the list down about 0.13 of the screen at f105–f110 as the Recent section and search field appeared. The other cold Search runs, on both arms, show 10–11 flat frames first.
- Blank ms counts every flat frame at 16.7 ms each, so f90–f100 is 11 frames and 183 ms.

