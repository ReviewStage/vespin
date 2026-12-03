import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import {
  SANDBOX_STATE,
  type SandboxState,
  TERMINAL_RELAY_CLOSE,
} from "@repo/features/terminal-wire";
import { SandboxUnavailable } from "@repo/sandbox";
import { type Cause, Clock, Deferred, Effect, Option, Queue, Redacted, Stream } from "effect";
import type { AgentSandboxService } from "../agents/terminal/agent-sandbox.js";
import {
  type RelayAgent,
  type RelayDependencies,
  type RelayFrame,
  type RelaySocket,
  relayTerminal,
} from "./relay.js";

/**
 * One attached shell as the relay pipes it, over sockets and a sandbox that
 * answer from a script, on the test clock: an agent the account does not
 * reach is gone, one with no sandbox yet is starting, a sandbox the attach
 * leaves stopped closes as that, and a running one is attached through tmux, typing and
 * resizes reaching the PTY and its output reaching the desktop; the shell's
 * exit ends the connection as exited; an open connection touches its
 * sandbox, typed in or not; and the GitHub token at the firewall is
 * set when due, once between two connections, and claimed again only at its
 * deadline, or, where it is a member's own, once as the terminal attaches.
 */

const AGENT = "agent-1";
const SHELL = "8b3c7a1e-2f4d-4c6b-9e0a-1d2f3a4b5c6d";
const CONVERSATION = "conversation-1";
const SANDBOX_SESSION = "sbs_running";
const ASK = { userId: "user-1", agentId: AGENT, terminalId: SHELL, cols: 120, rows: 32 };

const CREDENTIAL = {
  token: Redacted.make("ghs_fixture"),
  fullName: "Acme/Relay",
  access: { kind: GITHUB_ACCESS.APP },
} as const;

/** One side of the relay as a test drives it: frames pushed in, and what the relay sent and how it closed, kept. */
const scriptedSocket = Effect.gen(function* () {
  const inbound = yield* Queue.make<RelayFrame, Cause.Done>();
  const sent: RelayFrame[] = [];
  const closed: number[] = [];

  const socket: RelaySocket = {
    frames: Stream.fromQueue(inbound),
    send: (frame) => Effect.sync(() => void sent.push(frame)),
    close: (code) =>
      Effect.andThen(
        Effect.sync(() => void closed.push(code)),
        Queue.end(inbound),
      ),
  };

  return {
    socket,
    push: (frame: RelayFrame) => Queue.offer(inbound, frame),
    leave: Queue.end(inbound),
    sent,
    closed,
  };
});

type Scripted = Effect.Success<typeof scriptedSocket>;

/** The relay's world as the scenario has it: the agent reached or not, its sandbox standing as given, and one lease every connection shares. */
function world(options: {
  readonly agent?: Option.Option<RelayAgent>;
  readonly sandbox?: SandboxState;
  readonly pty: Scripted;
  /** Whether tmux holds no such shell. */
  /** Whether the shell is a run action's, which takes nothing typed. */
  readonly readOnly?: boolean;
  /** How many of the first mints GitHub refuses. */
  readonly tokensRefused?: number;
  /** What GitHub answers a mint only after; never, where it is never done. */
  readonly tokensWait?: Deferred.Deferred<void>;
  /** Whether the agent's credential is its starter's own token. */
  readonly memberToken?: boolean;
  /** How many of the first touches the sandbox does not confirm. */
  readonly touchesUnconfirmed?: number;
}) {
  let touchesAsked = 0;
  let credentialAt: number | undefined;
  const policies: string[] = [];
  const touched: { readonly sessionId: string; readonly at: number }[] = [];
  const claims: number[] = [];

  const asked = {
    attached: 0,
    resumed: 0,
    tokens: 0,
    released: 0,
    claims,
    policies,
    touched,
  };

  const sandbox: AgentSandboxService = {
    terminals: () => Effect.die("the relay lists nothing"),
    listeningPorts: () => Effect.die("the relay lists no ports"),
    share: () => Effect.die("the relay shares nothing"),
    unshare: () => Effect.die("the relay shares nothing"),
    preview: () => Effect.die("the relay previews nothing"),
    shared: () => Effect.die("the relay shares nothing"),
    start: () => Effect.die("the relay starts nothing"),
    rename: () => Effect.die("the relay renames nothing"),
    kill: () => Effect.die("the relay kills nothing"),
    run: () => Effect.die("the relay runs no run action"),
    stop: () => Effect.die("the relay stops no run action"),
    resume: () =>
      Effect.sync(() => {
        asked.resumed += 1;

        return SANDBOX_STATE.RUNNING;
      }),
    attach: () =>
      Effect.sync(() => {
        asked.attached += 1;
        const state = options.sandbox ?? SANDBOX_STATE.RUNNING;

        return state === SANDBOX_STATE.RUNNING
          ? {
              state,
              sandboxName: "sandbox-relay",
              sandboxSessionId: SANDBOX_SESSION,
              shell: { url: "wss://pty.test", token: Redacted.make("pty-token") },
              readOnly: options.readOnly ?? false,
            }
          : { state };
      }),
    open: () => Effect.die("the relay opens no PTY of its own"),
    setCredential: ({ sandboxSessionId }) =>
      Effect.sync(() => void asked.policies.push(sandboxSessionId)),
  };

  const agent: RelayAgent = {
    userId: "user-relay",
    conversationId: CONVERSATION,
    sessionId: "wrun_1",
    repositoryCredential: Effect.suspend(() => {
      asked.tokens += 1;

      const answer =
        asked.tokens <= (options.tokensRefused ?? 0)
          ? Effect.fail("GitHub refused the mint")
          : Effect.succeed(CREDENTIAL);

      return options.tokensWait === undefined
        ? answer
        : Effect.andThen(Deferred.await(options.tokensWait), answer);
    }),
    memberToken: options.memberToken ?? false,
    environment: Effect.succeed({}),
  };

  const deps: RelayDependencies = {
    reach: () => Effect.succeed(options.agent ?? Option.some(agent)),
    sandbox,
    connect: () => Effect.succeed(options.pty.socket),
    claimRenewal: (_conversation, _session, now, renewedBefore) =>
      Effect.sync(() => {
        asked.claims.push(now.getTime());

        if (credentialAt !== undefined && credentialAt >= renewedBefore.getTime()) return false;
        credentialAt = now.getTime();

        return true;
      }),
    renewedAt: () =>
      Effect.sync(() => Option.fromNullishOr(credentialAt).pipe(Option.map((at) => new Date(at)))),
    releaseRenewal: (_conversation, _session, claimedAt) =>
      Effect.sync(() => {
        asked.released += 1;

        if (credentialAt === claimedAt.getTime()) credentialAt = undefined;
      }),
    touch: (sessionId) =>
      Effect.suspend(() => {
        touchesAsked += 1;

        if (touchesAsked <= (options.touchesUnconfirmed ?? 0)) {
          return Effect.fail(new SandboxUnavailable({}));
        }

        return Effect.flatMap(Clock.currentTimeMillis, (at) =>
          Effect.sync(() => void touched.push({ sessionId, at })),
        );
      }),
  };

  /** Another window's renewal of the token, at the instant given. */
  const renewElsewhere = (at: number) =>
    Effect.sync(() => {
      credentialAt = at;
    });

  return { deps, asked, renewElsewhere };
}

it.effect(
  "an agent the account does not reach is gone, and one with no sandbox yet is starting",
  () =>
    Effect.gen(function* () {
      const pty = yield* scriptedSocket;
      const gone = yield* scriptedSocket;
      const starting = yield* scriptedSocket;
      const unreached = world({ agent: Option.none(), pty });

      const unopened = world({
        agent: Option.some({
          userId: "user-relay",
          conversationId: CONVERSATION,
          sessionId: undefined,
          repositoryCredential: Effect.die("no token"),
          memberToken: false,
          environment: Effect.succeed({}),
        }),
        pty,
      });

      yield* Effect.scoped(relayTerminal(gone.socket, ASK, unreached.deps));
      yield* Effect.scoped(relayTerminal(starting.socket, ASK, unopened.deps));

      assert.deepEqual(gone.closed, [TERMINAL_RELAY_CLOSE.GONE]);
      assert.deepEqual(starting.closed, [TERMINAL_RELAY_CLOSE.STARTING]);
      assert.equal(unreached.asked.attached + unopened.asked.attached, 0);
    }),
);
