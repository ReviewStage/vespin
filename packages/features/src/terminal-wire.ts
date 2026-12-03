import { literalsReadingUnknown } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { wireUuidSchema } from "./service-wire.js";

export const SANDBOX_STATE = {
  RUNNING: "running",
  STOPPED: "stopped",
  STARTING: "starting",
} as const;

export type SandboxState = (typeof SANDBOX_STATE)[keyof typeof SANDBOX_STATE];

const TERMINAL_BOUNDS = {
  MAX_TITLE_CHARS: 60,
} as const;

const title = EffectSchema.String.check(
  EffectSchema.isMinLength(1),
  EffectSchema.isMaxLength(TERMINAL_BOUNDS.MAX_TITLE_CHARS),
  EffectSchema.isPattern(/^\P{Cc}+$/u),
);

const terminalSummarySchema = EffectSchema.Struct({
  id: wireUuidSchema,
  title: EffectSchema.String,
  command: EffectSchema.String,
  cwd: EffectSchema.String,
  running: EffectSchema.Boolean,
  runAction: EffectSchema.optionalKey(EffectSchema.String),
  exited: EffectSchema.optionalKey(
    EffectSchema.Union([
      EffectSchema.Struct({ code: EffectSchema.Int }),
      EffectSchema.Struct({ signal: EffectSchema.Int }),
    ]),
  ),
});

export type ShellExit = NonNullable<(typeof terminalSummarySchema.Type)["exited"]>;

export type TerminalSummary = typeof terminalSummarySchema.Type;

export const terminalsAnswerSchema = EffectSchema.Struct({
  sandbox: literalsReadingUnknown(Object.values(SANDBOX_STATE), SANDBOX_STATE.STOPPED),
  terminals: EffectSchema.Array(terminalSummarySchema),
});

export type TerminalsAnswer = typeof terminalsAnswerSchema.Type;

export const terminalCreateRequestSchema = EffectSchema.Struct({
  title: EffectSchema.optional(title),
});

export const terminalCreatedAnswerSchema = EffectSchema.Struct({
  terminal: terminalSummarySchema,
});

export const terminalRenameRequestSchema = EffectSchema.Struct({ title });

export const sandboxResumedAnswerSchema = EffectSchema.Struct({
  sandbox: literalsReadingUnknown(Object.values(SANDBOX_STATE), SANDBOX_STATE.STARTING),
});

export const TYPED_WHILE_AWAY_MAX_BYTES = 64 * 1024;

export const TERMINAL_RELAY = {
  PATH: "/api/terminal/sessions",
  QUERY: { AGENT: "agent", TERMINAL: "terminal", COLUMNS: "cols", ROWS: "rows" },
} as const;

export const TERMINAL_RELAY_CLOSE = {
  STOPPED: 4001,
  STARTING: 4002,
  GONE: 4003,
  EXITED: 4004,
  UNAVAILABLE: 4005,
} as const;

export const TERMINAL_RELAY_FRAME = {
  RESIZE: "resize",
  ATTACHED: "attached",
  EXITED: "exited",
} as const;

export const terminalRelayResizeSchema = EffectSchema.Struct({
  type: EffectSchema.Literal(TERMINAL_RELAY_FRAME.RESIZE),
  cols: EffectSchema.Int.check(EffectSchema.isBetween({ minimum: 1, maximum: 1_000 })),
  rows: EffectSchema.Int.check(EffectSchema.isBetween({ minimum: 1, maximum: 1_000 })),
});

/** @public */
export const terminalRelayServiceFrameSchema = EffectSchema.Union([
  EffectSchema.Struct({ type: EffectSchema.Literal(TERMINAL_RELAY_FRAME.ATTACHED) }),
  EffectSchema.Struct({
    type: EffectSchema.Literal(TERMINAL_RELAY_FRAME.EXITED),
    code: EffectSchema.Int,
  }),
]);

export const RELAY_SOCKET_END = {
  STOPPED: "stopped",
  GONE: "gone",
  EXITED: "exited",
  STARTING: "starting",
  DROPPED: "dropped",
  UNATTACHED: "unattached",
} as const;

export type RelaySocketEnd =
  | { readonly kind: typeof RELAY_SOCKET_END.EXITED; readonly code: number | undefined }
  | {
      readonly kind: Exclude<
        (typeof RELAY_SOCKET_END)[keyof typeof RELAY_SOCKET_END],
        typeof RELAY_SOCKET_END.EXITED
      >;
    };

const END_BY_CLOSE: ReadonlyMap<number, RelaySocketEnd["kind"]> = new Map([
  [TERMINAL_RELAY_CLOSE.STOPPED, RELAY_SOCKET_END.STOPPED],
  [TERMINAL_RELAY_CLOSE.GONE, RELAY_SOCKET_END.GONE],
  [TERMINAL_RELAY_CLOSE.EXITED, RELAY_SOCKET_END.EXITED],
  [TERMINAL_RELAY_CLOSE.STARTING, RELAY_SOCKET_END.STARTING],
]);

export function socketEnding(
  closeCode: number | undefined,
  exitCode: number | undefined,
  attached: boolean,
): RelaySocketEnd {
  const said = closeCode === undefined ? undefined : END_BY_CLOSE.get(closeCode);

  if (said === RELAY_SOCKET_END.EXITED) return { kind: said, code: exitCode };

  if (said !== undefined) return { kind: said };

  return { kind: attached ? RELAY_SOCKET_END.DROPPED : RELAY_SOCKET_END.UNATTACHED };
}
