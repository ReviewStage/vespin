import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "@effect/vitest";

const SCRIPT = join(import.meta.dirname, "../../../../apps/host/scripts/vespin-host.sh");

const FAKE_NODE = `#!/bin/sh
printf '%s\\n' "$2" >> "$FAKE_CALLS"
case "$2" in
  count-vms) printf '%s\\n' "$FAKE_LISTED" ;;
  delete-vms) exit "$FAKE_DELETE_EXIT" ;;
  stop-vms) exit "$FAKE_STOP_EXIT" ;;
esac
`;

const FAKE_TOOLS = {
  uname: "#!/bin/sh\nprintf 'Linux\\n'\n",
  systemctl: "#!/bin/sh\n[ \"$2\" = is-active ] && printf 'inactive\\n'\nexit 0\n",
  loginctl: "#!/bin/sh\nexit 0\n",
} as const;

const folders: string[] = [];

afterEach(() => {
  for (const made of folders.splice(0)) rmSync(made, { recursive: true, force: true });
});

const executable = (file: string, contents: string) => {
  writeFileSync(file, contents);
  chmodSync(file, 0o755);
};

const installed = () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "vespin-host-uninstall-")));
  folders.push(home);
  const release = join(home, ".local/share/vespin-host/versions/1.0.0");
  const state = join(home, ".local/state/vespin-host");
  const tools = join(home, "tools");

  for (const made of [join(release, "bin"), join(release, "node/bin"), state, tools]) {
    mkdirSync(made, { recursive: true });
  }

  copyFileSync(SCRIPT, join(release, "bin/vespin-host"));
  chmodSync(join(release, "bin/vespin-host"), 0o755);
  executable(join(release, "node/bin/node"), FAKE_NODE);

  for (const [name, contents] of Object.entries(FAKE_TOOLS)) {
    executable(join(tools, name), contents);
  }

  writeFileSync(join(state, "device.json"), "{}");

  const uninstall = (
    flags: readonly string[],
    smolvm: { listed: number; deleteExit: number; stopExit?: number },
  ) => {
    const calls = join(home, "calls");

    const ran = spawnSync(join(release, "bin/vespin-host"), ["uninstall", ...flags], {
      env: {
        HOME: home,
        PATH: `${tools}:${process.env.PATH ?? ""}`,
        FAKE_CALLS: calls,
        FAKE_LISTED: String(smolvm.listed),
        FAKE_DELETE_EXIT: String(smolvm.deleteExit),
        FAKE_STOP_EXIT: String(smolvm.stopExit ?? 0),
      },
      stdio: ["ignore", "pipe", "pipe"],
      encoding: "utf8",
    });

    return { ...ran, calls: readFileSync(calls, "utf8").trim().split("\n") };
  };

  return { home, release, state, uninstall };
};

describe("the host's uninstall", () => {
  it("keeps its record and state, and does not leave, while smolVM still lists a VM it could not delete", () => {
    const host = installed();

    const ran = host.uninstall([], { listed: 1, deleteExit: 1 });

    expect(ran.status).toBe(0);
    expect(ran.calls).toEqual(["count-vms", "delete-vms", "count-vms"]);
    expect(existsSync(join(host.state, "device.json"))).toBe(true);
    expect(existsSync(host.release)).toBe(false);
    expect(ran.stdout).toContain("smolVM still lists VMs Vespin host ran agents in (1)");
    expect(ran.stdout).toContain("vespin-host uninstall --remove");
  });

  it("stops its VMs, deleting none, and keeps its record and the state they live in when its agents are kept", () => {
    const host = installed();

    const ran = host.uninstall(["--keep-agents"], { listed: 2, deleteExit: 0 });

    expect(ran.status).toBe(0);
    expect(ran.calls).toEqual(["count-vms", "stop-vms", "count-vms"]);
    expect(existsSync(join(host.state, "device.json"))).toBe(true);
    expect(ran.stdout).toContain("A paused one stays paused");
  });

  it("does not call kept VMs stopped when smolVM could not stop them", () => {
    const host = installed();

    const ran = host.uninstall(["--keep-agents"], { listed: 1, deleteExit: 0, stopExit: 1 });

    expect(existsSync(host.state)).toBe(true);
    expect(ran.stdout).toContain("not every one stopped");
  });

  it("removes its state but its record once smolVM lists no VM, so installing again reconnects as the same machine", () => {
    const host = installed();
    writeFileSync(join(host.state, "status.json"), "{}");

    const ran = host.uninstall([], { listed: 0, deleteExit: 0 });

    expect(ran.status).toBe(0);
    expect(ran.calls).not.toContain("leave");
    expect(readdirSync(host.state)).toEqual(["device.json"]);
  });

  it("keeps which agents' folders are its own beside its record when their folders are kept", () => {
    const host = installed();
    mkdirSync(join(host.state, "owned-agents"));
    writeFileSync(join(host.state, "owned-agents/agent-1"), "");
    writeFileSync(join(host.state, "status.json"), "{}");

    host.uninstall(["--keep-agents"], { listed: 0, deleteExit: 0 });

    expect(readdirSync(host.state).sort()).toEqual(["device.json", "owned-agents"]);
    expect(readdirSync(join(host.state, "owned-agents"))).toEqual(["agent-1"]);
  });

  it("leaves the service and removes its whole state once smolVM lists no VM when asked to remove", () => {
    const host = installed();

    const ran = host.uninstall(["--keep-agents", "--remove"], { listed: 0, deleteExit: 0 });

    expect(ran.status).toBe(0);
    expect(ran.calls).toEqual(["count-vms", "stop-vms", "count-vms", "leave"]);
    expect(existsSync(host.state)).toBe(false);
    expect(ran.stdout).toContain("removed from this account and from Vespin");
  });

  it("leaves the service and drops its record, keeping the state of a VM it could not delete, when asked to remove", () => {
    const host = installed();

    const ran = host.uninstall(["--remove"], { listed: 1, deleteExit: 1 });

    expect(ran.calls).toEqual(["count-vms", "delete-vms", "count-vms", "leave"]);
    expect(existsSync(host.state)).toBe(true);
    expect(existsSync(join(host.state, "device.json"))).toBe(false);
  });
});
