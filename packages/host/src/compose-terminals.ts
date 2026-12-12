import type { HostedTerminalClient } from "@repo/features";
import type { OpenTerminalSocket } from "@repo/features/relay-socket";
import {
  TERMINAL_CONNECTION,
  TERMINAL_REFUSAL,
  type TerminalConnection,
  type TerminalRefusal,
  terminalAckParamsSchema,
  terminalAgentParamsSchema,
  terminalConnectionParamsSchema,
  terminalConnectParamsSchema,
  terminalInputParamsSchema,
  terminalResizeParamsSchema,
  terminalShellParamsSchema,
} from "@repo/features/terminal-view";
import type { RunActionOutputAnswer } from "@repo/features/terminal-wire";
import { carried, GATEWAY_EVENT, GATEWAY_METHOD, RefusedRefusal, readParams } from "@repo/gateway";
import type { WireValue } from "@repo/wire";
import { Duration, Effect, FiberMap, Result, type Scope } from "effect";
import { Base64 } from "effect/encoding";
import * as HttpClient from "effect/http/HttpClient";
import type { AccountComposer } from "./compose-account.js";
import { type BrowserLiveConcern, browserLiveConcern } from "./compose-browser-live.js";
import type { Composer } from "./composer.js";
import type { HOST_PLATFORM_CONCERN, PlatformConcernMethods } from "./host-concerns.js";
import type { HostKernel } from "./host-kernel.js";
import type { RunMode } from "./run-mode.js";

const RUN_LOG_POLL = {
  RUNNING: Duration.seconds(1),
  ENDED: Duration.seconds(3),
} as const;

const TERMINAL_RECONNECT = {
  FIRST: Duration.millis(500),
  LONGEST: Duration.seconds(10),
} as const;

const TERMINAL_OPENING_RETRY = {
  FIRST: Duration.seconds(1),
  LONGEST: Duration.seconds(30),
} as const;

const BYTE = { LINE_FEED: 0x0a, CARRIAGE_RETURN: 0x0d } as const;

const RERUN_GAP_READS = 3;

const SCREEN_RESET = new TextEncoder().encode("\u001bc");

type TerminalClient = Pick<HostedTerminalClient, "list" | "kill" | "resume" | "output">;

export interface TerminalsDependencies {
  kernel: Pick<HostKernel, "hostedServiceBaseUrl" | "emit"> & {
    runMode: Pick<RunMode, "sendsNetwork">;
  };
  account: Pick<AccountComposer, "capabilitiesActive" | "credential">;
  client: TerminalClient;
  openSocket: OpenTerminalSocket;
  sandboxOpened: (agentId: string) => Effect.Effect<boolean>;
}

export interface TerminalsComposer extends Composer {
  readonly reset: Effect.Effect<void>;
}

type ShellMethods = Omit<
  PlatformConcernMethods<typeof HOST_PLATFORM_CONCERN.TERMINALS>,
  keyof BrowserLiveConcern["methods"]
>;

const REFUSAL_ENDING = {
  WAIT: "wait",
  RETRY: "retry",
  END: "end",
} as const;

type RefusalEnding =
  | { readonly kind: typeof REFUSAL_ENDING.WAIT }
  | { readonly kind: typeof REFUSAL_ENDING.RETRY }
  | { readonly kind: typeof REFUSAL_ENDING.END; readonly state: TerminalConnection };

interface Connection {
  readonly connectionId: string;
  readonly agentId: string;
  readonly terminalId: string;
  run: string | undefined;
  at: number | undefined;
  afterReturn: boolean;
  told: TerminalConnection | undefined;
  toldCode: number | undefined;
}

function backoff(first: Duration.Duration, longest: Duration.Duration, asked: number) {
  return Duration.min(Duration.times(first, 2 ** Math.min(asked, 16)), longest);
}

function refusalEnding(refused: TerminalRefusal): RefusalEnding {
  switch (refused) {
    case TERMINAL_REFUSAL.AGENT_NOT_READY:
      return { kind: REFUSAL_ENDING.WAIT };
    case TERMINAL_REFUSAL.UNANSWERED:
    case TERMINAL_REFUSAL.SANDBOX_UNANSWERED:
      return { kind: REFUSAL_ENDING.RETRY };
    case TERMINAL_REFUSAL.SANDBOX_STOPPED:
      return { kind: REFUSAL_ENDING.END, state: TERMINAL_CONNECTION.STOPPED };
    case TERMINAL_REFUSAL.SANDBOX_SNAPSHOT_GONE:
      return { kind: REFUSAL_ENDING.END, state: TERMINAL_CONNECTION.UNAVAILABLE };
    default:
      return { kind: REFUSAL_ENDING.END, state: TERMINAL_CONNECTION.GONE };
  }
}

function screenLines(bytes: Uint8Array, afterReturn: boolean): Uint8Array {
  const out: number[] = [];
  let returned = afterReturn;

  for (const byte of bytes) {
    if (byte === BYTE.LINE_FEED && !returned) out.push(BYTE.CARRIAGE_RETURN);
    out.push(byte);
    returned = byte === BYTE.CARRIAGE_RETURN;
  }

  return Uint8Array.from(out);
}

function exitCodeOf(answer: RunActionOutputAnswer): number | undefined {
  if (answer.exited === undefined) return undefined;

  return "code" in answer.exited ? answer.exited.code : undefined;
}

export function composeTerminals(
  dependencies: TerminalsDependencies,
): Effect.Effect<TerminalsComposer, never, Scope.Scope | HttpClient.HttpClient> {
  return Effect.gen(function* () {
    const fibers = yield* FiberMap.make<string>();
    const views = browserLiveConcern(dependencies, yield* FiberMap.make<string>());
    const terminals = composed(dependencies, fibers, yield* HttpClient.HttpClient);

    return {
      methods: { ...terminals.methods, ...views.methods },
      lifetime: terminals.lifetime,
      reset: Effect.andThen(terminals.reset, views.reset),
    };
  });
}

function composed(
  dependencies: TerminalsDependencies,
  fibers: FiberMap.FiberMap<string>,
  http: HttpClient.HttpClient,
): Omit<TerminalsComposer, "methods"> & { readonly methods: ShellMethods } {
  const { kernel, account, client, sandboxOpened } = dependencies;
  const connections = new Map<string, Connection>();
  const gate = () => kernel.runMode.sendsNetwork && account.capabilitiesActive();

  const tell = (connection: Connection, state: TerminalConnection, code?: number) =>
    Effect.sync(() => {
      Object.assign(connection, { told: state, toldCode: code });
      kernel.emit(
        GATEWAY_EVENT.TERMINAL_STATE,
        carried({
          connectionId: connection.connectionId,
          state,
          ...(code === undefined ? undefined : { code }),
        }),
      );
    });

  const shown = (connection: Connection, bytes: Uint8Array) =>
    Effect.sync(() => {
      if (bytes.length === 0) return;
      kernel.emit(
        GATEWAY_EVENT.TERMINAL_OUTPUT,
        carried({ connectionId: connection.connectionId, data: Base64.encode(bytes) }),
      );
    });

  const read = (connection: Connection, answer: RunActionOutputAnswer) =>
    Effect.gen(function* () {
      if (connection.run !== undefined && answer.run !== connection.run) {
        yield* shown(connection, SCREEN_RESET);
        Object.assign(connection, {
          run: answer.run,
          at: undefined,
          afterReturn: false,
          told: undefined,
          toldCode: undefined,
        });

        return Duration.zero;
      }

      const bytes = Base64.decode(answer.data);
      const fresh = Result.isSuccess(bytes) ? bytes.success : new Uint8Array();
      yield* shown(connection, screenLines(fresh, connection.afterReturn));
      Object.assign(connection, {
        run: answer.run,
        at: answer.next,
        afterReturn:
          fresh.length === 0 ? connection.afterReturn : fresh.at(-1) === BYTE.CARRIAGE_RETURN,
      });

      if (answer.running && connection.told !== TERMINAL_CONNECTION.ATTACHED) {
        yield* tell(connection, TERMINAL_CONNECTION.ATTACHED);
      }

      const code = exitCodeOf(answer);

      if (
        !answer.running &&
        (connection.told !== TERMINAL_CONNECTION.EXITED || connection.toldCode !== code)
      ) {
        yield* tell(connection, TERMINAL_CONNECTION.EXITED, code);
      }

      if (answer.more) return Duration.zero;

      return answer.running ? RUN_LOG_POLL.RUNNING : RUN_LOG_POLL.ENDED;
    });

  const following = (connection: Connection) =>
    Effect.gen(function* () {
      let waited = 0;
      let failed = 0;
      let missing = 0;

      for (;;) {
        const answer = yield* Effect.provideService(
          client.output(connection.agentId, connection.terminalId, connection.at),
          HttpClient.HttpClient,
          http,
        );

        if (!("failure" in answer)) {
          waited = 0;
          failed = 0;
          missing = 0;
          yield* Effect.sleep(yield* read(connection, answer));
          continue;
        }

        const ending = refusalEnding(answer.failure);

        if (
          answer.failure === TERMINAL_REFUSAL.NOT_FOUND &&
          connection.run !== undefined &&
          missing < RERUN_GAP_READS
        ) {
          missing += 1;
          yield* Effect.sleep(RUN_LOG_POLL.RUNNING);
          continue;
        }

        if (ending.kind === REFUSAL_ENDING.END) return yield* tell(connection, ending.state);

        if (ending.kind === REFUSAL_ENDING.RETRY) {
          if (connection.told !== TERMINAL_CONNECTION.RECONNECTING) {
            yield* tell(connection, TERMINAL_CONNECTION.RECONNECTING);
          }

          yield* Effect.sleep(
            backoff(TERMINAL_RECONNECT.FIRST, TERMINAL_RECONNECT.LONGEST, failed),
          );
          failed += 1;
          continue;
        }

        if (connection.told !== TERMINAL_CONNECTION.STARTING) {
          yield* tell(connection, TERMINAL_CONNECTION.STARTING);
        }

        if (yield* sandboxOpened(connection.agentId)) {
          waited = 0;
          continue;
        }

        yield* Effect.sleep(
          backoff(TERMINAL_OPENING_RETRY.FIRST, TERMINAL_OPENING_RETRY.LONGEST, waited),
        );
        waited += 1;
      }
    });

  const session = (connection: Connection) =>
    Effect.andThen(tell(connection, TERMINAL_CONNECTION.CONNECTING), following(connection));

  const run = (connection: Connection) =>
    Effect.asVoid(FiberMap.run(fibers, connection.connectionId, session(connection)));

  const asked = <Answer extends object>(
    call: Effect.Effect<Answer, never, HttpClient.HttpClient>,
  ): Effect.Effect<WireValue, RefusedRefusal> =>
    Effect.gen(function* () {
      if (!gate()) return yield* Effect.fail(new RefusedRefusal({ message: "signed out" }));
      const answer = yield* Effect.provideService(call, HttpClient.HttpClient, http);

      if ("failure" in answer && answer.failure === TERMINAL_REFUSAL.UNANSWERED) {
        return yield* Effect.fail(new RefusedRefusal({ message: "the service did not answer" }));
      }

      return carried(answer);
    });

  const methods: ShellMethods = {
    [GATEWAY_METHOD.TERMINALS_LIST]: (params) =>
      Effect.gen(function* () {
        const { agentId } = yield* readParams(
          terminalAgentParamsSchema,
          params,
          "listing an agent's shells names the agent",
        );

        return yield* asked(client.list(agentId));
      }),
    [GATEWAY_METHOD.TERMINALS_KILL]: (params) =>
      Effect.gen(function* () {
        const { agentId, terminalId } = yield* readParams(
          terminalShellParamsSchema,
          params,
          "ending a shell names the agent and the shell",
        );

        return yield* asked(client.kill(agentId, terminalId));
      }),
    [GATEWAY_METHOD.TERMINALS_RESUME]: (params) =>
      Effect.gen(function* () {
        const { agentId } = yield* readParams(
          terminalAgentParamsSchema,
          params,
          "resuming a sandbox names the agent",
        );

        return yield* asked(client.resume(agentId));
      }),
    [GATEWAY_METHOD.TERMINALS_CONNECT]: (params) =>
      Effect.gen(function* () {
        const ask = yield* readParams(
          terminalConnectParamsSchema,
          params,
          "attaching a shell names the connection, the agent, the shell, and the terminal's size",
        );

        if (!gate()) return yield* Effect.fail(new RefusedRefusal({ message: "signed out" }));

        const connection: Connection = {
          connectionId: ask.connectionId,
          agentId: ask.agentId,
          terminalId: ask.terminalId,
          run: undefined,
          at: undefined,
          afterReturn: false,
          told: undefined,
          toldCode: undefined,
        };

        connections.set(ask.connectionId, connection);
        yield* run(connection);

        return {};
      }),
    [GATEWAY_METHOD.TERMINALS_INPUT]: (params) =>
      Effect.as(
        readParams(
          terminalInputParamsSchema,
          params,
          "typing names the connection and what was typed",
        ),
        {},
      ),
    [GATEWAY_METHOD.TERMINALS_RESIZE]: (params) =>
      Effect.as(
        readParams(
          terminalResizeParamsSchema,
          params,
          "a resize names the connection and the terminal's size",
        ),
        {},
      ),
    [GATEWAY_METHOD.TERMINALS_ACK]: (params) =>
      Effect.as(
        readParams(
          terminalAckParamsSchema,
          params,
          "an ack names the connection and the bytes written",
        ),
        {},
      ),
    [GATEWAY_METHOD.TERMINALS_DISCONNECT]: (params) =>
      Effect.gen(function* () {
        const { connectionId } = yield* readParams(
          terminalConnectionParamsSchema,
          params,
          "detaching names the connection",
        );

        connections.delete(connectionId);
        yield* FiberMap.remove(fibers, connectionId);

        return {};
      }),
    [GATEWAY_METHOD.TERMINALS_WAKE]: () =>
      Effect.gen(function* () {
        for (const connection of connections.values()) {
          if (yield* FiberMap.has(fibers, connection.connectionId)) yield* run(connection);
        }

        return {};
      }),
  };

  const reset = Effect.gen(function* () {
    const ended = [...connections.values()];
    connections.clear();
    yield* FiberMap.clear(fibers);

    for (const connection of ended) yield* tell(connection, TERMINAL_CONNECTION.IDLE);
  });

  return { methods, lifetime: Effect.void, reset };
}
