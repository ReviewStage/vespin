notification/open.yaml on R2 697f6e5906 (JS over Vmain-dd0a15bd4a), Rig iPhone Duo r2ans clone, light, fixture, CI env (FLOATING_TABS=false).
FAILED at step 12: extendedWaitUntil visible "The member who sent it" (15 s).
Before it: the notification "Who can withdraw an invite?" was visible in Notification Center (maestro-notification-center.png), swipe RIGHT on it COMPLETED, optional tapOn id swipe-action-button-identifier WARNED (not found).
At failure the app is up on the Inbox list, not the thread: the text only appears inside the row's "Pick one · The member who sent it, Any admin, Both" label (element-frames-at-failure.txt).
notification/open-manager.yaml passed in the same round.

Rerun 11:14-11:16Z, same round (uninstall, install, allow, background.yaml, simctl push ask.apns, open.yaml): R2 FAIL and main 77c2f2992f FAIL at the same step,
so this is shared with main (rig/flow on this Duo clone), not R2. See ../notification-open-rerun-r2 and ../notification-open-rerun-main.
