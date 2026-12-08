# #13192 Mac mini proof: PROVEN

Tree f32610cd85a5d69eba6dfdbeae1d9f6a9648746d: main 80df77e368 + head 210f24f1e8, merged by `git merge-tree --write-tree` as 31db77715e. Native Release simulator build (260 s), Xcode 27.2, fixture data only. Run Dec 8, 2026, 03:27–04:23 UTC.

| Check | Result |
| --- | --- |
| `ios26-audit.sh` (LC_ALL=C) | PASS: 23 binaries, no strong import missing |
| Cold launch, iPhone 18 Pro 27.2, `-fixture inbox` | PASS: alive and drawing at 20 s, no Vespin crash report (`cold/`) |
| Cold launch, iPad Pro 11 M5 26.5, `-fixture inbox` | PASS: alive and drawing at 20 s, no Vespin crash report (`cold/`) |
| Breathing clip, iPhone 18 Pro 27.2, light | PASS: Tasks row whose agents mark is labeled "Working" ([336,364][352,380]); four crops of the mark 0.35 s apart all differ (`clip/`) |
| Reduce Motion still (this UDID only, restored after) | PASS: four crops of the same mark identical, held still (`clip/reduce-motion-*`) |
| Folded iPhone Duo 27.2, `answer` | PASS light (8m08s) and dark (8m09s) |
| Folded iPhone Duo 27.2, `thread-latest` | PASS light (1m12s) and dark (1m12s) |
| Typing step, folded Duo, c21c56c4, light and dark | PASS: typed text reads back exactly; "Working…" row visible; not sent (`todos/`) |

## Notes

- Agent c21c56c4's page draws no breathing mark in this fixture: its status is the "Working…" text row. The transcript's `TranscriptWorkingMark` shows only on a live in-progress to-do or a running call. With "Updated the to-dos: 1 of 4 done" open, the in-progress to-do ("Resend an expired invite") drew a still glyph: four crops identical (`todos/c21c56c4-todos-open-light.png`).
- The working Manager chat (`inbox-manager-top`, 81e2a425) showed no motion anywhere on screen either (`todos/manager-chat-81e2a425-light.png`). So, as agreed with the PR's owner, the typing step ran on c21c56c4 against the "Working…" row; the clip and still prove the drawing.
- `composer-field` is a wrapper with empty text, so `copyTextFrom: id: composer-field` copies "". The flow copies from the text view inside it (`todos/todos-type.yaml`); that view's text and value equal the sentence exactly.
- The first clip attempt (03:29 UTC) asserted "Working" on c21c56c4's page and failed for the reason above; it was not a product failure.
