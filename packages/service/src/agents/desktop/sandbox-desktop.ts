import { PLAYWRIGHT_PIN } from "@repo/agent-runner/pins";
import type { DatabaseServices } from "@repo/database/core/query";
import {
  COMPUTER_MOUSE_BUTTON,
  COMPUTER_SCROLL_DIRECTION,
} from "@repo/features/machine-command-wire";
import type { RecordingMarkInput } from "@repo/features/recording-wire";
import type {
  CommandAsk,
  CommandRun,
  SandboxRegistry,
  SandboxRunning,
  SandboxService,
} from "@repo/sandbox";
import { Context, Data, Effect, Layer, Result } from "effect";
import type { ReservedUpload } from "../../storage/attachment-uploads.js";
import type { BlobStoreFailure } from "../../storage/blob-store.js";
import {
  runningAgentSandbox,
  SANDBOX_UNREACHABLE,
  SANDBOX_UNREACHABLE_MESSAGE,
} from "../agent-sandbox-running.js";
import {
  locateRecording,
  markRecording,
  type RecordingMarkResult,
  type RecordingStart,
  recordingMarkOf,
  recordingStartOf,
  stopRecording,
} from "../browser/sandbox-recorder.js";
import { AgentImage, type AgentImageService } from "../coder-host/agent-image.js";
import { sessionPlacedSandbox } from "../sandbox-placement.js";
import { readSandboxRecording, type SandboxRecordingRead } from "../sandbox-recording-read.js";
import { LINK_SANDBOX_STATE_FOLDER, SANDBOX_STATE_FOLDER } from "../sandbox-state-folder.js";
import { desktopRecordingVideo, startDesktopRecording } from "./desktop-recorder.js";

export const SANDBOX_DESKTOP = {
  DISPLAY: 78,
  WIDTH: 1280,
  HEIGHT: 800,
  STATE_DIRECTORY: `${SANDBOX_STATE_FOLDER}/desktop`,
  LOCK_WAIT_SECONDS: 60,
  DISPLAY_WAIT_TENTHS: 50,
  WINDOW_MANAGER_WAIT_TENTHS: 100,
  TASKBAR_WAIT_TENTHS: 50,
  BACKGROUND: "#2b2d31",
  ACTIVATE_WAIT_SECONDS: 5,
  TYPE_DELAY_MS: 8,
  CLICK_DELAY_MS: 80,
  SCROLL_DELAY_MS: 30,
} as const;

const RECORDED_DISPLAY = {
  display: SANDBOX_DESKTOP.DISPLAY,
  width: SANDBOX_DESKTOP.WIDTH,
  height: SANDBOX_DESKTOP.HEIGHT,
  stateDirectory: SANDBOX_DESKTOP.STATE_DIRECTORY,
} as const;

export const DESKTOP_ELECTRON_FLAGS = [
  "--no-sandbox",
  "--disable-gpu",
  "--disable-dev-shm-usage",
] as const;

export const DESKTOP_TASKBAR_CLASS = "tint2.Tint2";

const TASKBAR_CONFIG = [
  "rounded = 0",
  "border_width = 0",
  "background_color = #1f2024 100",
  "border_color = #000000 0",
  "panel_items = LT",
  "panel_size = 100% 36",
  "panel_position = bottom center horizontal",
  "panel_padding = 6 0 6",
  "panel_background_id = 1",
  "wm_menu = 0",
  "launcher_icon_size = 24",
  "launcher_padding = 6 6 6",
  "launcher_tooltip = 1",
  "taskbar_name = 1",
  "taskbar_name_font_color = #e3e3e3 100",
  "task_text = 1",
  "task_icon = 1",
  "task_maximum_size = 200 32",
].join("\n");

const TERMINAL_COMMAND = "xterm -fa Monospace -fs 11 -bg rgb:1f/20/24 -fg rgb:e3/e3/e3";

const TERMINAL_ICON = "/usr/share/pixmaps/xterm-color_48x48.xpm";

const DESKTOP_BROWSER_FLAGS = [
  "--no-first-run",
  "--no-default-browser-check",
  ...DESKTOP_ELECTRON_FLAGS,
] as const;

const DESKTOP_EXIT = {
  LOCKED: 3,
  NO_DISPLAY: 4,
  NO_WINDOW_MANAGER: 5,
  NO_WINDOW: 10,
  OFF_SCREEN: 11,
} as const;

const DESKTOP_START_OUTPUT = { ATTACHED: "attached", STARTED: "started" } as const;

const DESKTOP_VERB = {
  ENSURE: "ensure",
  WINDOWS: "windows",
  SHOT: "shot",
  ACTIVATE: "activate",
  MOVE: "move",
  CLICK: "click",
  SCROLL: "scroll",
  DOWN: "down",
  UP: "up",
  TYPE: "type",
  KEY: "key",
} as const;

type DesktopVerb = (typeof DESKTOP_VERB)[keyof typeof DESKTOP_VERB];

type ComputerMouseButton = (typeof COMPUTER_MOUSE_BUTTON)[keyof typeof COMPUTER_MOUSE_BUTTON];

type ComputerScrollDirection =
  (typeof COMPUTER_SCROLL_DIRECTION)[keyof typeof COMPUTER_SCROLL_DIRECTION];

const X_BUTTON = {
  [COMPUTER_MOUSE_BUTTON.LEFT]: 1,
  [COMPUTER_MOUSE_BUTTON.MIDDLE]: 2,
  [COMPUTER_MOUSE_BUTTON.RIGHT]: 3,
} as const satisfies Record<ComputerMouseButton, number>;

const X_WHEEL = {
  [COMPUTER_SCROLL_DIRECTION.UP]: 4,
  [COMPUTER_SCROLL_DIRECTION.DOWN]: 5,
  [COMPUTER_SCROLL_DIRECTION.LEFT]: 6,
  [COMPUTER_SCROLL_DIRECTION.RIGHT]: 7,
} as const satisfies Record<ComputerScrollDirection, number>;

const KEYSYMS: ReadonlyMap<string, string> = new Map([
  ..."abcdefghijklmnopqrstuvwxyz0123456789".split("").map((key): [string, string] => [key, key]),
  ["=", "equal"],
  ["-", "minus"],
  ["]", "bracketright"],
  ["[", "bracketleft"],
  ["'", "apostrophe"],
  [";", "semicolon"],
  ["\\", "backslash"],
  [",", "comma"],
  ["/", "slash"],
  [".", "period"],
  ["`", "grave"],
  ["return", "Return"],
  ["enter", "Return"],
  ["kp_enter", "KP_Enter"],
  ["tab", "Tab"],
  ["space", "space"],
  ["backspace", "BackSpace"],
  ["delete", "Delete"],
  ["escape", "Escape"],
  ["esc", "Escape"],
  ["left", "Left"],
  ["right", "Right"],
  ["down", "Down"],
  ["up", "Up"],
  ["home", "Home"],
  ["end", "End"],
  ["page_up", "Prior"],
  ["prior", "Prior"],
  ["page_down", "Next"],
  ["next", "Next"],
  ...Array.from({ length: 12 }, (_, at): [string, string] => [`f${at + 1}`, `F${at + 1}`]),
]);

const MODIFIER_KEYSYMS: ReadonlyMap<string, string> = new Map([
  ["super", "ctrl"],
  ["cmd", "ctrl"],
  ["command", "ctrl"],
  ["meta", "ctrl"],
  ["ctrl", "ctrl"],
  ["control", "ctrl"],
  ["alt", "alt"],
  ["option", "alt"],
  ["shift", "shift"],
]);

const WINDOW_ID = /^0x[0-9a-f]+$/i;

const WMCTRL_LINE = /^(0x[0-9a-f]+)\s+-?\d+\s+(\d+)\s+(\S+)\s+\S+(?: (.*))?$/i;

const DESKTOP_SCRIPT = [
  "set -u -o pipefail",
  'display="$1" width="$2" height="$3" state="$HOME/$4" verb="$5"',
  "shift 5",
  `(cd "$HOME" && ${LINK_SANDBOX_STATE_FOLDER})`,
  'mkdir -p "$state" && chmod 700 "$state"',
  'export DISPLAY=":$display"',
  'exec 9>"$state/start.lock"',
  `flock -E ${DESKTOP_EXIT.LOCKED} -w ${SANDBOX_DESKTOP.LOCK_WAIT_SECONDS} 9 || exit`,
  'alive() { [ -n "$1" ] && [ "$(cat "/proc/$1/comm" 2>/dev/null)" = "$2" ]; }',
  `word=${DESKTOP_START_OUTPUT.ATTACHED}`,
  'if ! alive "$(tr -d " " 2>/dev/null <"/tmp/.X$display-lock")" Xvfb; then',
  '  rm -f "/tmp/.X$display-lock" "/tmp/.X11-unix/X$display" "$state/openbox.pid"',
  '  setsid Xvfb ":$display" -screen 0 "$width"x"$height"x24 -nolisten tcp >"$state/xvfb.log" 2>&1 </dev/null 9>&- &',
  `  word=${DESKTOP_START_OUTPUT.STARTED}`,
  "fi",
  "tries=0",
  'until [ -S "/tmp/.X11-unix/X$display" ]; do',
  `  tries=$((tries + 1)); [ "$tries" -le ${SANDBOX_DESKTOP.DISPLAY_WAIT_TENTHS} ] || { echo 'Xvfb did not start' >&2; exit ${DESKTOP_EXIT.NO_DISPLAY}; }`,
  "  sleep 0.1",
  "done",
  'if ! alive "$(cat "$state/openbox.pid" 2>/dev/null)" openbox; then',
  '  rm -f "$state/openbox.pid" "$state/dbus-address"',
  `  setsid dbus-run-session -- sh -c 'printf "%s" "$DBUS_SESSION_BUS_ADDRESS" >"$1/dbus-address"; echo "$$" >"$1/openbox.pid"; exec openbox' desktop-session "$state" >"$state/openbox.log" 2>&1 </dev/null 9>&- &`,
  `  word=${DESKTOP_START_OUTPUT.STARTED}`,
  "  repainted=yes",
  "fi",
  "tries=0",
  'until [ -s "$state/dbus-address" ] && wmctrl -m >/dev/null 2>&1; do',
  `  tries=$((tries + 1)); [ "$tries" -le ${SANDBOX_DESKTOP.WINDOW_MANAGER_WAIT_TENTHS} ] || { echo 'openbox did not start' >&2; tail -n 20 "$state/openbox.log" >&2; exit ${DESKTOP_EXIT.NO_WINDOW_MANAGER}; }`,
  "  sleep 0.1",
  "done",
  "taskbar_wait=0",
  'if command -v tint2 >/dev/null && ! alive "$(cat "$state/tint2.pid" 2>/dev/null)" tint2; then',
  `  printf '[Desktop Entry]\\nType=Application\\nName=Terminal\\nExec=%s\\nIcon=%s\\n' '${TERMINAL_COMMAND}' '${TERMINAL_ICON}' >"$state/terminal.desktop"`,
  `  chrome=$(ls -d ${PLAYWRIGHT_PIN.BROWSERS}/chromium-*/chrome-linux*/chrome 2>/dev/null | sort -V | tail -n 1)`,
  "  {",
  `    printf '%s\\n' '${TASKBAR_CONFIG}' "launcher_item_app = $state/terminal.desktop"`,
  '    if [ -x "$chrome" ]; then',
  `      printf '[Desktop Entry]\\nType=Application\\nName=Browser\\nExec=%s --user-data-dir=%s ${DESKTOP_BROWSER_FLAGS.join(" ")}\\nIcon=%s\\n' "$chrome" "$state/browser-profile" "\${chrome%/*}/product_logo_48.png" >"$state/browser.desktop"`,
  `      printf '%s\\n' "launcher_item_app = $state/browser.desktop"`,
  "    fi",
  '  } >"$state/tint2rc"',
  `  setsid sh -c 'echo "$$" >"$1/tint2.pid"; exec tint2 -c "$1/tint2rc"' desktop-taskbar "$state" >"$state/tint2.log" 2>&1 </dev/null 9>&- &`,
  `  repainted=yes taskbar_wait=${SANDBOX_DESKTOP.TASKBAR_WAIT_TENTHS}`,
  "fi",
  `[ -z "\${repainted:-}" ] || ! command -v xsetroot >/dev/null || xsetroot -solid '${SANDBOX_DESKTOP.BACKGROUND}'`,
  `if { [ "$verb" = ${DESKTOP_VERB.ENSURE} ] || [ "$verb" = ${DESKTOP_VERB.WINDOWS} ]; } && alive "$(cat "$state/tint2.pid" 2>/dev/null)" tint2; then`,
  "  tries=0",
  "  until taskbar=$(xdotool search --classname '^tint2$' 2>/dev/null | head -n 1) && [ -n \"$taskbar\" ]; do",
  '    [ "$tries" -lt "$taskbar_wait" ] || break',
  "    sleep 0.1; tries=$((tries + 1))",
  "  done",
  '  [ -z "$taskbar" ] || xprop -id "$taskbar" -f WM_CLIENT_MACHINE 8s -set WM_CLIENT_MACHINE "$(uname -n)"',
  "fi",
  "exec 9>&-",
  `known() { xwininfo -id "$1" >/dev/null 2>&1 || { echo "no window $1" >&2; exit ${DESKTOP_EXIT.NO_WINDOW}; }; }`,
  "geometry() { printf '%s\\n' \"$info\" | awk -v name=\"$1\" 'index($0, name) == 1 { print $NF; exit }'; }",
  "shot() {",
  '  x=0 y=0 w="$width" h="$height"',
  '  if [ "$#" -gt 0 ]; then',
  `    info=$(xwininfo -id "$1" 2>/dev/null | sed "s/^ *//") || { echo "no window $1" >&2; exit ${DESKTOP_EXIT.NO_WINDOW}; }`,
  `    [ "$(geometry "Map State:")" = IsViewable ] || { echo "window $1 is not shown" >&2; exit ${DESKTOP_EXIT.OFF_SCREEN}; }`,
  '    x=$(geometry "Absolute upper-left X:") y=$(geometry "Absolute upper-left Y:")',
  '    right=$((x + $(geometry "Width:"))) bottom=$((y + $(geometry "Height:")))',
  '    [ "$x" -ge 0 ] || x=0; [ "$y" -ge 0 ] || y=0',
  '    [ "$right" -le "$width" ] || right="$width"; [ "$bottom" -le "$height" ] || bottom="$height"',
  "    w=$((right - x)) h=$((bottom - y))",
  `    [ "$w" -gt 0 ] && [ "$h" -gt 0 ] || { echo "window $1 is off the screen" >&2; exit ${DESKTOP_EXIT.OFF_SCREEN}; }`,
  "  fi",
  '  printf "%s %s %s %s\\n" "$x" "$y" "$w" "$h"',
  '  ffmpeg -nostdin -loglevel error -f x11grab -video_size "$w"x"$h" -i ":$display+$x,$y" -frames:v 1 -c:v png -f image2pipe - | base64 -w 0',
  "}",
  'case "$verb" in',
  `  ${DESKTOP_VERB.ENSURE}) printf "%s\\n%s\\n" "$word" "$(cat "$state/dbus-address")" ;;`,
  `  ${DESKTOP_VERB.WINDOWS}) listed=$(LC_ALL=C wmctrl -lpx 2>"$state/wmctrl.err") || { case "$(cat "$state/wmctrl.err")" in "Cannot get client list properties"*) wmctrl -m >/dev/null 2>&1 || { cat "$state/wmctrl.err" >&2; exit ${DESKTOP_EXIT.NO_WINDOW_MANAGER}; }; listed= ;; *) cat "$state/wmctrl.err" >&2; exit 1 ;; esac; }; [ -z "$listed" ] || printf '%s\\n' "$listed" ;;`,
  `  ${DESKTOP_VERB.SHOT}) shot "$@" ;;`,
  `  ${DESKTOP_VERB.ACTIVATE}) known "$1"; timeout ${SANDBOX_DESKTOP.ACTIVATE_WAIT_SECONDS} xdotool windowactivate --sync "$1" ;;`,
  `  ${DESKTOP_VERB.MOVE}) xdotool mousemove "$1" "$2" ;;`,
  `  ${DESKTOP_VERB.CLICK}) xdotool mousemove "$1" "$2" click --repeat "$4" --delay "$5" "$3" ;;`,
  `  ${DESKTOP_VERB.SCROLL}) xdotool mousemove "$1" "$2" click --repeat "$4" --delay "$5" "$3" ;;`,
  `  ${DESKTOP_VERB.DOWN}) xdotool mousemove "$1" "$2" mousedown "$3" ;;`,
  `  ${DESKTOP_VERB.UP}) xdotool mousemove "$1" "$2" mouseup "$3" ;;`,
  `  ${DESKTOP_VERB.TYPE}) xdotool type --delay ${SANDBOX_DESKTOP.TYPE_DELAY_MS} -- "$1" ;;`,
  `  ${DESKTOP_VERB.KEY}) xdotool key --clearmodifiers -- "$1" ;;`,
  "esac",
].join("\n");

const VERB_PHRASE = {
  [DESKTOP_VERB.ENSURE]: "start",
  [DESKTOP_VERB.WINDOWS]: "list its windows",
  [DESKTOP_VERB.SHOT]: "take a screenshot",
  [DESKTOP_VERB.ACTIVATE]: "bring that window forward",
  [DESKTOP_VERB.MOVE]: "move the pointer",
  [DESKTOP_VERB.CLICK]: "click",
  [DESKTOP_VERB.SCROLL]: "scroll",
  [DESKTOP_VERB.DOWN]: "press the mouse button",
  [DESKTOP_VERB.UP]: "release the mouse button",
  [DESKTOP_VERB.TYPE]: "type",
  [DESKTOP_VERB.KEY]: "press that key",
} as const satisfies Record<DesktopVerb, string>;

export const DESKTOP_UNREACHABLE = {
  ...SANDBOX_UNREACHABLE,
  NO_DISPLAY: "no-display",
  NO_WINDOW_MANAGER: "no-window-manager",
  LOCKED: "locked",
} as const;

type DesktopUnreachableReason = (typeof DESKTOP_UNREACHABLE)[keyof typeof DESKTOP_UNREACHABLE];

const UNREACHABLE_MESSAGE = {
  ...SANDBOX_UNREACHABLE_MESSAGE,
  [DESKTOP_UNREACHABLE.NO_DISPLAY]: "the desktop's display did not start in the agent's sandbox",
  [DESKTOP_UNREACHABLE.NO_WINDOW_MANAGER]:
    "the desktop's window manager did not start in the agent's sandbox",
  [DESKTOP_UNREACHABLE.LOCKED]:
    "the desktop in the agent's sandbox is still starting; try again in a minute",
} as const satisfies Record<DesktopUnreachableReason, string>;

export class DesktopUnreachable extends Data.TaggedError("DesktopUnreachable")<{
  readonly reason: DesktopUnreachableReason;
}> {
  override get message(): string {
    return UNREACHABLE_MESSAGE[this.reason];
  }
}

export const DESKTOP_REFUSAL = {
  NO_WINDOW: "no-window",
  OFF_SCREEN: "off-screen",
  UNKNOWN_KEY: "unknown-key",
  FAILED: "failed",
} as const;

type DesktopRefusalReason = (typeof DESKTOP_REFUSAL)[keyof typeof DESKTOP_REFUSAL];

const REFUSAL_MESSAGE = {
  [DESKTOP_REFUSAL.NO_WINDOW]: (subject: string) => `no window ${subject} is open on the desktop`,
  [DESKTOP_REFUSAL.OFF_SCREEN]: (subject: string) => `window ${subject} is not shown on the screen`,
  [DESKTOP_REFUSAL.UNKNOWN_KEY]: (subject: string) => `${subject} is not a key the desktop knows`,
  [DESKTOP_REFUSAL.FAILED]: (subject: string) => `the desktop could not ${subject}`,
} as const satisfies Record<DesktopRefusalReason, (subject: string) => string>;

export class DesktopRefused extends Data.TaggedError("DesktopRefused")<{
  readonly reason: DesktopRefusalReason;
  readonly subject: string;
}> {
  override get message(): string {
    return REFUSAL_MESSAGE[this.reason](this.subject);
  }
}

/** @public */
export interface DesktopStanding {
  readonly sandboxSessionId: string;
  readonly started: boolean;
  readonly display: string;
  readonly environment: Readonly<Record<string, string>>;
  readonly electronFlags: readonly string[];
}

export interface DesktopWindow {
  readonly id: string;
  readonly pid: number;
  readonly wmClass: string;
  readonly title: string;
}

export interface DesktopPoint {
  readonly x: number;
  readonly y: number;
}

interface DesktopBounds extends DesktopPoint {
  readonly width: number;
  readonly height: number;
}

/** @public */
export interface DesktopShot {
  readonly png: Uint8Array;
  readonly bounds: DesktopBounds;
}

export const DESKTOP_BUTTON_EDGE = { DOWN: "down", UP: "up" } as const;

/** @public */
export type DesktopButtonEdge = (typeof DESKTOP_BUTTON_EDGE)[keyof typeof DESKTOP_BUTTON_EDGE];

type DesktopFailure = DesktopUnreachable | DesktopRefused;

export interface SandboxDesktopService {
  readonly ensure: (sessionId: string) => Effect.Effect<DesktopStanding, DesktopFailure>;
  readonly listWindows: (
    sessionId: string,
  ) => Effect.Effect<readonly DesktopWindow[], DesktopFailure>;
  readonly screenshot: (
    sessionId: string,
    windowId?: string,
  ) => Effect.Effect<DesktopShot, DesktopFailure>;
  readonly activate: (sessionId: string, windowId: string) => Effect.Effect<void, DesktopFailure>;
  readonly moveMouse: (sessionId: string, at: DesktopPoint) => Effect.Effect<void, DesktopFailure>;
  readonly click: (
    sessionId: string,
    at: DesktopPoint,
    button: ComputerMouseButton,
    count: number,
  ) => Effect.Effect<void, DesktopFailure>;
  readonly mouseButton: (
    sessionId: string,
    at: DesktopPoint,
    button: ComputerMouseButton,
    edge: DesktopButtonEdge,
  ) => Effect.Effect<void, DesktopFailure>;
  readonly scroll: (
    sessionId: string,
    at: DesktopPoint,
    direction: ComputerScrollDirection,
    ticks: number,
  ) => Effect.Effect<void, DesktopFailure>;
  readonly typeText: (sessionId: string, text: string) => Effect.Effect<void, DesktopFailure>;
  readonly pressKey: (sessionId: string, key: string) => Effect.Effect<void, DesktopFailure>;
  readonly startRecording: (
    sessionId: string,
    maxSeconds: number,
    maxBytes: number,
  ) => Effect.Effect<RecordingStart, DesktopFailure>;
  readonly markRecording: (
    sessionId: string,
    mark: RecordingMarkInput,
  ) => Effect.Effect<RecordingMarkResult, DesktopFailure>;
  readonly stopRecording: (
    sessionId: string,
    maxBytes: number,
    reserved: ReservedUpload,
  ) => Effect.Effect<SandboxRecordingRead, DesktopFailure | BlobStoreFailure>;
}

export class SandboxDesktop extends Context.Service<SandboxDesktop, SandboxDesktopService>()(
  "SandboxDesktop",
) {}

const unreachable = (reason: DesktopUnreachableReason) => new DesktopUnreachable({ reason });

const refused = (reason: DesktopRefusalReason, subject: string) =>
  new DesktopRefused({ reason, subject });

function desktopAsk(verb: DesktopVerb, args: readonly string[]): CommandAsk {
  return {
    command: "bash",
    args: [
      "-c",
      DESKTOP_SCRIPT,
      "agent-desktop",
      String(SANDBOX_DESKTOP.DISPLAY),
      String(SANDBOX_DESKTOP.WIDTH),
      String(SANDBOX_DESKTOP.HEIGHT),
      SANDBOX_DESKTOP.STATE_DIRECTORY,
      verb,
      ...args,
    ],
  };
}

function keyChordOf(key: string): Result.Result<string, string> {
  const parts = key.split("+").map((part) => part.trim().toLowerCase());
  const last = parts.pop() ?? "";
  const keysym = KEYSYMS.get(last);

  if (keysym === undefined) return Result.fail(last);

  const modifiers = new Set<string>();

  for (const part of parts) {
    const modifier = MODIFIER_KEYSYMS.get(part);

    if (modifier === undefined) return Result.fail(part);

    modifiers.add(modifier);
  }

  return Result.succeed([...modifiers, keysym].join("+"));
}

function windowsOf(stdout: string): readonly DesktopWindow[] {
  return stdout.split("\n").flatMap((line) => {
    const read = WMCTRL_LINE.exec(line);

    if (read === null) return [];
    const [, id = "", pid = "0", wmClass = "", title = ""] = read;

    return wmClass === DESKTOP_TASKBAR_CLASS ? [] : [{ id, pid: Number(pid), wmClass, title }];
  });
}

function shotOf(stdout: string): DesktopShot | undefined {
  const [geometry = "", data = ""] = stdout.split("\n");
  const [x, y, width, height] = geometry.split(" ").map(Number);

  if (x === undefined || y === undefined || width === undefined || height === undefined) {
    return undefined;
  }

  const png = Buffer.from(data.trim(), "base64");

  return png.length === 0 ? undefined : { png, bounds: { x, y, width, height } };
}

function pointArgs(at: DesktopPoint): readonly string[] {
  return [String(Math.round(at.x)), String(Math.round(at.y))];
}

export function sandboxDesktopOver(
  image: AgentImageService,
  context: Context.Context<DatabaseServices | SandboxRegistry>,
): SandboxDesktopService {
  const failureOf = (run: CommandRun, verb: DesktopVerb, subject: string): DesktopFailure => {
    switch (run.exitCode) {
      case DESKTOP_EXIT.LOCKED:
        return unreachable(DESKTOP_UNREACHABLE.LOCKED);
      case DESKTOP_EXIT.NO_DISPLAY:
        return unreachable(DESKTOP_UNREACHABLE.NO_DISPLAY);
      case DESKTOP_EXIT.NO_WINDOW_MANAGER:
        return unreachable(DESKTOP_UNREACHABLE.NO_WINDOW_MANAGER);
      case DESKTOP_EXIT.NO_WINDOW:
        return refused(DESKTOP_REFUSAL.NO_WINDOW, subject);
      case DESKTOP_EXIT.OFF_SCREEN:
        return refused(DESKTOP_REFUSAL.OFF_SCREEN, subject);
      default:
        return refused(DESKTOP_REFUSAL.FAILED, VERB_PHRASE[verb]);
    }
  };

  const placed = (sessionId: string) =>
    Effect.gen(function* () {
      const api = yield* Effect.mapError(
        Effect.provideContext(sessionPlacedSandbox(sessionId), context),
        () => unreachable(DESKTOP_UNREACHABLE.SANDBOX_UNAVAILABLE),
      );

      const sandbox = yield* Effect.mapError(
        runningAgentSandbox(api, image, sessionId, context),
        (failure) => unreachable(failure.reason),
      );

      return { api, sandbox };
    });

  const runIn = (
    at: { readonly api: SandboxService; readonly sandbox: SandboxRunning },
    ask: CommandAsk,
  ) =>
    Effect.mapError(at.api.run(at.sandbox, ask), () =>
      unreachable(DESKTOP_UNREACHABLE.SANDBOX_UNAVAILABLE),
    );

  const ran = (sessionId: string, verb: DesktopVerb, args: readonly string[] = [], subject = "") =>
    Effect.gen(function* () {
      const at = yield* placed(sessionId);
      const run = yield* runIn(at, desktopAsk(verb, args));

      if (run.exitCode !== 0) {
        const failure = failureOf(run, verb, subject);

        return yield* Effect.andThen(
          Effect.logWarning(`The sandbox desktop could not ${verb}: exit ${run.exitCode}`),
          Effect.fail(failure),
        );
      }

      return { stdout: run.stdout, sandboxSessionId: at.sandbox.running };
    });

  const done = (sessionId: string, verb: DesktopVerb, args: readonly string[], subject = "") =>
    Effect.asVoid(ran(sessionId, verb, args, subject));

  const windowArg = (windowId: string) =>
    WINDOW_ID.test(windowId)
      ? Effect.succeed(windowId)
      : Effect.fail(refused(DESKTOP_REFUSAL.NO_WINDOW, windowId));

  return {
    ensure: (sessionId) =>
      Effect.map(ran(sessionId, DESKTOP_VERB.ENSURE), ({ stdout, sandboxSessionId }) => {
        const [word = "", busAddress = ""] = stdout.split("\n");
        const display = `:${SANDBOX_DESKTOP.DISPLAY}`;

        return {
          sandboxSessionId,
          started: word.trim() === DESKTOP_START_OUTPUT.STARTED,
          display,
          environment: {
            DISPLAY: display,
            ELECTRON_DISABLE_SANDBOX: "1",
            DBUS_SESSION_BUS_ADDRESS: busAddress.trim(),
          },
          electronFlags: DESKTOP_ELECTRON_FLAGS,
        };
      }),
    listWindows: (sessionId) =>
      Effect.map(ran(sessionId, DESKTOP_VERB.WINDOWS), ({ stdout }) => windowsOf(stdout)),
    screenshot: (sessionId, windowId) =>
      Effect.gen(function* () {
        const args = windowId === undefined ? [] : [yield* windowArg(windowId)];
        const { stdout } = yield* ran(sessionId, DESKTOP_VERB.SHOT, args, windowId ?? "");
        const shot = shotOf(stdout);

        if (shot === undefined)
          return yield* refused(DESKTOP_REFUSAL.FAILED, VERB_PHRASE[DESKTOP_VERB.SHOT]);

        return shot;
      }),
    activate: (sessionId, windowId) =>
      Effect.flatMap(windowArg(windowId), (id) => done(sessionId, DESKTOP_VERB.ACTIVATE, [id], id)),
    moveMouse: (sessionId, at) => done(sessionId, DESKTOP_VERB.MOVE, pointArgs(at)),
    click: (sessionId, at, button, count) =>
      done(sessionId, DESKTOP_VERB.CLICK, [
        ...pointArgs(at),
        String(X_BUTTON[button]),
        String(Math.max(1, Math.round(count))),
        String(SANDBOX_DESKTOP.CLICK_DELAY_MS),
      ]),
    mouseButton: (sessionId, at, button, edge) =>
      done(sessionId, edge === DESKTOP_BUTTON_EDGE.DOWN ? DESKTOP_VERB.DOWN : DESKTOP_VERB.UP, [
        ...pointArgs(at),
        String(X_BUTTON[button]),
      ]),
    scroll: (sessionId, at, direction, ticks) =>
      done(sessionId, DESKTOP_VERB.SCROLL, [
        ...pointArgs(at),
        String(X_WHEEL[direction]),
        String(Math.max(1, Math.round(ticks))),
        String(SANDBOX_DESKTOP.SCROLL_DELAY_MS),
      ]),
    typeText: (sessionId, text) => done(sessionId, DESKTOP_VERB.TYPE, [text]),
    pressKey: (sessionId, key) => {
      const chord = keyChordOf(key);

      return Result.isFailure(chord)
        ? Effect.fail(refused(DESKTOP_REFUSAL.UNKNOWN_KEY, chord.failure))
        : done(sessionId, DESKTOP_VERB.KEY, [chord.success]);
    },
    startRecording: (sessionId, maxSeconds, maxBytes) =>
      Effect.gen(function* () {
        yield* ran(sessionId, DESKTOP_VERB.ENSURE);
        const at = yield* placed(sessionId);
        const start = startDesktopRecording(RECORDED_DISPLAY, maxSeconds, maxBytes);

        return recordingStartOf(yield* runIn(at, start));
      }),
    markRecording: (sessionId, mark) =>
      Effect.flatMap(placed(sessionId), (at) =>
        Effect.map(
          runIn(at, markRecording(SANDBOX_DESKTOP.STATE_DIRECTORY, mark)),
          recordingMarkOf,
        ),
      ),
    stopRecording: (sessionId, maxBytes, reserved) =>
      Effect.flatMap(placed(sessionId), (at) =>
        readSandboxRecording(
          (ask) => runIn(at, ask),
          {
            stop: stopRecording(SANDBOX_DESKTOP.STATE_DIRECTORY),
            locate: locateRecording(desktopRecordingVideo(SANDBOX_DESKTOP.STATE_DIRECTORY)),
          },
          maxBytes,
          reserved,
        ),
      ),
  };
}

export const sandboxDesktopServices: Layer.Layer<
  SandboxDesktop,
  never,
  SandboxRegistry | AgentImage | DatabaseServices
> = Layer.effect(
  SandboxDesktop,
  Effect.gen(function* () {
    return sandboxDesktopOver(
      yield* AgentImage,
      yield* Effect.context<DatabaseServices | SandboxRegistry>(),
    );
  }),
);
