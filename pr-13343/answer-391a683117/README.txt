Full answer.yaml from 391a683117 (agent/ios-r2-due-reminder-mini), Rig iPhone Duo r2ans clone (466x678), iOS 27.2,
--config maestro/config.yaml, CI's Duo env (FLOATING_TABS=false DYNAMIC_ISLAND=false ROTATES=false SIDE_RAIL=true), fixture, guard absent every run.
Apps: R2 = 697f6e5906 JS, main = 77c2f2992f JS, each bundled over a copy of Vmain-dd0a15bd4a.app (fp 4b20c4c3).
Frames are idb describe-all, Duo points [x1,y1,x2,y2]; each run's readings.txt / timeline.txt hold the moments and the PNG/JSON beside them.

run                   result  field before tap      banner              composer            tap        value after "20"
f391b-r2-light        PASS    [76,197,354,221]      [50,258,329,297]    [18,305,364,349]    (215,209)  20
f391-r2-dark          PASS    [76,197,354,221]      [50,258,329,297]    [18,305,364,349]    (215,209)  20
f391b-main-light      PASS    [76,210,354,234]      [50,258,329,297]    [18,305,364,349]    (215,222)  20
f391-main-dark        PASS    [76,210,354,234]      [50,258,329,297]    [18,305,364,349]    (215,222)  20
f391-r2-light         PASS    (no frames: AX tree empty on the clone until a reboot at 10:34Z)    (215,209)  "20" assert passed
f391-main-light       PASS    (no frames, same)                                                   (215,222)  "20" assert passed
f391-neg-main-light   FAIL at the new assertVisible (step 169), as intended: old 50%,40%->50%,30% drag, field stays [76,332,354,356], under the composer, below the banner.
The new assertVisible (id answer-field-... above "Write a number in ...") passed in every fix run.
