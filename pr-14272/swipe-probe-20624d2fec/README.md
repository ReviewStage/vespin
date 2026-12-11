# #14272 SwipeCard rows-swipe probe at 20624d2fec

**PROVEN.** `both` (#14272's code) hit every try:
- 4/4 in all four cells of the 2×2 (rows/words × with/without bring-back);
- 2/2 from "Any admin", 2/2 from "Recommended", 2/2 on the slow drag.

Step 6 works under `both`. swipe-card.yaml at 20624d2fec passes as-is, and the iOS 26 audit is clean. The one caveat on step 6's check tap is explained below.

## Rig

- Mac Mini, Xcode 27.2, one native Release simulator build of 20624d2fec94701a9bf256a516efdc87366fc898 (BUILD_RC 0, 281 s).
- `ios26-audit.sh` under `LC_ALL=C`: AUDIT_RC 0. No strong SwiftUI or UIKit symbol is missing; ShareExtension has only weak ones.
- Simulator "Rig swipe14272 iPhone 18 Pro" on iOS 27.2. Fixture `inbox` with `catchUp: "true"`, and the `swipeFix` launch argument picks the variant.
- Maestro 2.13 runs under the 22087 lock. Each try writes its own SWIPEPROBE log through `simctl spawn log stream` (in probe-logs.tar.gz).
- Load stayed at about 3–4 throughout.

## Swipe counts (HIT = the card left, with "9 left" and Undo showing)

Cells:
- **A:** rows, a left swipe from 85% to 5% at y = 56%, over 400 ms.
- **B:** the thread's words, at y = 33%.
- **C** and **D:** A and B after a bring-back (Skip, then Undo).
- **E:** `swipe from {text: "Any admin"} LEFT`.
- **F:** `swipe from {text: "Recommended"} LEFT`.
- **G:** A over 1500 ms.

| variant | A rows | B words | C rows + bring-back | D words + bring-back | E "Any admin" | F "Recommended" | G slow drag |
|---|---|---|---|---|---|---|---|
| none (main) | 0/2 | 2/2 | 0/2 | 2/2 | 2/2 | 0/2 | – |
| cancel | 0/2 | 2/2 | 0/2 | 2/2 | – | – | – |
| sim | 4/4 | 4/4 | 4/4 | 4/4 | – | – | – |
| delegate | 4/4 | 4/4 | 4/4 | 4/4 | – | – | – |
| fail | 4/4 | 4/4 | 4/4 | 4/4 | – | – | – |
| **both** (#14272) | **4/4** | **4/4** | **4/4** | **4/4** | **2/2** | **2/2** | **2/2** |

`none` hits from "Any admin" because Maestro's swipe from that element starts at its center (213, 492). That point is the label's text, which sits in a React Native paragraph, not a SwiftUI Button.

## Step 6 checks

| check | both | none | sim | delegate | fail |
|---|---|---|---|---|---|
| tap "Any admin" and its pick shows | pass | pass | pass | pass | pass |
| tap the "Both" row's trailing end | acts (2/2) | acts | acts | acts | acts |
| vertical swipe scrolls, the card stays (still 10 left, no Undo) | pass | pass | pass | pass | pass |
| long press on the thread's words opens the menu ("Copy") | pass 2/2 | pass 1/1 | pass 2/2 | pass 2/2 | **FAIL 0/3** |

**The trailing-end tap.** "Both" starts already picked: it's the recommended option, drawn as "Recommended ✓". My flows asserted that "Both" becomes selected, so they failed in every variant, including `none`. The fault is the flow's, not the app's.
- OCR of each try's before/after frames shows the tap working. The ✓ beside "Recommended" goes away, so the tap unpicks "Both", in all 5 variants and in a second `both` try.
- The first version of the flow tapped the screen at 88%, 68% (354 pt across). That point lies past the end button's hit area (the tag and check end at about 337 pt), and nothing happened in any variant, `none` included.

**`fail` holds back the long press.** It failed 3 of 3 tries: UIKit's long-press driver began, but no menu appeared. Every other variant opened the menu. Watching for a held-back tap highlight under `fail` wasn't measured: the "Any admin" tap still picks.

## Which recognizer holds the pan back on `none`

Try none-A-1 (rows), times in ms from touch-down:

```
t=17.5 down at=(329.0, 361.0) chain=PlatformGroupContainer < HostingScrollView < PlatformContainer < _UIHostingView<AnyView> < HostingView<HostViewProps, HostView> < UIView < UIView < SwipeCardView
t=17.7 rec UIKitResponderGestureRecognizer name=Button<ResolvedButtonStyleBody<PlainButtonStyleBase>> view=_UIHostingView<AnyView> inside=1 state=0 cancels=1 itPreventsPan=1/1
t=22.6 rec UIScrollViewPanGestureRecognizer view=HostingScrollView inside=1 itWaitsOnPan=0/1/- itPreventsPan=1/1
t=28.6 rec AxisPan view=SwipeCardView inside=0 state=0 itPreventsPan=1/1
t=30.5 rec RCTSurfaceTouchHandler view=RCTSurfaceView state=1
t=41.6 state UIKitResponderGestureRecognizer name=Button<ResolvedButtonStyleBody<PlainButtonStyleBase>> -> 1
t=44.0 state UIKitResponderGestureRecognizer name=Button<…PlainButtonStyleBase> -> 2   (then -> 2 every ~16.7 ms through the drag)
t=193.9 state UIScrollViewDelayedTouchesBeganGestureRecognizer -> 5
(AxisPan never leaves state 0)
```

What holds it back is the SwiftUI plain-style `Button`'s `UIKitResponderGestureRecognizer` on `_UIHostingView<AnyView>`, the decide row's button.
- It begins at 41.6 ms and then stays Changed for the whole drag.
- Its `itPreventsPan=1/1` says it can prevent AxisPan, so AxisPan never begins.
- `cancel` alone doesn't change this.
- `sim`, `delegate`, `fail` and `both` all let AxisPan begin.

## The pan's first action, `both`

Milliseconds from touch-down to AxisPan's first action, from `decide=true` tries:

| start point | tries | min | median | max |
|---|---|---|---|---|
| rows (A, C, F, G) | 12 | 33.7 | 47.8 | 57.5 |
| words (B, D, E) | 10 | 33.6 | 41.5 | 45.6 |

These are slower than the earlier runs' 15–32 ms. Rows run about 6 ms behind words at the median, but every try hit.

## Step 7: swipe-card.yaml

- As-is at 20624d2fec: **PASS**.
- The copy with `swipeFix: "none"` **fails at the Recommended swipe**, as expected. "Swiping in LEFT direction on "Cut it now, Recommended.*"" completes, then `Assert that "Gone left off" is visible` fails.

## Levers that pass every check alone

- **`sim` and `delegate`** each pass alone: 4/4 in every swipe cell, plus the tap, the trailing-end tap, the vertical scroll and the long press (2/2).
- **`fail`** passes the swipes but breaks the long press on the words (0/3).
- **`cancel`** alone doesn't fix the rows (0/4 on A and C).

## Files

- results.txt: every try's line.
- summary.txt: each try's first touch chain, decide and first action.
- probe-logs.tar.gz: every try's SWIPEPROBE log.
- ios26-audit.log.
- swipe-both-rows.mp4: a `both` swipe from the rows, h264, recordVideo stopped with SIGINT. The swipe is at about 11.9 s; -trim.mp4 starts at 10.5 s.
- pick-1-before.png, pick-2-mid-drag.png, pick-3-after.png.
- recording-probe.log.
- shots/: frames from the trailing-end tap and the long press.
- step7-summary.txt.

All of it is fixture data.
