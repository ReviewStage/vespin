# #12997 mini-cfr60 frame check (iPad Pro 11 M5 sim, iOS 27.2, light, landscape, -fixture inbox)

- base main ae637cca8538c3f07e9faa94d16c0137bdd56ba2
- head c8773445bec526efbdabe004bc5c5caeca723b0d
- merge tree (git merge-tree --write-tree) 209c56090a0cca53c56c3452d968fa576c5ae36d
- Rounds: head r1, main r1, main r2, head r2 (one Maestro sequence per round: 22 sidebar taps, ~2.5 s apart)
- Load (1-min avg, start/end): head r1 9.84/3.96, main r1 5.03/4.15, main r2 4.03/3.42, head r2 3.03/3.85

Files per round: cfr60.mp4 (recordVideo re-timed to 60 fps), seq-taps.txt (Maestro's own command times, epoch ms),
frames.txt (per tap: highlight frame, page swap, settle), sheet-tNN-*.png (every 2nd frame, 10 per row, from 0.5 s before the highlight).

Measures, in cfr60 frames (16.7 ms): hl = first frame the sidebar highlight moves; swap = first frame the detail differs
from the old page by a lot; settled = first frame after which the detail no longer changes.

| tap | head (swap / settled, frames after hl) | main |
| --- | --- | --- |
| Inbox, first visit | +20..21 / +48..58 | +22 / +44..49 |
| Tasks, first visit | +22 / +32..50 | +23 / +37..49 |
| Tasks, return (x6 per round) | +11..13 / same frame, full | +17..19 / +26..27 |
| Inbox, return (x6 per round) | +13..14 / +26..31 (grows) | +15..17 / +30..39 (grows) |

Not measured: the "Agents" place row doesn't exist in the iPad sidebar, so every Agents tap was skipped (Maestro WARNED)
and the Tasks↔Agents rounds didn't run. Scroll retention of a hidden place wasn't exercised (no scroll in the sequence).
Caveat: the screenshot poller only ran at about 1 Hz on the iPad, so intervals come from recordVideo's own frame timeline.
