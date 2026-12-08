# #13205 native proof on the Mac Mini: PROVEN

- Head `460f7fdc2054bc35bf58749e25b401f74b49b841`, merged onto main `e60d8c3669a2725a1f7a18fac20130b916e936ae`: tree `3ed2d28857fd7573d0c72e1b391606f2e9f89c86`, merge `aa51373a2f073e3c4f38eadf302772c931872b03`. merge-tree reported no conflict.
- Build: a native Release simulator build of the merge tree, exit 0, 243 s.
- Audit (`ios26-audit.sh`, LC_ALL=C): PASS. All 23 binaries have 0 missing strong SwiftUI or UIKit symbols. ShareExtension has 48 missing weak symbols (weak-linked, allowed).
- Cold launches with `-fixture inbox`: alive and drawing at 20 s on iOS 27.2 (iPhone 18 Pro) and iOS 26.5 (iPad Pro 11 M5), with no Vespin crash report. See `cold-27.2.png` and `cold-26.5.png`.

## managers flow (simulator-screenshots.sh)

| Device | Light | Dark |
| --- | --- | --- |
| iPhone 18 Pro, iOS 27.2 | PASS | PASS |
| iPhone Duo (folded), iOS 27.2, PR build | FAIL | FAIL |
| iPhone Duo, rerun on the PR build | FAIL | FAIL |
| iPhone Duo, main `e60d8c3669` (built 252 s) | FAIL | FAIL |

Every Duo failure is the same: `Assertion is false: "Thumbs down" is visible` at managers.yaml:219. That step long-presses a message in the Release manager's chat, which is before the PR's glyph-face steps. Main fails there identically, so the failure is already on main and not caused by this PR. As a result, the Duo never reaches `managers-glyph-face-header`. See `duo-pr-light-thumbs-down.png` and `duo-main-light-thumbs-down.png`.

## Face color (Triage manager: ghost, PURPLE, Lucide `bug`) in the bar title

Measured on the iPhone `managers-glyph-face-header` frames. The sample is the mean of the most-saturated quarter of the face crop (normalized x 0.10–0.22, y 0.07–0.11):

| Look | Measured | Expected brand PURPLE | Saturated hues in crop |
| --- | --- | --- | --- |
| Light | `#a530be` (hue 289°) | `#a631be` | purple only (876 px) |
| Dark | `#d467e9` (hue 290°) | `#d568ea` | purple only (1026 px) |

The face is drawn in its purple, not black or white, in both looks. The Agents-row face isn't in the header frame, so it wasn't sampled.

- The iPad flow run was skipped, since it would cost more than 10 minutes.
- The before-arm check was skipped: no Manager in main's fixture wears a glyph face.

Files:
- `iphone-{light,dark}-glyph-face-header.png`: the full frames.
- `iphone-{light,dark}-bar.png`: crops of the bar title.
- `iphone-{light,dark}-face.png`: crops of the face.
