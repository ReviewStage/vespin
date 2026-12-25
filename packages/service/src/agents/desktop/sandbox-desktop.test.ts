import { expect, it } from "@effect/vitest";
import type { DatabaseServices } from "@repo/database/core/query";
import { adoptedSessionSandbox } from "@repo/database/models/agent-session-sandboxes";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "@repo/database/testing";
import { type CommandRun, SandboxRegistry } from "@repo/sandbox";
import { MEMORY_PROVIDER, memorySandbox, sandboxRegistryOver } from "@repo/sandbox/testing";
import { Context, Effect } from "effect";
import { FAKE_IMAGE } from "../../testing/agent-browser-fake.js";
import { DESKTOP_REFUSAL, DESKTOP_UNREACHABLE, sandboxDesktopOver } from "./sandbox-desktop.js";

const SESSION = "wrun_desktop_fixture";

const SANDBOX_NAME = "agent-sandbox-desktop-fixture";

const BUS = "unix:path=/tmp/dbus-fixture,guid=0123456789abcdef";

const desktopAnswering = (answer: CommandRun) =>
  Effect.gen(function* () {
    const owner = yield* openAccount;
    const agentId = yield* openAgentOnOwnTask(owner, yield* openWorkspace(owner));
    yield* adoptedSessionSandbox(
      { sessionId: SESSION, agentId, recordedAt: new Date(0) },
      { provider: MEMORY_PROVIDER, namespace: "", instanceId: SANDBOX_NAME },
    );
    const sandbox = memorySandbox({ run: () => answer });
    sandbox.stand({ name: SANDBOX_NAME });

    return {
      desktop: sandboxDesktopOver(
        FAKE_IMAGE,
        Context.add(
          yield* Effect.context<DatabaseServices>(),
          SandboxRegistry,
          sandboxRegistryOver(sandbox.service),
        ),
      ),
      lastArg: () => sandbox.state.commands.at(-1)?.ask.args.at(-1),
      ranCount: () => sandbox.state.commands.length,
    };
  });

const ok = (stdout: string): CommandRun => ({ exitCode: 0, stdout, stderr: "" });

it.layer(getTestDB())("sandbox desktop", (it) => {
  it.effect.each([
    ["started", true],
    ["attached", false],
  ] as const)("answers %s with the display's environment", ([word, started]) =>
    Effect.gen(function* () {
      const { desktop } = yield* desktopAnswering(ok(`${word}\n${BUS}\n`));

      const standing = yield* desktop.ensure(SESSION);

      expect(standing.started).toBe(started);
      expect(standing.environment).toEqual({
        DISPLAY: ":78",
        ELECTRON_DISABLE_SANDBOX: "1",
        DBUS_SESSION_BUS_ADDRESS: BUS,
      });
    }),
  );

  it.effect("is unreachable as unavailable for a session placed on no sandbox", () =>
    Effect.gen(function* () {
      const { desktop } = yield* desktopAnswering(ok(`started\n${BUS}\n`));

      const failure = yield* Effect.flip(desktop.ensure("wrun_desktop_unplaced"));

      expect(failure).toMatchObject({ reason: DESKTOP_UNREACHABLE.SANDBOX_UNAVAILABLE });
    }),
  );

  it.effect("says the window manager did not start", () =>
    Effect.gen(function* () {
      const { desktop } = yield* desktopAnswering({ exitCode: 5, stdout: "", stderr: "" });

      const failure = yield* Effect.flip(desktop.ensure(SESSION));

      expect(failure).toMatchObject({ reason: DESKTOP_UNREACHABLE.NO_WINDOW_MANAGER });
    }),
  );

  it.effect.each([
    ["cmd+shift+page_up", "ctrl+shift+Prior"],
    ["Return", "Return"],
    ["option+F4", "alt+F4"],
    ["control+;", "ctrl+semicolon"],
  ] as const)("presses %s as the keysym chord %s", ([key, chord]) =>
    Effect.gen(function* () {
      const { desktop, lastArg } = yield* desktopAnswering(ok(""));

      yield* desktop.pressKey(SESSION, key);

      expect(lastArg()).toBe(chord);
    }),
  );

  it.effect("refuses a key it does not know without running anything", () =>
    Effect.gen(function* () {
      const { desktop, ranCount } = yield* desktopAnswering(ok(""));

      const failure = yield* Effect.flip(desktop.pressKey(SESSION, "hyper+x"));

      expect(failure).toMatchObject({ reason: DESKTOP_REFUSAL.UNKNOWN_KEY, subject: "hyper" });
      expect(ranCount()).toBe(0);
    }),
  );

  it.effect("lists windows with titles that hold spaces or nothing, leaving out the taskbar", () =>
    Effect.gen(function* () {
      const { desktop } = yield* desktopAnswering(
        ok(
          "0x00400008 -1 1392   tint2.Tint2           sandbox tint2\n" +
            "0x0040000c  0 3487   electron.Electron     sandbox Vespin — Task one\n" +
            "0x00600003  0 0      N/A                   N/A\n",
        ),
      );

      const windows = yield* desktop.listWindows(SESSION);

      expect(windows).toEqual([
        { id: "0x0040000c", pid: 3487, wmClass: "electron.Electron", title: "Vespin — Task one" },
        { id: "0x00600003", pid: 0, wmClass: "N/A", title: "" },
      ]);
    }),
  );

  it.effect("says a failed window listing as a sentence", () =>
    Effect.gen(function* () {
      const { desktop } = yield* desktopAnswering({ exitCode: 1, stdout: "", stderr: "" });

      const failure = yield* Effect.flip(desktop.listWindows(SESSION));

      expect(failure.message).toBe("the desktop could not list its windows");
    }),
  );
});
