#13032 main-feed video runs, Mac Mini, Dec 6 2026 08:53-09:20 UTC
h5fee = Vpr13032-on5fee (merge 60bb9def2d) copy; m5fee = Vmain-5feec86d5f copy. No build.
Flow rig-main-feed.yaml (fixture inbox, dueReminder true, no landThreads, 10 one-way 2 s swipes), iPhone 18 Pro 27.2 (42E2A76B), one simulator, no debugger, simctl recordVideo -> cfr60.
Each run started under a 1-minute load of 10 (start/end in frames.txt). Simulator shut down 09:20:22 UTC; no hard stop needed.

Jumps over ~0.5 screen (frame = cfr60 index; s = since app launch, +-1 s video clock):
h5fee-light-r1  6129-6158 (85.8 s)  FORWARD >0.75 screen, 3 blank frames 6135-6137; DNS-steps card -> "The test plan I followed / Usage alerts / Build teammate invitations"; then ~0.3 back
h5fee-light-r2  6226-6238 (88.7 s)  FORWARD >0.75 screen, 3 blank frames 6232-6234; same from/to text as r1
h5fee-dark-r1   8427-8444 (125.9 s) BACK, borderline: two one-frame hops of 123 and 131 px of 434 (tracker -0.62), OCR -0.32 (3 shared lines); Release manager 31m -> invite rules text
m5fee-light-r1  6155-6275, one-frame 6181 (88.7 s) FORWARD >0.75 screen; DNS-steps card -> "The recording is under this... Grace Hopper reviewed the flow"
m5fee-light-r2  4971-5093, fast 5083-5090 (69.7 s) FORWARD >0.75 screen; Weekly digest email card -> "The test plan I followed / Usage alerts"
m5fee-dark-r1   3590 (44.6 s) FORWARD +0.53 (one frame, OCR +0.53)
m5fee-dark-r1   4846-4853 (65.5 s) FORWARD >0.75 screen, 2 blank frames 4851-4852; DNS-steps card -> "accepted page: The recording..."; holdsPlace -42.0 pt 1.3 s later (66.8 s)
Totals: h5fee 2 forward + 1 borderline back in 3 runs; m5fee 4 forward in 3 runs.
holdsPlace/keepsFieldInView: one line in 6 runs (m5fee dark, -42.0 pt); none on h5fee. Same capture showed the inbox-feed lines earlier (positive control).
Each run folder: sheets (every 6th frame, +-1 s around each event, index.txt) and frames.txt (load, launch, holds, per-swipe moves, events, OCR check).
