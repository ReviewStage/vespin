# STAG-11371 lldb: Weekly digest leap, offset jumps on the main feed (9f15551d)

App: copy of `~/vespin-mini-rig/V24452936a9-on-ae637.app`, which is main 24452936a9's JS on the ae637cca85 native build (fp 91b686997c), at
`~/vespin-mini-rig/s13032x.noindex/tf120/V24452936a9-on-ae637.app`. Binary UUID: arm64 03896530-42E5-385C-8164-82CF190BF052 (dSYM UUIDs match).
Flow: `rig-main-feed.yaml` (fixture inbox, dueReminder true, 10 swipes 50%,70% to 50%,35% at 2 s). Simulator: iPhone 18 Pro 2BB23041.
lldb attached by pid about 0.25 s after launch (`lldb-1.cmds`, `jumps.py`).

Runs:
- `light/`
- `dark/`
- `light-deep/`, which adds a 40-frame backtrace for each contentSize collapse (more than 1000 pt) and each rise off 145.

Every breakpoint resolved once UIKit loaded:
- `-[UIScrollView setContentOffset:]`
- `-[UIScrollView setContentOffset:animated:]`
- `-[UIScrollView setBounds:]`
- `-[UIScrollView setContentSize:]`
- `_?scrollRectToVisible` (46 locations)
- `HoldsPlaceView.hold()` (NativeInteractionsModule.swift:961)

## Findings

1. **scrollRectToVisible: 0 hits in all three runs.** TEXTVIEW is 0 (object and backtrace) on every jump. Nothing points at a UITextView in this flow.
2. **Every jump over 300 pt is on the feed list**, `SwiftUI.UpdateCoalescingCollectionView` (numberOfItems 18).
   - None comes from `setContentOffset:animated:`.
   - None happens while tracking, dragging or decelerating.
   - The same sequence repeats at about t=99.3, 100.5 and 120 s after launch in dark and light-deep, and at 62.6–68 s and 159 s in light:
     1. `-[UICollectionView _restoreOrAdjustContentOffsetIfNecessaryWithInsets:…]` drops the offset to 145 (1005 → 145).
     2. In the same `CA::Transaction::commit` layout pass, `_setContentSize:skipContentOffsetAdjustment:` collapses contentSize to 936.0, the launch-time estimate (3714 → 936). No Vespin frame is in that stack (`light-deep/jumps-1.log`, COLLAPSE). The launch-time collapse comes from SwiftUI `UICollectionViewListCoordinatorBase.performUpdates`.
     3. `UICollectionViewCompositionalLayout invalidateLayoutWithContext:` sets 145 → 292.3 (RISE).
     4. **mark() (#13032) records anchorTop = 928.3 at offset 292.3, on the collapsed layout** (HOLD lines).
     5. As contentSize grows back (2850 → 3299), the recovery leg is one of two things:
        - **HoldsPlaceView.hold()**, from the contentSize closure #4, moves the offset +449.0, +540.3 and +608.3. Each move matches one `[Vespin] holdsPlace moved the offset 449.0 / 540.3 / 608.3 pt for rows above` line (dark and light-deep, 3 each). hold() lands short of the offset before the collapse (1005 → 741.3, then 832.7; 1127.7 → 900.7).
        - **UIKit's `_restoreOrAdjust…`** in the first light run: +928.3, exactly the recorded anchorTop, and no holdsPlace line.
   - The times are identical across runs and only the recovering party changes. hold() and UIKit's restore race, and light versus dark makes no difference (light-deep reproduced dark exactly).
3. **Attribution:**
   - The trigger, the collapse plus restore down to 145, is existing UIKit/SwiftUI List layout code.
   - #13032 is involved through mark(), which records placedTop/anchorTop during the collapsed pass.
   - HoldsPlaceView makes the +449/+540/+608 legs.
   - The +928 legs are UIKit's.

## Video (`*/sheets/jump-*.jpg`: 10 fps, 3 s around each jump, read left to right, top to bottom; `*/cfr60.mp4`)

- **One leap is visible: light, about t=62.4 s, just before swipe 3 (tracking 0).** The screen goes from the Release manager "Ship without it" card and the 25m Weekly digest card to "Send the weekly digest 1h" at the top, with the Reminder 9:42 AM rows. That is the Weekly digest leap: the +928.3 jump at 62.599 s, through UIKit `_restoreOrAdjust…`, with no hold().
- Every other pair, including hold()'s legs at 99–120 s in dark, leaves the frames static. The excursions stay inside one layout pass.
- Caveat: each breakpoint callback pauses the main thread for about 70–90 ms, which stretches that pass. Whether these legs get drawn without lldb has to be judged from 2d546b94's undebugged videos (`pr-13032/trace-mainfeed/`).
- My times (62–68 s around swipe 3, 99–120 s) fall in the window of 2d546b94's h5fee/m5fee jumps (69.7–125.9 s, swipe N3→N4). I did not do a frame-by-frame match against their videos.

Timing: `t` is seconds since the app process started (pstart). Video time = t + (start_epoch − rec-start), about 13.2 s.
