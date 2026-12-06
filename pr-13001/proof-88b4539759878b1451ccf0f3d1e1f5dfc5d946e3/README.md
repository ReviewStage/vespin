# #13001 Mini proof — tree 88b4539759878b1451ccf0f3d1e1f5dfc5d946e3

- HEAD2: f61cc53c12 (native Release build, ios26-audit passed). MAIN2: 75a5c9879a, bundled over Vpr13001-main-718051ba7f (fp c3922665).
- Busy account, iPhone 18 Pro 27.2 light; iPad Pro 11 M5 landscape light (FLOATING_TABS=true). Every timed round started under 1-min load 4.5.
- The rig-only sign-in fix (#13039's flow) was applied identically to both arms.

## Re-truncation after Tasks first draws (frames +0..+840 ms)
- iPhone: MAIN2 re-truncates 5 titles at +168–178 ms in 5/5 rounds; HEAD2 0 title changes in 5/5. Frames: iphone/<arm>-r1/.
- iPad landscape: both arms 0 changes after draw, 3/3.
- Tap→draw ms: iPhone main 643/635/683/633/615, head 645/667/653/650/657; iPad main 1060/1118/1115, head 1102/1068/1118.

## Tasks scroll lane (s9159-scroll-tasks, 18 swipes, ~49.5 s window), 5 rounds per arm
| arm | JS total ms | longest JS | main longest | p95 ms | hitched frames | hitch ms/s |
|---|---|---|---|---|---|---|
| MAIN2 | 532/555/562/532/518 | 91/91/94/88/88 | 353/352/352/351/349 | 36.8/37.45/38.64/37.79/36.79 | 219/226/229/226/220 | 323.9/327.8/333.8/333.9/317.0 |
| HEAD2 | 461/494/578/521/558 | 89/95/94/98/94 | 362/369/362/365/361 | 39.21/41.39/39.03/39.42/39.04 | 237/245/237/240/240 | 339.9/338.8/330.3/329.2/332.1 |

## Launch (busy account 1×, JS holds >50 ms in 0–60 s), 3 rounds per arm
- JS total: main 1562/1630/1537, head 1580/1672/1630. Longest: main 374/296/335, head 426/429/337.
- Main thread longest: main 244/257/253, head 244/240/243. rowsDrawn ms: main 408/432/418, head 430/415/397.

## Not run / flow failures (both arms identical)
- #13021 case: fixture `inbox` accepts the rename (dialog shows "Teammate invitations beta") but the row keeps its old title — fixture-inbox.ts answers TASKS_RENAME `true` without changing state and has no TASKS_SET_PARENT. case13021/.
- tasks228 (rig-tasks228.yaml): fails at line 73 (tap "Status" rightOf task-row) on both arms, 2/2 each.
