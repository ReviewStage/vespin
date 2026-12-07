# #13074 look and native proof at b4f927467d

- PR head: b4f927467d84e1f104abc4023cd520e96638f2d1 ("revert(ui-native): keep the transcript rendering from the bottom")
- Merge verdict: `git merge-tree --write-tree` onto main 651f49fdc638afabcf40b45cf5b673ffd51565b2 is clean (tree 86b8983d53).
- Build: native Release simulator build of the head (220 s), as `Vs13074-b4f9.app`. Native fingerprint 0c56cf880f937d8696d846090f2f267c375f7cf2, which differs from the before base's.
- Before base: `Vmain-be9f9cb74d.app`, main be9f9cb74df821c9162d4f547e42142e64bd9034, fingerprint 13c12f9e91b97a54316116d7f465d5efb2dfd877.
- iOS 26 symbol audit (`ios26-audit.sh`, LC_ALL=C): rc=0. Strong SwiftUI/SwiftUICore/UIKit missing 0 in every binary. Weak missing: 53 in Vespin, 48 in ShareExtension.
- Cold launches on iOS 27.2: alive on Rig iPhone 18 Pro (6 s to the first screen) and Rig iPad Pro 11 M5 (5 s).

## Note on #13004

b4f927467d and the before base be9f9cb74d both hold #13004 (44c6d45c36). Main reverted it in #13177 (cb9ada2225) because it drops typed characters. So a typing failure that the before base shares is #13004's, not #13074's.

## Look shots

- `before-be9f9cb74d/`: 03 manager chat and 03k manager chat with the keyboard up, on iPhone 18 Pro and iPad Pro 11 M5, light and dark, from Vmain-be9f9cb74d.
- `after/`: the same 8 shots from the PR build.

## Proof flows: thread-latest, agent and manager-chat-dock

Rig iPhone 18 Pro s13074 and Rig iPad Pro 11 M5 s13074, iOS 27.2, light then dark, through `simulator-screenshots.sh`.

| Run | Build | Device | Light | Dark |
| --- | --- | --- | --- | --- |
| `pr` (17:29–18:03 UTC, first run) | PR | iPhone | thread-latest FAIL, agent FAIL, manager-chat-dock FAIL | thread-latest pass, agent FAIL, manager-chat-dock FAIL |
| `pr` | PR | iPad | all 3 FAIL | all 3 FAIL |
| `pr-rerun` | PR | iPhone | all 3 pass | all 3 pass |
| `vmain` | before base | iPhone | all 3 pass | all 3 pass |
| `pr-rerun-ipad` | PR | iPad | thread-latest pass, agent pass, manager-chat-dock FAIL | thread-latest pass, agent pass, manager-chat-dock FAIL |
| `vmain-ipad` | before base | iPad | thread-latest pass, agent pass, manager-chat-dock FAIL | thread-latest pass, agent pass, manager-chat-dock FAIL |

What failed:

- **First run (`pr`), all 3 flows:** the run overlapped other jobs' setup on the Mini. The frames show the keyboard still up in thread-latest, the Rename agent alert up over the keyboard in agent, and chat lines run together in the composer in manager-chat-dock. That's #13004's dropped and merged typing. Every one of these flows passed on the PR rerun at a lower load: on the iPhone in both looks, and on the iPad for thread-latest and agent in both looks.
- **iPad manager-chat-dock:** it fails at `manager-chat-dock.yaml:27` `assertVisible: "space"`, right after tapping `composer-field`. No software keyboard came up on the iPad simulator. The failure is the same on the PR (light and dark) and on the before base (light and dark), at the same step, so it's shared and not #13074's. The rig has seen this before: an iPad clone that draws no software keyboard while a field is focused (Nov 27, the kbpre preflight).

Each `proof/<run>/` folder holds that run's `run.log` and the frames of each failed flow, named `<device>-<look>-<flow>-<step>.png`.

## Verdict

**PROVEN.** On the PR build every flow passes on both devices in both looks, except iPad manager-chat-dock. That one fails the same way on the before base be9f9cb74d, at the same step (no software keyboard on the iPad simulator), so it isn't #13074's. The first run's failures were load and #13004 typing (see above), and each one passed on the rerun.
