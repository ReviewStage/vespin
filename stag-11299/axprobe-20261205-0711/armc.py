import sys, time
sys.argv = [sys.argv[0], sys.argv[1], "C", "0", "0"]
src = open(__file__.replace("armc.py", "axprobe.py")).read().replace("\nmain()\n", "\n")
exec(compile(src, "axprobe.py", "exec"))


def series(cycle, tag):
    t0 = time.time()
    for at in (4, 10, 20, 40, 60):
        time.sleep(max(0, at - (time.time() - t0)))
        if not probe(cycle, "series", VESPIN, "%s-t%d" % (tag, at))["empty"]:
            return at
    return None


def relaunch():
    launch_vespin()


for c in (1, 2):
    reboot()
    orient(VESPIN, "PORTRAIT")
    relaunch()
    time.sleep(4)
    probe(c, "series", VESPIN, "c%d-first-launch" % c)
    relaunch()
    log("C%d relaunch without rotation" % c, series(c, "c%d-relaunch-norotate" % c))
    relaunch()
    log("C%d second relaunch without rotation" % c, series(c, "c%d-relaunch2-norotate" % c))
    orient(VESPIN, "LANDSCAPE_LEFT")
    orient(VESPIN, "PORTRAIT")
    time.sleep(3)
    probe(c, "series", VESPIN, "c%d-after-rotations" % c)
    relaunch()
    log("C%d relaunch after rotations" % c, series(c, "c%d-relaunch-after-rotate" % c))
log("DONE C")
