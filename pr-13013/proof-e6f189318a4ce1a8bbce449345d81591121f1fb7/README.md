# #13013 Mini proof: Agents and Tasks flings

MAIN 718051ba7f (kept base Vpr13001-main-718051ba7f.app) against HEAD = #13013 merged onto it (merge 81c251cf75, tree e6f189318a4ce1a8bbce449345d81591121f1fb7), both native Release simulator builds, ios26-audit passed on HEAD.
Busy account 1x, iOS 27.2, light. 3 interleaved rounds per arm (r2 ran HEAD first), each 3 flings (80%->15% in 150 ms) plus a final tiny swipe, xctrace Time Profiler + Core Animation commits over the fling window. Every round started under a 1-minute load of 10.
Two rounds (Tasks HEAD r2, Duo HEAD r3) were redone after an xctrace attach hang on the rig (dyld image-monitor lock), not an app fault.

| lane | device | arm | n | hitched (median) | frame p95 ms | longest hitch ms | hitch ms/s | JS longest ms | JS total ms | main longest ms |
|---|---|---|---|---|---|---|---|---|---|---|
| agents | duo | h13013 | 3 | 104 | 184.8 | 202.9 | 558.0 | 228 | 285 | 106 |
| agents | duo | main | 3 | 122 | 184.5 | 218.0 | 564.0 | 228 | 300 | 198 |
| agents | iphone | h13013 | 3 | 167 | 154.5 | 220.7 | 594.3 | 219 | 332 | 114 |
| agents | iphone | main | 3 | 181 | 153.4 | 191.9 | 592.5 | 56 | 56 | 203 |
| tasks | iphone | h13013 | 3 | 177 | 170.9 | 226.1 | 694.6 | 203 | 1850 | 370 |
| tasks | iphone | main | 3 | 200 | 178.3 | 210.2 | 687.1 | 580 | 3697 | 497 |

Recordings (iPhone, Agents, constant 60 fps): OCR of every 3rd frame (20 fps) through the three flings and 1.2 s after each: no blank row band in any list frame (main 240, HEAD 267), and no row whose title changed while the list stood still. Main's final tiny swipe landed as a tap and opened an agent page at 40 s; frames after it are left out.

Per-round numbers: rounds.json.
