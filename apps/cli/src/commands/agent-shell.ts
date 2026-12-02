import { HOSTED_API_ERROR, terminalRelayAddress, webSocketOrigin } from "@repo/features";
import { CLI_EXIT } from "@repo/features/cli-exit";
import { HOSTED_DEADLINE } from "@repo/features/hosted-link";
import { openTerminalSocketOverWs } from "@repo/features/node";
import { openedUnderCredential } from "@repo/features/relay-credential";
import type { TerminalSocket } from "@repo/features/relay-socket";
import {
  RELAY_SOCKET_END,
  SANDBOX_STATE,
  socketEnding,
  TERMINAL_RELAY_FRAME,
  terminalRelayServiceFrameSchema,
} from "@repo/features/terminal-wire";
import {
  Data,
  Deferred,
  Duration,
  Effect,
  Option,
  Predicate,
  Queue,
  Ref,
  Schedule,
  Schema,
  type Scope,
  Semaphore,
  Stream,
} from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { answer, CommandFailed, columns, note } from "../output.js";
import { askService, SIGN_IN_HINT, session } from "../session.js";

const DETACH_BYTE = 0x1d;

const SIZE_BOUNDS = { MIN: 1, MAX: 1_000 } as const;

const FALLBACK_SIZE = { cols: 80, rows: 24 } as const;

const REOPEN = {
  FIRST: Duration.millis(500),
  LONGEST: Duration.seconds(10),
  TIMES: 5,
} as const;

const UNAUTHORIZED_STATUS = 401;

const NOT_FOUND_STATUS = 404;

const SERVER_ERROR_STATUS = 500;

const TYPED_WHILE_AWAY_MAX_BYTES = 64 * 1024;

const SHELL_ENDING = {
  DETACHED: "detached",
  EXITED: "exited",
} as const;

const SOCKET_ENDING = {
  EXITED: "exited",
  DROPPED: "dropped",
} as const;

type SocketEnding =
  | { readonly ending: typeof SOCKET_ENDING.EXITED; readonly code: number | undefined }
  | { readonly ending: typeof SOCKET_ENDING.DROPPED };

class RelayDropped extends Data.TaggedError("RelayDropped") {}

const SANDBOX_STOPPED_WORDS =
  "The agent's sandbox is stopped; resume it from the agent's Terminal tab, then run this again.";

const ENDED_WORDS = {
  [RELAY_SOCKET_END.STOPPED]: SANDBOX_STOPPED_WORDS,
  [RELAY_SOCKET_END.STARTING]: "The agent hasn't opened its sandbox yet.",
  [RELAY_SOCKET_END.GONE]: "The shell is gone: the agent was archived, or the shell ended.",
} as const;

const readServiceFrame = Schema.decodeUnknownOption(
  Schema.fromJsonString(terminalRelayServiceFrameSchema),
);

function bounded(value: number | undefined, fallback: number): number {
  if (value === undefined || value < SIZE_BOUNDS.MIN) return fallback;

  return Math.min(value, SIZE_BOUNDS.MAX);
}

function terminalSize() {
  return {
    cols: bounded(process.stdout.columns, FALLBACK_SIZE.cols),
    rows: bounded(process.stdout.rows, FALLBACK_SIZE.rows),
  };
}

function resizeFrame(size: { readonly cols: number; readonly rows: number }): string {
  return JSON.stringify({ type: TERMINAL_RELAY_FRAME.RESIZE, ...size });
}

const rawMode: Effect.Effect<void, never, Scope.Scope> = Effect.acquireRelease(
  Effect.sync(() => {
    process.stdin.setRawMode(true);
    process.stdin.resume();
  }),
  () =>
    Effect.sync(() => {
      process.stdin.setRawMode(false);
      process.stdin.pause();
    }),
);

const typed = Stream.callback<Uint8Array>((queue) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const onData = (chunk: Buffer) => Queue.offerUnsafe(queue, new Uint8Array(chunk));
      process.stdin.on("data", onData);

      return onData;
    }),
    (onData) => Effect.sync(() => process.stdin.off("data", onData)),
  ),
);

const resized = Stream.callback<void>((queue) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const onResize = () => Queue.offerUnsafe(queue, undefined);
      process.stdout.on("resize", onResize);

      return onResize;
    }),
    (onResize) => Effect.sync(() => process.stdout.off("resize", onResize)),
  ),
);

function written(socket: TerminalSocket, bytes: Uint8Array) {
  return Effect.gen(function* () {
    if (process.stdout.write(bytes)) return;
    yield* socket.pause;
    yield* Effect.callback<void>((resume) => {
      process.stdout.once("drain", () => resume(Effect.void));
    });
    yield* socket.resume;
  });
}

function attached(agentId: string, terminalId: string) {
  return Effect.scoped(
    Effect.gen(function* () {
      const { origin, credential } = yield* session;
      const socketOrigin = webSocketOrigin(origin);

      if (socketOrigin === undefined) {
        return yield* new CommandFailed({
          exit: CLI_EXIT.USAGE,
          message: `${origin} serves no terminal relay.`,
        });
      }

      const current = yield* Ref.make<TerminalSocket | undefined>(undefined);
      const held = yield* Ref.make<readonly Uint8Array[]>([]);
      const detached = yield* Deferred.make<void>();
      const inOrder = (yield* Semaphore.make(1)).withPermits(1);

      const send = (bytes: Uint8Array) =>
        inOrder(
          Effect.gen(function* () {
            if (bytes.length === 0) return;
            const socket = yield* Ref.get(current);

            if (socket !== undefined) return yield* socket.send({ bytes });
            yield* Ref.update(held, (before) => {
              const size = before.reduce((sum, each) => sum + each.length, 0);

              return size + bytes.length <= TYPED_WHILE_AWAY_MAX_BYTES
                ? [...before, bytes]
                : before;
            });
          }),
        );

      const attempt = Effect.scoped(
        Effect.gen(function* () {
          const size = terminalSize();
          const address = terminalRelayAddress(socketOrigin, { agentId, terminalId, ...size });

          const opening = yield* openedUnderCredential(
            credential,
            openTerminalSocketOverWs,
            address,
          );

          if ("unreachable" in opening) return yield* new RelayDropped();

          if ("refused" in opening) {
            if (opening.refused >= SERVER_ERROR_STATUS) return yield* new RelayDropped();

            if (opening.refused === UNAUTHORIZED_STATUS) {
              return yield* new CommandFailed({
                exit: CLI_EXIT.AUTH,
                message: `Not signed in, or the sign-in lapsed. ${SIGN_IN_HINT}`,
              });
            }

            if (opening.refused === NOT_FOUND_STATUS) {
              return yield* new CommandFailed({
                exit: CLI_EXIT.UNAVAILABLE,
                message: `${origin} serves no terminal relay.`,
              });
            }

            return yield* new CommandFailed({
              exit: CLI_EXIT.REFUSED,
              message: "No such shell, or the agent is not yours to reach.",
            });
          }

          const { socket } = opening;
          yield* Effect.addFinalizer(() => Ref.set(current, undefined));
          let attachedOnce = false;
          let exitCode: number | undefined;
          let closeCode: number | undefined;
          yield* Stream.runForEach(socket.arrivals, (arrival) => {
            if ("close" in arrival) {
              closeCode = arrival.close;

              return Effect.void;
            }

            if ("bytes" in arrival) return written(socket, arrival.bytes);
            const frame = Option.getOrUndefined(readServiceFrame(arrival.text));

            if (frame?.type === TERMINAL_RELAY_FRAME.EXITED) exitCode = frame.code;

            if (frame?.type !== TERMINAL_RELAY_FRAME.ATTACHED) return Effect.void;
            attachedOnce = true;

            return inOrder(
              Effect.gen(function* () {
                yield* Ref.set(current, socket);
                const now = terminalSize();

                if (now.cols !== size.cols || now.rows !== size.rows) {
                  yield* socket.send({ text: resizeFrame(now) });
                }

                const typedWhileAway = yield* Ref.getAndSet(held, []);
                yield* Effect.forEach(typedWhileAway, (bytes) => socket.send({ bytes }), {
                  discard: true,
                });
              }),
            );
          });
          const end = socketEnding(closeCode, exitCode, attachedOnce);

          switch (end.kind) {
            case RELAY_SOCKET_END.EXITED:
              return { ending: SOCKET_ENDING.EXITED, code: end.code } satisfies SocketEnding;
            case RELAY_SOCKET_END.STOPPED:
            case RELAY_SOCKET_END.STARTING:
            case RELAY_SOCKET_END.GONE:
              return yield* new CommandFailed({
                exit: CLI_EXIT.REFUSED,
                message: ENDED_WORDS[end.kind],
              });
            case RELAY_SOCKET_END.UNATTACHED:
              return yield* new RelayDropped();
            case RELAY_SOCKET_END.DROPPED:
              return { ending: SOCKET_ENDING.DROPPED } satisfies SocketEnding;
          }
        }),
      );

      const reopening = attempt.pipe(
        Effect.retry({
          while: (failure): boolean => Predicate.isTagged(failure, "RelayDropped"),
          times: REOPEN.TIMES,
          schedule: Schedule.exponential(REOPEN.FIRST).pipe(
            Schedule.modifyDelay(({ duration }) =>
              Effect.succeed(Duration.min(duration, REOPEN.LONGEST)),
            ),
          ),
        }),
        Effect.repeat({
          schedule: Schedule.spaced(REOPEN.FIRST),
          while: (socket) => socket.ending === SOCKET_ENDING.DROPPED,
        }),
        Effect.mapError((failure) =>
          Predicate.isTagged(failure, "RelayDropped")
            ? new CommandFailed({
                exit: CLI_EXIT.UNAVAILABLE,
                message: "Could not reach the agent's shell.",
              })
            : failure,
        ),
      );

      yield* rawMode;
      yield* Effect.forkScoped(
        Stream.runForEach(typed, (bytes) =>
          Effect.gen(function* () {
            const detach = bytes.indexOf(DETACH_BYTE);

            if (detach < 0) return yield* send(bytes);
            yield* send(bytes.subarray(0, detach));
            yield* Deferred.succeed(detached, undefined);
          }),
        ),
      );
      yield* Effect.forkScoped(
        Stream.runForEach(resized, () =>
          Effect.gen(function* () {
            const socket = yield* Ref.get(current);

            if (socket !== undefined) yield* socket.send({ text: resizeFrame(terminalSize()) });
          }),
        ),
      );

      return yield* Effect.raceFirst(
        Effect.map(reopening, (socket) => ({
          ending: SHELL_ENDING.EXITED,
          code: socket.ending === SOCKET_ENDING.EXITED ? socket.code : undefined,
        })),
        Effect.as(Deferred.await(detached), { ending: SHELL_ENDING.DETACHED, code: undefined }),
      );
    }),
  );
}

const agentArgument = Argument.String("agent").pipe(Argument.withDescription("The agent's id"));

export const shellCommand = Command.make(
  "shell",
  {
    agent: agentArgument,
    shell: Argument.String("shell").pipe(
      Argument.withDescription("The shell's id, from vespin agent shells (default: a new shell)"),
      Argument.optional,
    ),
    title: Flag.String("title").pipe(
      Flag.optional,
      Flag.withDescription("The new shell's name in the Terminal tab"),
    ),
  },
  ({ agent: agentId, shell, title }) =>
    Effect.gen(function* () {
      if (Option.isSome(shell) && Option.isSome(title)) {
        return yield* new CommandFailed({
          exit: CLI_EXIT.USAGE,
          message: "--title names a new shell; leave it out to attach to one that stands.",
        });
      }

      if (!process.stdin.isTTY || !process.stdout.isTTY) {
        return yield* new CommandFailed({
          exit: CLI_EXIT.USAGE,
          message: "vespin agent shell is interactive: run it in a terminal, not piped.",
        });
      }

      const terminalId = Option.isSome(shell)
        ? shell.value
        : (yield* askService(
            (yield* session).hosted.agents.openTerminal,
            {
              params: { id: agentId },
              body: Option.isSome(title) ? { title: title.value } : {},
            },
            HOSTED_DEADLINE.USUAL,
            { [HOSTED_API_ERROR.SANDBOX_STOPPED]: SANDBOX_STOPPED_WORDS },
          )).terminal.id;

      yield* note(`Attaching to shell ${terminalId}. Ctrl-] detaches and leaves it running.`);
      const ended = yield* attached(agentId, terminalId);

      if (ended.ending === SHELL_ENDING.DETACHED) {
        yield* note(
          `\nDetached; the shell keeps running. Attach again: vespin agent shell ${agentId} ${terminalId}`,
        );

        return;
      }

      yield* note(
        ended.code === undefined ? "\nThe shell exited." : `\nThe shell exited (${ended.code}).`,
      );
    }),
).pipe(
  Command.withDescription(
    "Open a shell in an agent's sandbox, or attach to one of its Terminal tab's shells; Ctrl-] detaches",
  ),
  Command.withExamples([
    { command: "vespin agent shell <id>", description: "A new shell in the agent's sandbox" },
    {
      command: "vespin agent shell <id> <shell>",
      description: "Attach to a shell that stands, from vespin agent shells",
    },
    { command: 'vespin agent shell <id> --title "dev server"', description: "A new shell, named" },
  ]),
);

export const shellsCommand = Command.make("shells", { agent: agentArgument }, ({ agent: id }) =>
  Effect.gen(function* () {
    const { hosted } = yield* session;
    const listed = yield* askService(hosted.agents.terminals, { id });
    const { sandbox, terminals } = listed;
    yield* answer({
      json: listed,
      lines:
        sandbox !== SANDBOX_STATE.RUNNING
          ? [`The agent's sandbox is ${sandbox}; it has no shells.`]
          : terminals.length === 0
            ? ["No shells. vespin agent shell <id> opens one."]
            : columns(terminals.map((each) => [each.id, each.title, each.command, each.cwd])),
      ids: terminals.map((each) => each.id),
    });
  }),
).pipe(
  Command.withDescription("List an agent's shells: its Terminal tab's, oldest first"),
  Command.withExamples([
    { command: "vespin agent shells <id>", description: "The shells to attach to" },
  ]),
);
