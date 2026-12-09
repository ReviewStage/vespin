Try 2 (flows at 78af74db67) on Dean's Mac Mini. R2 = 69c2ce774b JS (identical app JS) bundled over a native Release build of dd0a15bd4a; main = that base as built. Each flow run in full with try 2's flow files, Maestro --config maestro/config.yaml.
iphone18pro-*: Rig iPhone 18 Pro r2rem (iOS 27.2). duo-*: Rig iPhone Duo r2rem (iOS 27.2, 466x678 pt).
tapN-before / tapN-after1.5s: simctl screenshot + idb hierarchy just before Maestro's "3 replies" tap and 1.5 s after; readings.txt has the y of "3 replies" etc. taps.txt: Maestro's own aim.
duo-*-r2-*: failed in scroll-in CLEAR before any tap; maestro-at-failure.* is Maestro's own failure dump; track-3-replies.txt is every idb dump's y of "3 replies".
