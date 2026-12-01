/**
 * relay.ts -- one attached shell: a panel's socket, the desktop's or the web app's, piped to the shell's PTY in the agent's sandbox, touching the sandbox while the terminal is used.
 *
 * A connection reaches its agent through the one rule every agent route
 * keeps, then attaches only to a sandbox that is running: a stopped one is
 * never woken here, which is the developer's resume and nothing else, and
 * one the agent has not opened yet is said to be starting. The shell is a
 * tmux session that outlives this connection, so a socket that drops — a
 * sleep, a network change, the function's own bound — reattaches to the same
 * process on the next. What was typed goes to the PTY as it came and what
 * the shell printed comes back as it came; neither is read, kept, logged, or
 * counted, here or anywhere the relay writes.
 *
 * The connection touches the sandbox (`@repo/sandbox`'s `touchedWhileUsed`)
 * from its attach and then while it is used, a byte typed in or printed by
 * the shell, so a developer typing after the agent's turn ended is never cut
 * off by its idle stop; a terminal left open and quiet is held up by its
 * shell's hold instead (`@repo/database`'s `agent-sandbox-holds.ts`).
 * Nothing here closes a connection for want of typing, and neither does the
 * host, which ends it only when the tab goes (`@repo/host`'s
 * `compose-terminals.ts`). While a terminal is connected, the GitHub token at the sandbox's firewall
 * is kept fresh on the rule the agent's own steps keep it by, claimed
 * in the store (`sandbox-terminal-lease.ts`) so two windows mint one token between them: the
 * connection reads when the token was last set on its sandbox session,
 * sleeps until that renewal is due, and reads again then, since another
 * window may have renewed it meanwhile, renewing only what is still due. A
 * renewal that fails gives its claim back, is logged, and is tried again
 * after the retry bound. A member's own token, which never ages, is set once
 * as the connection attaches instead, again after the retry bound only where
 * that set failed, and stays on the firewall past the connection's close,
 * until the sandbox stops or the next write replaces it. The shell is said to be attached
 * once the first renewal has ended, so a command typed at once finds the
 * token set, and what was typed before waits for it, up to a bound past
 * which the shell attaches at once.
 *
 * A run action's shell takes nothing typed: its tmux client is attached
 * read-only (`tmux.ts`'s `attachTerminal`), and the relay never hands it a
 * typed byte either, so only its size reaches it.
 *
 * How the connection ended is the close code the panel's host reads as the
 * tab's state (`@repo/features/terminal-wire`'s `TERMINAL_RELAY_CLOSE`).
 */

import {
  SANDBOX_STATE,
  TERMINAL_RELAY_CLOSE,
  TERMINAL_RELAY_FRAME,
  terminalRelayResizeSchema,
} from "@repo/features/terminal-wire";
import {
  type InteractiveShell,
  type ListedSandbox,
  ptyExitSchema,
  type SandboxError,
  touchedWhileUsed,
} from "@repo/sandbox";
import { readEither } from "@repo/wire/effect";
import {
  type Cause,
  Clock,
  DateTime,
  Deferred,
  Duration,
  Effect,
  Fiber,
  Option,
  Queue,
  Ref,
  Result,
  Schedule,
  type Scope,
  Stream,
} from "effect";
import { CODER } from "../agents/coder-host/bounds.js";
import type { FirewallSession, RepositoryCredential } from "../agents/sandbox-firewall.js";
import { type AgentSandboxService, ATTACH_REFUSED } from "../agents/terminal/agent-sandbox.js";
import { attachTerminal, TMUX } from "../agents/terminal/tmux.js";
import { jsonOf } from "../http/http-effect.js";
import { frameBytes } from "../http/socket.js";

const TERMINAL_RELAY_BOUNDS = {
  /** How long a connection waits to try a credential again whose renewal or set it could not finish, or whose claim another window holds. */
  CREDENTIAL_RETRY_AFTER: Duration.minutes(5),
  /** The most the desktop may send while its shell waits on its first token, a paste's largest piece; past it the shell attaches without waiting longer, so what was sent reaches it rather than piling up. */
  HELD_MAX_BYTES: 1024 * 1024,
  /** The environment the shell's PTY starts in: a terminal that speaks color, and text that is UTF-8. */
  ENV: ["TERM=xterm-256color", "COLORTERM=truecolor", "LANG=C.UTF-8"],
} as const;

/** One frame of a socket: text as text, binary as binary. */
export type RelayFrame = { readonly text: string } | { readonly bytes: Uint8Array };

/** One side of the relay: what it sends, in order and ending when it goes, and how to send to it and end it. */
export interface RelaySocket {
  readonly frames: Stream.Stream<RelayFrame>;
  readonly send: (frame: RelayFrame) => Effect.Effect<void>;
  readonly close: (code: number, reason?: string) => Effect.Effect<void>;
}

/** What a connection asks for: whose it is, the agent and shell it names, and the terminal's size. */
export interface RelayAsk {
  readonly userId: string;
  readonly agentId: string;
  readonly terminalId: string;
  readonly cols: number;
  readonly rows: number;
}

/** The agent a connection reached: whose agent it is, its conversation, under which its credential's renewal is claimed, and the session its sandbox is tagged with, none before it ran. */
export interface RelayAgent {
  /** The account whose agent it is, under which the launch at its sandbox's firewall is kept. */
  readonly userId: string;
  readonly conversationId: string;
  readonly sessionId: string | undefined;
  /** A fresh credential for the agent's repository: a token minted under the deployment's GitHub App, or its starter's own. */
  readonly repositoryCredential: Effect.Effect<RepositoryCredential, unknown>;
  /** Whether the agent's credential is its starter's own GitHub token, set once as a connection attaches rather than renewed. */
  readonly memberToken: boolean;
  /** The workspace's variables a shell made afresh for the connection starts with, read as it attaches. */
  readonly environment: Effect.Effect<Readonly<Record<string, string>>, unknown>;
  /** Whether the account may still have a shell in the sandbox as the attach finds it, asked again of the run it chose; every run where none is given. */
  readonly admits?: (sandbox: ListedSandbox) => Effect.Effect<boolean, SandboxError>;
}

/** What the relay stands on: the deployment's in production, a script's in a test. */
export interface RelayDependencies {
  /** The agent the account reaches by the one rule, standing; none for another workspace's, an archived agent, or no agent at all, and a failure where the store could not say. */
  readonly reach: (
    userId: string,
    agentId: string,
  ) => Effect.Effect<Option.Option<RelayAgent>, unknown>;
  readonly sandbox: AgentSandboxService;
  /** Opens the PTY's socket for the connection's scope. */
  readonly connect: (
    shell: InteractiveShell,
  ) => Effect.Effect<RelaySocket, SandboxError, Scope.Scope>;
  /** Touches the session's sandbox where it runs; one the sandbox did not confirm fails, and is tried again (`touchedWhileUsed`). */
  readonly touch: (sessionId: string) => Effect.Effect<void, SandboxError>;
  /** Claims the token's renewal on the running sandbox session, once per conversation per session within the refresh rule. */
  readonly claimRenewal: (
    conversationId: string,
    sandboxSessionId: string,
    now: Date,
    renewedBefore: Date,
  ) => Effect.Effect<boolean>;
  /** When the token was last claimed for renewal on the running sandbox session; none where it never was there, or where the store could not say. */
  readonly renewedAt: (
    conversationId: string,
    sandboxSessionId: string,
  ) => Effect.Effect<Option.Option<Date>>;
  /** Gives back a renewal claimed at the instant given that did not finish. */
  readonly releaseRenewal: (
    conversationId: string,
    sandboxSessionId: string,
    claimedAt: Date,
  ) => Effect.Effect<void>;
}

/** How the relay ends its own socket to the PTY, whatever ended the pipe: the shell goes on in tmux. */
const NORMAL_CLOSE = 1000;

/** Why the pipe ended, which picks the close the desktop reads. */
const PIPE_END = {
  DEVICE_LEFT: "device-left",
  UPSTREAM_LEFT: "upstream-left",
  EXITED: "exited",
} as const;

type PipeEnd = (typeof PIPE_END)[keyof typeof PIPE_END];

const readResize = readEither(terminalRelayResizeSchema);
const readPtyExit = readEither(ptyExitSchema);

/** The credential set at the firewall. */
function setCredential(
  deps: RelayDependencies,
  agent: RelayAgent,
  session: FirewallSession,
): Effect.Effect<void, unknown> {
  return Effect.flatMap(agent.repositoryCredential, (credential) =>
    deps.sandbox.setCredential(session, credential),
  );
}

/** The GitHub token renewed at the firewall where this connection claims it, answering whether it did; a renewal that failed or was cut off gives the claim back. */
function renewCredential(
  deps: RelayDependencies,
  agent: RelayAgent,
  session: FirewallSession,
  at: Date,
): Effect.Effect<boolean> {
  return Effect.gen(function* () {
    const { sandboxSessionId } = session;
    const renewedBefore = new Date(at.getTime() - Duration.toMillis(CODER.GITHUB_TOKEN_REFRESH));

    const claimed = yield* deps.claimRenewal(
      agent.conversationId,
      sandboxSessionId,
      at,
      renewedBefore,
    );

    if (!claimed) return false;

    return yield* setCredential(deps, agent, session).pipe(
      Effect.as(true),
      // Note that a connection closing mid-renewal interrupts it, and the claim goes back then too.
      Effect.onError(() => deps.releaseRenewal(agent.conversationId, sandboxSessionId, at)),
      Effect.catch(() =>
        Effect.as(Effect.logWarning("a terminal's GitHub credential was not renewed"), false),
      ),
    );
  });
}

/**
 * One round of keeping the token fresh, answering how long to sleep before
 * the next: until the last renewal on this session is due, where it is not
 * yet; a renewal's whole rule, where this connection renewed it; and the
 * retry bound, where it could not, or another window's claim stands, whose
 * instant the next round reads. The claim takes only a renewal strictly
 * older than the rule, so the sleep reaches one millisecond past its due.
 */
function credentialRound(
  deps: RelayDependencies,
  agent: RelayAgent,
  session: FirewallSession,
): Effect.Effect<Duration.Duration> {
  return Effect.gen(function* () {
    const renewedAt = yield* deps.renewedAt(agent.conversationId, session.sandboxSessionId);
    const at = yield* DateTime.nowAsDate;
    const refresh = Duration.toMillis(CODER.GITHUB_TOKEN_REFRESH);

    if (Option.isSome(renewedAt)) {
      const dueIn = renewedAt.value.getTime() + refresh - at.getTime();

      if (dueIn >= 0) return Duration.millis(dueIn + 1);
    }

    const renewed = yield* renewCredential(deps, agent, session, at);

    return renewed ? CODER.GITHUB_TOKEN_REFRESH : TERMINAL_RELAY_BOUNDS.CREDENTIAL_RETRY_AFTER;
  });
}

/**
 * The connection's GitHub token kept at the firewall for as long as its
 * scope stands, `firstSet` done once the first round has ended: an App
 * token renewed at each deadline, or a member's own set once, and again
 * after the retry bound only where the set failed.
 */
function keepCredential(
  deps: RelayDependencies,
  agent: RelayAgent,
  session: FirewallSession,
  firstSet: Deferred.Deferred<void>,
): Effect.Effect<void> {
  const firstDone = Deferred.succeed(firstSet, undefined);

  if (agent.memberToken) {
    const set = setCredential(deps, agent, session).pipe(
      Effect.tapError(() => Effect.logWarning("a terminal's GitHub credential was not set")),
      Effect.ensuring(firstDone),
    );

    return Effect.ignore(
      Effect.retry(set, {
        schedule: Schedule.spaced(TERMINAL_RELAY_BOUNDS.CREDENTIAL_RETRY_AFTER),
      }),
    );
  }

  return Effect.forever(
    Effect.flatMap(Effect.tap(credentialRound(deps, agent, session), firstDone), Effect.sleep),
  );
}

/**
 * The desktop's frames read into the relay's own queue, which ends when the
 * desktop goes. Until the shell attaches, `held` counts the bytes the queue
 * holds for it, and `overheld` is done once they pass the bound, so a mint
 * GitHub is slow to answer never has the relay hold whatever the desktop goes
 * on sending and never drops a byte of it either; once the shell attaches
 * `held` is none and the PTY takes what comes.
 */
function readDevice(
  device: RelaySocket,
  fromDevice: Queue.Queue<RelayFrame, Cause.Done>,
  held: Ref.Ref<number | undefined>,
  overheld: Deferred.Deferred<void>,
): Effect.Effect<void> {
  const read = Stream.runForEach(device.frames, (frame) =>
    Effect.gen(function* () {
      const bytes = yield* Ref.updateAndGet(held, (sum) =>
        sum === undefined ? undefined : sum + frameBytes(frame),
      );

      if (bytes !== undefined && bytes > TERMINAL_RELAY_BOUNDS.HELD_MAX_BYTES) {
        yield* Deferred.succeed(overheld, undefined);
      }

      yield* Queue.offer(fromDevice, frame);
    }),
  );

  return Effect.ensuring(read, Queue.end(fromDevice));
}

/** The desktop's frames to the PTY: typing as it came, which is a use, unless the shell is read-only, and a resize as the PTY's own frame, which is not. */
function deviceToPty(
  fromDevice: Stream.Stream<RelayFrame>,
  pty: RelaySocket,
  used: Effect.Effect<void>,
  readOnly: boolean,
): Effect.Effect<PipeEnd> {
  return Effect.gen(function* () {
    yield* Stream.runForEach(fromDevice, (frame) => {
      if ("bytes" in frame) return readOnly ? Effect.void : Effect.andThen(used, pty.send(frame));
      const resize = readResize(jsonOf(frame.text));

      if (Result.isFailure(resize)) return Effect.void;
      const { cols, rows } = resize.success;

      return pty.send({ text: JSON.stringify({ type: TERMINAL_RELAY_FRAME.RESIZE, cols, rows }) });
    });

    return PIPE_END.DEVICE_LEFT;
  });
}

/** The PTY's frames to the desktop: output as it came, which is a use, and its exit as the relay's own frame, which ends the pipe. */
function ptyToDevice(
  device: RelaySocket,
  pty: RelaySocket,
  used: Effect.Effect<void>,
): Effect.Effect<PipeEnd> {
  return Effect.gen(function* () {
    const exited = yield* Ref.make(false);
    yield* Stream.runForEachWhile(pty.frames, (frame) => {
      if ("bytes" in frame) return Effect.as(Effect.andThen(used, device.send(frame)), true);
      const exit = readPtyExit(jsonOf(frame.text));

      // A text frame that is not the exit is output the PTY server sent as text.
      if (Result.isFailure(exit)) {
        const output = device.send({ bytes: new TextEncoder().encode(frame.text) });

        return Effect.as(Effect.andThen(used, output), true);
      }

      const { code } = exit.success;

      return Effect.as(
        Effect.andThen(
          Ref.set(exited, true),
          device.send({ text: JSON.stringify({ type: TERMINAL_RELAY_FRAME.EXITED, code }) }),
        ),
        false,
      );
    });

    return (yield* Ref.get(exited)) ? PIPE_END.EXITED : PIPE_END.UPSTREAM_LEFT;
  });
}

/** The close each end of the pipe is answered with; a desktop that left takes nothing. */
const CLOSE_OF_END = {
  [PIPE_END.UPSTREAM_LEFT]: TERMINAL_RELAY_CLOSE.UNAVAILABLE,
  [PIPE_END.EXITED]: TERMINAL_RELAY_CLOSE.EXITED,
} as const satisfies Record<Exclude<PipeEnd, typeof PIPE_END.DEVICE_LEFT>, number>;

/** One connection, from its reach to its close, everything it opens belonging to the scope it runs in. */
export function relayTerminal(
  device: RelaySocket,
  ask: RelayAsk,
  deps: RelayDependencies,
): Effect.Effect<void, never, Scope.Scope> {
  return Effect.gen(function* () {
    const reached = yield* Effect.result(deps.reach(ask.userId, ask.agentId));

    if (Result.isFailure(reached)) return yield* device.close(TERMINAL_RELAY_CLOSE.UNAVAILABLE);

    if (Option.isNone(reached.success)) return yield* device.close(TERMINAL_RELAY_CLOSE.GONE);
    const agent = reached.success.value;

    if (agent.sessionId === undefined) return yield* device.close(TERMINAL_RELAY_CLOSE.STARTING);

    // Note that a shell still starts where the variables could not be read, without them, rather than leaving the tab unattached.
    const environment = yield* agent.environment.pipe(
      Effect.catch(() => Effect.as(Effect.logWarning("a terminal's variables were not read"), {})),
    );

    const attached = yield* Effect.result(
      deps.sandbox.attach(agent.sessionId, ask.terminalId, environment, agent.admits),
    );

    if (Result.isFailure(attached)) return yield* device.close(TERMINAL_RELAY_CLOSE.UNAVAILABLE);
    const sandbox = attached.success;

    // A run the account may no longer have a shell in reads as the agent gone to it, as a reach refused does.
    if (sandbox.state === ATTACH_REFUSED) return yield* device.close(TERMINAL_RELAY_CLOSE.GONE);

    if (sandbox.state !== SANDBOX_STATE.RUNNING) {
      return yield* device.close(
        sandbox.state === SANDBOX_STATE.STOPPED
          ? TERMINAL_RELAY_CLOSE.STOPPED
          : TERMINAL_RELAY_CLOSE.STARTING,
      );
    }

    // An attach is a use, and so is every byte typed or printed after it: the sandbox is touched while the terminal is used, never for standing open alone.
    const lastUsed = yield* Ref.make(yield* Clock.currentTimeMillis);
    yield* touchedWhileUsed(deps.touch(agent.sessionId), Ref.get(lastUsed));
    const used = Effect.flatMap(Clock.currentTimeMillis, (at) => Ref.set(lastUsed, at));
    // Note that the desktop's frames are read from here on into a queue of the relay's own, because the first renewal waits on the desktop leaving while what it typed waits for the shell.
    const fromDevice = yield* Queue.make<RelayFrame, Cause.Done>();
    const held = yield* Ref.make<number | undefined>(0);
    const overheld = yield* Deferred.make<void>();
    const deviceLeft = yield* Effect.forkScoped(readDevice(device, fromDevice, held, overheld));

    const session: FirewallSession = {
      userId: agent.userId,
      name: sandbox.sandboxName,
      sandboxSessionId: sandbox.sandboxSessionId,
    };

    const firstRenewed = yield* Deferred.make<void>();
    yield* Effect.forkScoped(keepCredential(deps, agent, session, firstRenewed));
    const pty = yield* Effect.result(deps.connect(sandbox.shell));

    if (Result.isFailure(pty)) return yield* device.close(TERMINAL_RELAY_CLOSE.UNAVAILABLE);
    const start = attachTerminal(ask.terminalId);
    yield* pty.success.send({
      text: JSON.stringify({
        type: "start",
        command: start.command,
        args: start.args,
        env: TERMINAL_RELAY_BOUNDS.ENV,
        cwd: TMUX.START_DIRECTORY,
        cols: ask.cols,
        rows: ask.rows,
      }),
    });

    // A shell is attached once its sandbox's firewall holds a token, so a command typed at once reaches GitHub; a desktop that leaves first ends the renewal with the scope.
    // Note that a desktop sending past the bound is attached at once instead, its renewal going on beside the pipe, because what it sent is owed to the shell.
    const leftFirst = yield* Effect.raceAll([
      Effect.as(Deferred.await(firstRenewed), false),
      Effect.as(Deferred.await(overheld), false),
      Effect.as(Fiber.join(deviceLeft), true),
    ]);

    yield* Ref.set(held, undefined);

    if (leftFirst) return yield* pty.success.close(NORMAL_CLOSE);
    yield* device.send({ text: JSON.stringify({ type: TERMINAL_RELAY_FRAME.ATTACHED }) });

    const end = yield* Effect.raceAll([
      deviceToPty(Stream.fromQueue(fromDevice), pty.success, used, sandbox.readOnly),
      ptyToDevice(device, pty.success, used),
    ]);

    yield* pty.success.close(NORMAL_CLOSE);

    if (end !== PIPE_END.DEVICE_LEFT) yield* device.close(CLOSE_OF_END[end]);
  });
}
