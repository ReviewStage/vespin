# #13024 rep5: Mini tab-reveal frames

- Head: b1beccd29a92cc55da6b0f29c5df11a858a3bfb7 (open, as `gh pr view` gave it at bundle time). It does not hold 528036b47c.
- App: JS bundled over a copy of Vpr13001-main-718051ba7f (native fingerprint c3922665, the same as the head's own).
- Device: "Rig iPhone 18 Pro s13024", iOS 27.2, light, `-fixture inbox` (fixture data only).
- Rounds: 2026-12-06 11:35:00–11:39:43 UTC. Each run started with no other simulator booted, no xcodebuild, and a 1-minute load under 10 (2.89–4.73). Alongside: 9f15551d's pr-assets push and a text edit to nightbudget.sh, with no simulator and no build.
- Each round: terminate, uninstall, install, launch, Back from the Chief's chat to Agents, then the cold reveal (the tab's first tap since launch). Then Inbox, then the warm reveal (the tab's second tap). Search was left with its Close button before the Inbox tap.
- Tab taps used fixed tab-bar points read by OCR, because idb sees no children in the Tab Bar group.
- Recording: `simctl io recordVideo`, re-encoded to a constant 60 fps (`*.mp4`). 0 ms is the first frame that changed after the tap. A frame counts as changed when at least 2 pixels differ by more than 12 on a 60×130 gray copy, with the status bar cropped out. "settle" is the last change within 2.5 s, followed by 20 or more still frames.
- Sheets (`<tab>-<cold|warm><n>.jpg`): every frame from 3 before the first change to 6 after the last, each labeled with its frame number and ms.

| tab | cold settle ms | warm settle ms |
| --- | --- | --- |
| Search | 467, 367, 883* | 350*, 400, 483 |
| Automations | 367, 367, 383 | 267, 283, 250 |
| Tasks | 383, 367, 483 | 267, 400, 400 |

\* Never still for 20 frames within 2.5 s, likely because of the search field's caret.

Final frame (by OCR): Tasks and Automations end on their large title in every run. Search's cold runs end on the large "Search" title over Recent. Its warm runs end with no "Search" title: Recent sits at y≈0.13 against y≈0.22 when cold, with the field active (and the keyboard up in warm3). Leaving Search through Close before the Inbox tap may carry that state.
