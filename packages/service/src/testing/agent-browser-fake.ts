import { recordedSessionSandbox } from "@repo/database/testing";
import {
  type CommandAsk,
  type CommandRun,
  type OpenedSandbox,
  SANDBOX_STATUS,
  type SandboxError,
  type SandboxService,
  type SandboxStatus,
} from "@repo/sandbox";
import { MEMORY_PROVIDER, memorySandbox, sandboxRegistryOver } from "@repo/sandbox/testing";
import {
  type Cause,
  Effect,
  Layer,
  Option,
  Predicate,
  Queue,
  Redacted,
  Ref,
  Schema,
  Stream,
} from "effect";
import {
  AgentBrowser,
  BROWSER_UNREACHABLE,
  BrowserUnreachable,
  type CdpDialerService,
} from "../agents/browser/agent-browser.js";
import type { PageTarget } from "../agents/browser/browser-cdp.js";
import { BROWSER_START_OUTPUT } from "../agents/browser/sandbox-browser.js";
import type { AgentImageService } from "../agents/coder-host/agent-image.js";
import { PORT_PROXY, PORT_PROXY_SOURCE, PortProxyKey } from "../agents/sandbox-port-proxy.js";
import { fixtureAgentImage } from "./agent-image-fake.js";

const CHROME_ERROR = { NO_METHOD: -32601, INVALID_PARAMS: -32602 } as const;

export type FakeCdpAnswer =
  | { readonly result: unknown; readonly events?: readonly unknown[] }
  | { readonly error: { readonly code: number; readonly message: string } };

export interface FakeCdpCommand {
  readonly method: string;
  readonly params: NonNullable<(typeof CommandMessageSchema.Type)["params"]>;
  readonly sessionId?: string | undefined;
}

export interface FakeCdpPeer {
  readonly pages: Effect.Effect<readonly PageTarget[]>;
  readonly answer: (command: FakeCdpCommand) => Effect.Effect<FakeCdpAnswer>;
}

const CommandMessageSchema = Schema.Struct({
  id: Schema.Number,
  method: Schema.String,
  params: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
  sessionId: Schema.optional(Schema.String),
});

const decodeCommandMessage = Schema.decodeUnknownOption(
  Schema.fromJsonString(CommandMessageSchema),
);

export function fakeCdpPeer(
  options: {
    readonly pages?: readonly PageTarget[];
    readonly answer?: (command: FakeCdpCommand) => FakeCdpAnswer | undefined;
  } = {},
): Effect.Effect<FakeCdpPeer> {
  return Effect.gen(function* () {
    const pages = yield* Ref.make<readonly PageTarget[]>(
      options.pages ?? [{ targetId: "page-blank", url: "about:blank", title: "" }],
    );

    const created = yield* Ref.make(0);

    const known = (command: FakeCdpCommand): Effect.Effect<FakeCdpAnswer> =>
      Effect.gen(function* () {
        const { params } = command;

        if (command.method === "Target.getTargets") {
          const held = yield* Ref.get(pages);
          const infos = held.map((page) => ({ ...page, type: "page", attached: false }));

          return {
            result: {
              targetInfos: [
                ...infos,
                { targetId: "worker-1", type: "service_worker", url: "", title: "" },
              ],
            },
          };
        }

        if (command.method === "Target.createTarget") {
          const targetId = `page-${yield* Ref.updateAndGet(created, (count) => count + 1)}`;
          const url = Predicate.isString(params.url) ? params.url : "about:blank";
          yield* Ref.update(pages, (held) => [...held, { targetId, url, title: "" }]);

          return { result: { targetId } };
        }

        if (command.method === "Target.closeTarget") {
          const held = yield* Ref.get(pages);

          if (!held.some((page) => page.targetId === params.targetId)) {
            return {
              error: {
                code: CHROME_ERROR.INVALID_PARAMS,
                message: "No target with given id found",
              },
            };
          }

          yield* Ref.set(
            pages,
            held.filter((page) => page.targetId !== params.targetId),
          );

          return { result: {} };
        }

        return {
          error: { code: CHROME_ERROR.NO_METHOD, message: `'${command.method}' wasn't found` },
        };
      });

    return {
      pages: Ref.get(pages),
      answer: (command) => {
        const own = options.answer?.(command);

        return own === undefined ? known(command) : Effect.succeed(own);
      },
    };
  });
}

export function fakeCdpDialer(peer: FakeCdpPeer): CdpDialerService {
  return {
    dial: () =>
      Effect.gen(function* () {
        const output = yield* Queue.make<string, Cause.Done>();
        yield* Effect.addFinalizer(() => Queue.end(output));

        return {
          messages: Stream.fromQueue(output),
          send: (message) =>
            Effect.gen(function* () {
              const command = decodeCommandMessage(message);

              if (Option.isNone(command)) return;
              const { id, method, params, sessionId } = command.value;
              const answer = yield* peer.answer({ method, params: params ?? {}, sessionId });

              const session = sessionId === undefined ? {} : { sessionId };

              const { events = [], ...reply } =
                "result" in answer ? answer : { ...answer, events: [] };

              yield* Queue.offer(output, JSON.stringify({ id, ...reply, ...session }));
              yield* Queue.offerAll(
                output,
                events.map((event) => JSON.stringify(event)),
              );
            }),
        };
      }),
  };
}

interface FakeSandboxScenario {
  readonly status: SandboxStatus;
  readonly resumeRefusal?: SandboxError;
  readonly resumeRefusals?: number;
}

const FAKE_SANDBOX = {
  RECORDED_NAME: "agent-sandbox-browser-fixture",
  RUNNING_SESSION: "sbs_running",
  RESUMED_SESSION: "sbs_resumed",
} as const;

export const FAKE_IMAGE: AgentImageService = fixtureAgentImage();

const FAKE_PROXY_BEARER_FILE = `/home/vercel-sandbox/${PORT_PROXY.BEARER_FILE}`;

export const fakePortProxyKey = Layer.succeed(
  PortProxyKey,
  Redacted.make("fixture-auth-secret-0123456789abcdefg"),
);

export const recordedFakeSandbox = (userId: string, sessionId: string) =>
  recordedSessionSandbox(userId, sessionId, {
    provider: MEMORY_PROVIDER,
    namespace: "",
    instanceId: FAKE_SANDBOX.RECORDED_NAME,
  });

export function fakeSandboxApi(scenario: FakeSandboxScenario) {
  const ran: { readonly sandboxSessionId: string; readonly ask: CommandAsk }[] = [];
  let status: SandboxStatus = scenario.status;
  let current: string = FAKE_SANDBOX.RUNNING_SESSION;
  let browserUp = false;
  let name: string = FAKE_SANDBOX.RECORDED_NAME;

  let refusedResumes = 0;

  const resumeRefused = () =>
    scenario.resumeRefusal === undefined ||
    refusedResumes++ >= (scenario.resumeRefusals ?? Number.POSITIVE_INFINITY)
      ? undefined
      : Effect.fail(scenario.resumeRefusal);

  const listed = (): OpenedSandbox => ({ name, status, running: current });

  const resumed = () =>
    Effect.sync(() => {
      if (status === SANDBOX_STATUS.RUNNING) return listed();
      status = SANDBOX_STATUS.RUNNING;
      current = FAKE_SANDBOX.RESUMED_SESSION;
      browserUp = false;

      return listed();
    });

  const api: SandboxService = {
    ...memorySandbox().service,
    get: (asked) => Effect.succeed(asked === name ? listed() : undefined),
    getOrCreate: (ask) =>
      resumeRefused() ??
      Effect.andThen(
        Effect.sync(() => {
          name = ask.id ?? ask.label;
        }),
        Effect.map(resumed(), (sandbox) => ({ sandbox, created: false })),
      ),
    run: (target, ask) =>
      Effect.sync((): CommandRun => {
        const sandboxSessionId = Predicate.isString(target) ? current : target.running;
        ran.push({ sandboxSessionId, ask });

        if (ask.args.includes(PORT_PROXY_SOURCE)) {
          return { exitCode: 0, stdout: `${FAKE_PROXY_BEARER_FILE}\n`, stderr: "" };
        }

        const stdout = browserUp ? BROWSER_START_OUTPUT.ATTACHED : BROWSER_START_OUTPUT.STARTED;
        browserUp = true;

        return { exitCode: 0, stdout: `${stdout}\n`, stderr: "" };
      }),
    writeFiles: () => Effect.void,
    route: (_target, port) =>
      Effect.succeed({ port, url: `https://sbx-fixture-${port}.memory`, token: undefined }),
  };

  return { api, registry: sandboxRegistryOver(api), ran };
}

export const noSandboxBrowserLayer: Layer.Layer<AgentBrowser> = Layer.succeed(AgentBrowser, {
  ensure: () => Effect.fail(new BrowserUnreachable({ reason: BROWSER_UNREACHABLE.NOT_OPENED })),
  startRecording: () =>
    Effect.fail(new BrowserUnreachable({ reason: BROWSER_UNREACHABLE.NOT_OPENED })),
  markRecording: () =>
    Effect.fail(new BrowserUnreachable({ reason: BROWSER_UNREACHABLE.NOT_OPENED })),
  stopRecording: () =>
    Effect.fail(new BrowserUnreachable({ reason: BROWSER_UNREACHABLE.NOT_OPENED })),
  connect: () => Effect.fail(new BrowserUnreachable({ reason: BROWSER_UNREACHABLE.NOT_OPENED })),
});
