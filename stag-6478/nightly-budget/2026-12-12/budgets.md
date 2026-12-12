| Budget | 1x | 3x |
| --- | --- | --- |
| Kept rows drawn (s) | 0.8 (was 1) | **1** (was 1.3) ⚠ |
| Screens up (s) | 0.4 (was 0.4) | 0.4 (was 0.4) |
| app:ready (s) | 0.8 (was 1) | **1** (was 1.3) ⚠ |
| Tap → paint p90 (ms) | 600 (was 600) | **750** (was 600) ⚠ |
| tap:lag p95 (ms) | **75** (was 16) ⚠ | **50** (was 16) ⚠ |
| key:lag p95 (ms) | 50 (was 50) | 150 (was 150) |
| menu:shown median (ms) | 150 (was 150) | 150 (was 150) |
| Longest main-thread task after first frame (ms) | 280 (was 328) | 273 (was 333) |
| Longest JS hold after screens (ms) | 472 (was 477) | **1310** (was 2048) ⚠ |
| JS busy, worst 30 s (%) | 19 (was 17) | 22 (was 22) |
| JS busy, mean of 30 s windows (%) | 13 (was 13) | 16 (was 14) |
| Longest mark record (µs) | 44 (was 38) | **32** (was 44) ⚠ |

Moved more than 20% from the night before: tap:lag p95 (ms) at 1x; Kept rows drawn (s) at 3x; app:ready (s) at 3x; Tap → paint p90 (ms) at 3x; tap:lag p95 (ms) at 3x; Longest JS hold after screens (ms) at 3x; Longest mark record (µs) at 3x.

Longest JS holds after screens, by the last beat before each (since launch, up to 0.1 s early):
- 1x: 472 ms at 7.2 s, after inboxAnswered; 338 ms at 2.3 s, after inboxAnswered; 303 ms at 0.8 s, after gateOpen
- 3x: 1310 ms at 5.8 s, after inboxAnswered; 629 ms at 22.8 s, after firstTap; 590 ms at 32.9 s, after firstKey
