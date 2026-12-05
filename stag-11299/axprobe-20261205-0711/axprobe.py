import json, os, subprocess, sys, time, datetime

U = sys.argv[1]
ARM = sys.argv[2]
CYCLES = int(sys.argv[3])
LIMIT_S = int(sys.argv[4])
OUT = os.path.expanduser("~/vespin-mini-rig/out/axprobe")
PROBES = OUT + "/probes.jsonl"
STATE = OUT + "/state-%s.json" % ARM
VESPIN = "dev.vespin.ios"
PREFS = "com.apple.Preferences"
SAFARI = "com.apple.mobilesafari"
HARD_STOP = datetime.datetime(2026, 12, 5, 8, 55, tzinfo=datetime.timezone.utc)
COUNTS = {"probes": 0, "empty": 0, "empty_after_launch": 0, "empty_after_landscape": 0,
          "empty_after_portrait": 0, "reboots": 0, "cycles": 0, "empty_states": 0}


def now():
    return datetime.datetime.now(datetime.timezone.utc)


def log(*a):
    print(now().strftime("%H:%M:%S"), *a, flush=True)


def run(*cmd, timeout=180):
    try:
        return subprocess.run(list(cmd), capture_output=True, text=True, timeout=timeout)
    except subprocess.TimeoutExpired:
        log("TIMEOUT", cmd)
        return None


def save_state(extra=None):
    d = dict(COUNTS, arm=ARM, updated=now().isoformat())
    if extra:
        d.update(extra)
    with open(STATE, "w") as f:
        json.dump(d, f, indent=1)


def probe(cycle, step, app, tag=None):
    r = run("idb", "ui", "describe-all", "--udid", U, "--json", timeout=60)
    raw = r.stdout if r else ""
    rec = {"ts": now().isoformat(), "arm": ARM, "cycle": cycle, "step": step, "front": app}
    if tag:
        rec["tag"] = tag
    try:
        data = json.loads(raw)
    except Exception:
        try:
            data = [json.loads(l) for l in raw.splitlines() if l.strip()]
        except Exception:
            data = None
    if not data:
        rec.update(frame=None, label=None, count=0, empty=True, err=(r.stderr[-300:] if r else "timeout"))
    else:
        root = next((e for e in data if e.get("type") == "Application"), data[0])
        fr = root.get("frame") or {}
        zero = not fr or (fr.get("width", 0) == 0 or fr.get("height", 0) == 0)
        rec.update(frame=fr, label=root.get("AXLabel"), type=root.get("type"), count=len(data),
                   empty=bool(zero or len(data) <= 1))
    with open(PROBES, "a") as f:
        f.write(json.dumps(rec) + "\n")
    if not tag:
        COUNTS["probes"] += 1
        if rec["empty"]:
            COUNTS["empty"] += 1
            COUNTS["empty_after_" + step] += 1
    log("probe", ARM, cycle, step, app, tag or "", rec.get("frame"), rec.get("label"), rec["count"],
        "EMPTY" if rec["empty"] else "ok")
    return rec


def flow(app_id, orientation):
    path = "%s/orient-%s-%s.yaml" % (OUT, app_id, orientation)
    if not os.path.exists(path):
        with open(path, "w") as f:
            f.write("appId: %s\n---\n- setOrientation: %s\n- waitForAnimationToEnd\n" % (app_id, orientation))
    return path


def orient(app_id, orientation):
    r = run("maestro", "--udid", U, "test", "--test-output-dir", "/tmp/axprobe-orient", flow(app_id, orientation),
            timeout=120)
    ok = r is not None and r.returncode == 0
    log("orient", app_id, orientation, "ok" if ok else "FAILED")
    return ok


def launch(app_id, *args):
    run("xcrun", "simctl", "terminate", U, app_id)
    run("xcrun", "simctl", "launch", U, app_id, *args)


def launch_vespin():
    launch(VESPIN, "-fixture", "inbox")


def reboot():
    log("reboot")
    run("xcrun", "simctl", "shutdown", U, timeout=120)
    run("xcrun", "simctl", "boot", U, timeout=120)
    run("xcrun", "simctl", "bootstatus", U, "-b", timeout=300)
    time.sleep(5)
    subprocess.run("pkill -f 'idb_companion --udid %s'; rm -f /tmp/idb/%s_companion.sock; idb connect %s" % (U, U, U),
                   shell=True, capture_output=True)
    time.sleep(2)
    COUNTS["reboots"] += 1


def xctest_view(n):
    r = run("maestro", "--udid", U, "hierarchy", timeout=180)
    path = "%s/xctest-%d.json" % (OUT, n)
    with open(path, "w") as f:
        f.write(r.stdout if r else "")
    texts = []
    nodes = 0
    try:
        def walk(node):
            nonlocal nodes
            nodes += 1
            a = node.get("attributes") or {}
            for k in ("text", "accessibilityText", "hintText", "resource-id"):
                if a.get(k):
                    texts.append(a[k])
            for ch in node.get("children") or []:
                walk(ch)
        walk(json.loads(r.stdout))
    except Exception as e:
        log("xctest parse failed", e)
    summary = {"nodes": nodes, "labeled": len(texts), "sample": texts[:25]}
    log("xctest", path, json.dumps(summary))
    return summary


def ax_log(n):
    cmd = ("xcrun simctl spawn %s log show --last 3m --style compact --predicate "
           "'process == \"backboardd\" OR process == \"AXRuntime\" OR eventMessage CONTAINS[c] \"accessibility\"' "
           "| tail -300 > %s/ax-log-%d.txt" % (U, OUT, n))
    subprocess.run(cmd, shell=True, timeout=240)
    log("ax-log", n)


def investigate(cycle, n):
    tag = "state%d" % n
    findings = {}
    launch(PREFS)
    time.sleep(3)
    findings["a_prefs"] = probe(cycle, "investigate", PREFS, tag + "-a-prefs")
    orient(PREFS, "LANDSCAPE_LEFT")
    time.sleep(3)
    findings["a_prefs_rotated"] = probe(cycle, "investigate", PREFS, tag + "-a-prefs-rotated")
    orient(PREFS, "PORTRAIT")
    launch(SAFARI)
    time.sleep(3)
    findings["b_safari"] = probe(cycle, "investigate", SAFARI, tag + "-b-safari")
    launch_vespin()
    time.sleep(4)
    findings["c_vespin_relaunch"] = probe(cycle, "investigate", VESPIN, tag + "-c-vespin")
    findings["d_xctest"] = xctest_view(n)
    findings["d_idb_after_xctest"] = probe(cycle, "investigate", VESPIN, tag + "-d-idb-after-xctest")
    ax_log(n)
    with open("%s/investigate-%d.json" % (OUT, n), "w") as f:
        json.dump(findings, f, indent=1)


def on_empty(cycle):
    COUNTS["empty_states"] += 1
    n = COUNTS["empty_states"]
    log("EMPTY STATE", n)
    if n <= 2:
        investigate(cycle, n)
    reboot()
    orient(VESPIN if ARM == "A" else PREFS, "PORTRAIT")


def main():
    app = VESPIN if ARM == "A" else PREFS
    start = time.time()
    if ARM == "B":
        reboot()
    orient(app, "PORTRAIT")
    for c in range(1, CYCLES + 1):
        if time.time() - start > LIMIT_S or now() >= HARD_STOP:
            log("time limit")
            break
        COUNTS["cycles"] = c
        if ARM == "A":
            launch_vespin()
        else:
            launch(PREFS)
        time.sleep(4)
        if probe(c, "launch", app)["empty"]:
            on_empty(c)
            save_state()
            continue
        orient(app, "LANDSCAPE_LEFT")
        time.sleep(3)
        if probe(c, "landscape", app)["empty"]:
            on_empty(c)
            save_state()
            continue
        orient(app, "PORTRAIT")
        time.sleep(3)
        if probe(c, "portrait", app)["empty"]:
            on_empty(c)
        save_state()
    save_state({"done": True, "elapsed_s": int(time.time() - start)})
    log("DONE", json.dumps(COUNTS))


main()
