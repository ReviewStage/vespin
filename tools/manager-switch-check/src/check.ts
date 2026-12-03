/**
 * check.ts -- switches a throwaway Manager between harnesses on a Preview, as a client does, and checks each switch answers.
 *
 * Run it against a Vercel Preview, never production (it refuses Vespin's own
 * hosts):
 *
 *   VESPIN_URL=https://<preview>.vercel.app VESPIN_E2E_TOKEN=<cli token> \
 *     pnpm --filter @repo/manager-switch-check check
 *
 * VESPIN_E2E_TOKEN is a test account's CLI token (`vespin login` against the
 * Preview, or `vespin token`), sent as its bearer and never printed.
 * VERCEL_AUTOMATION_BYPASS_SECRET, where set, is sent as Vercel's
 * `x-vercel-protection-bypass` header. VESPIN_E2E_WORKSPACE names the
 * workspace by id or slug where the account has several. VESPIN_E2E_MANAGER
 * names an existing Manager to switch instead of a throwaway one, which is
 * then left unarchived.
 *
 * It creates a Manager on Claude, then for each step (`plan.ts`) changes its
 * model (`agents.change`), sends a chat message (`messages.chatSend`), and
 * polls the chat until the Manager replies with the step's nonce, about
 * three minutes at most. The last step sends while a cross-harness change is
 * still under way, which must be held, never refused. It prints a table and
 * exits non-zero on any failure, archiving the Manager it made either way.
 */

import { randomUUID } from "node:crypto";
import { NodeRuntime } from "@effect/platform-node";
import { cliIdentity } from "@repo/credentials/cli";
import { fixedBearer, HostedAgentClient } from "@repo/features";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { resolveCliWorkspace } from "@repo/features/cli-workspace";
import { CLIENT_PLATFORM, clientNamedOnService } from "@repo/features/client-identity";
import { askLiveRead, hostedCall } from "@repo/features/hosted-call";
import { type HostedClient, hostedClient } from "@repo/features/hosted-link";
import { LINK_HOME, LINK_HOST_ALIASES } from "@repo/features/link-home";
import { MANAGER_CHAT_AUTHOR, MANAGER_CHAT_READ } from "@repo/features/manager-chat-live";
import type { ModelChoice } from "@repo/features/models-wire";
import {
  Clock,
  Config,
  Console,
  Data,
  Duration,
  Effect,
  Fiber,
  Layer,
  Option,
  Redacted,
  Schema,
} from "effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import {
  missingProviders,
  modelPicks,
  outcomeTable,
  type PlannedStep,
  STEP_MODE,
  STEPS,
  type StepOutcome,
} from "./plan.js";

const ENVIRONMENT = {
  URL: "VESPIN_URL",
  TOKEN: "VESPIN_E2E_TOKEN",
  BYPASS: "VERCEL_AUTOMATION_BYPASS_SECRET",
  WORKSPACE: "VESPIN_E2E_WORKSPACE",
  MANAGER: "VESPIN_E2E_MANAGER",
} as const;

const BYPASS_HEADER = "x-vercel-protection-bypass";

const ACCOUNT_PATH = "/api/auth";

const REPLY_TIMEOUT = Duration.minutes(3);

const CHAT_POLL = Duration.seconds(3);

/** How long the overlapped step waits after starting the change before it sends, so the change is the service's first. */
const OVERLAP_LEAD = Duration.millis(300);

const OUTCOME_WORDS = {
  OK: "ok",
  ACCEPTED: "accepted",
  ACCEPTED_MID_CHANGE: "accepted mid-change",
  ACCEPTED_AFTER_CHANGE: "accepted after change",
  NO_REPLY: "no reply within 3 min",
} as const;

const PRODUCTION_HOSTS: readonly string[] = [LINK_HOME.HOST, ...LINK_HOST_ALIASES];

const settingsConfig = Config.all({
  url: Config.String(ENVIRONMENT.URL),
  token: Config.Redacted(ENVIRONMENT.TOKEN),
  bypass: Config.option(Config.Redacted(ENVIRONMENT.BYPASS)),
  workspace: Config.option(Config.String(ENVIRONMENT.WORKSPACE)),
  manager: Config.option(Config.String(ENVIRONMENT.MANAGER)),
});

class CheckFailed extends Data.TaggedError("CheckFailed")<{ readonly message: string }> {}

type Settings = Config.Success<typeof settingsConfig>;

interface Failed {
  readonly failure: string;
  readonly cause?: { readonly refusal?: string; readonly status?: number; readonly code?: string };
}

interface Check {
  readonly client: HostedAgentClient;
  readonly hosted: HostedClient;
  readonly userId: string;
  readonly agentId: string;
}

function failureWords(failed: Failed): string {
  const { cause } = failed;
  const detail = [cause?.refusal, cause?.code, cause?.status].filter((part) => part !== undefined);

  return detail.length === 0 ? failed.failure : `${failed.failure} (${detail.join(", ")})`;
}

function previewOrigin(url: string): Effect.Effect<string, CheckFailed> {
  if (!URL.canParse(url)) {
    return Effect.fail(new CheckFailed({ message: `${ENVIRONMENT.URL} is no address.` }));
  }

  const { origin, hostname } = new URL(url);

  const production = PRODUCTION_HOSTS.some(
    (host) => hostname === host || hostname.endsWith(`.${host}`),
  );

  return production
    ? Effect.fail(new CheckFailed({ message: `${origin} is production; name a Preview.` }))
    : Effect.succeed(origin);
}

/** Fetch, named as the CLI on the Preview, with Vercel's bypass header on its requests where one is set. */
function previewHttp(origin: string, bypass: Option.Option<Redacted.Redacted>) {
  return Layer.effect(
    HttpClient.HttpClient,
    Effect.map(HttpClient.HttpClient, (http) => {
      const named = clientNamedOnService(
        http,
        { platform: CLIENT_PLATFORM.CLI, version: "" },
        origin,
      );

      return Option.match(bypass, {
        onNone: () => named,
        onSome: (secret) =>
          HttpClient.mapRequest(named, (request) =>
            request.url.startsWith(`${origin}/`)
              ? HttpClientRequest.setHeader(request, BYPASS_HEADER, Redacted.value(secret))
              : request,
          ),
      });
    }),
  ).pipe(Layer.provide(FetchHttpClient.layer));
}

function nonceText(step: PlannedStep, choice: ModelChoice, nonce: string): string {
  return [
    `Manager switch check: "${step.name}" (${choice.model}).`,
    `Reply in this chat with exactly this word and nothing else: ${nonce}`,
  ].join(" ");
}

const replied = Effect.fnUntraced(function* (check: Check, nonce: string) {
  const answer = yield* askLiveRead(
    check.hosted.live,
    MANAGER_CHAT_READ,
    { id: check.agentId, userId: check.userId },
    {},
  );

  if ("failure" in answer) return false;
  const rows = answer.queries.messages.rows ?? [];
  const page = Schema.decodeUnknownOption(MANAGER_CHAT_READ.rows)({ messages: rows });

  return Option.match(page, {
    onNone: () => false,
    onSome: ({ messages }) =>
      messages.some(
        (message) =>
          message.authorKind === MANAGER_CHAT_AUTHOR.AGENT &&
          message.text.toLowerCase().includes(nonce),
      ),
  });
});

/** The milliseconds from `sentAt` until the Manager's reply names `nonce`, or none past the timeout. */
const replyAfter = Effect.fnUntraced(function* (check: Check, nonce: string, sentAt: number) {
  const deadline = sentAt + Duration.toMillis(REPLY_TIMEOUT);

  for (;;) {
    if (yield* replied(check, nonce)) return (yield* Clock.currentTimeMillis) - sentAt;

    if ((yield* Clock.currentTimeMillis) > deadline) return undefined;
    yield* Effect.sleep(CHAT_POLL);
  }
});

/** How an accepted send reads; the overlapped step's says whether its change was still open when the send was answered, as the case means it to be. */
function acceptedWords(step: PlannedStep, midChange: boolean): string {
  if (step.mode !== STEP_MODE.OVERLAPPED) return OUTCOME_WORDS.ACCEPTED;

  return midChange ? OUTCOME_WORDS.ACCEPTED_MID_CHANGE : OUTCOME_WORDS.ACCEPTED_AFTER_CHANGE;
}

const timedChange = Effect.fnUntraced(function* (check: Check, choice: ModelChoice) {
  const [took, answer] = yield* Effect.timed(check.client.choose(check.agentId, choice));

  return {
    endedAt: yield* Clock.currentTimeMillis,
    changeMs: Math.round(Duration.toMillis(took)),
    change: "failure" in answer ? failureWords(answer) : OUTCOME_WORDS.OK,
    changed: !("failure" in answer),
  };
});

const runStep = Effect.fnUntraced(function* (check: Check, step: PlannedStep, choice: ModelChoice) {
  const nonce = `check-${randomUUID().slice(0, 8)}`;
  const changing = yield* Effect.forkChild(timedChange(check, choice));

  if (step.mode === STEP_MODE.OVERLAPPED) yield* Effect.sleep(OVERLAP_LEAD);
  else yield* Fiber.await(changing);

  const sentAt = yield* Clock.currentTimeMillis;

  const sent = yield* check.client.chatSend(check.agentId, {
    text: nonceText(step, choice, nonce),
    clientKey: randomUUID(),
  });

  const answeredAt = yield* Clock.currentTimeMillis;
  const accepted = !("failure" in sent);
  const replyMs = accepted ? yield* replyAfter(check, nonce, sentAt) : undefined;
  const { endedAt, changeMs, change, changed } = yield* Fiber.join(changing);

  const failure = !changed
    ? `change refused: ${change}`
    : !accepted
      ? "send refused"
      : replyMs === undefined
        ? OUTCOME_WORDS.NO_REPLY
        : undefined;

  const outcome: StepOutcome = {
    step: step.name,
    model: choice.model,
    changeMs,
    change,
    send: "failure" in sent ? failureWords(sent) : acceptedWords(step, endedAt > answeredAt),
    replyMs,
    failure,
  };

  yield* Console.log(`${step.name}: ${failure ?? OUTCOME_WORDS.OK}`);

  return outcome;
});

const accountId = Effect.fnUntraced(function* (origin: string, token: Redacted.Redacted) {
  const identity = yield* Effect.mapError(
    cliIdentity(`${origin}${ACCOUNT_PATH}`, fixedBearer(Redacted.value(token))),
    (failed) => new CheckFailed({ message: failed.message }),
  );

  if (identity.id !== undefined) return identity.id;

  return yield* new CheckFailed({ message: "The Preview did not say which account the token is." });
});

const workspaceId = Effect.fnUntraced(function* (
  hosted: HostedClient,
  named: Option.Option<string>,
) {
  const answer = yield* hostedCall(hosted.workspaces.list, undefined);

  if ("failure" in answer) {
    return yield* new CheckFailed({ message: `Workspaces unread: ${failureWords(answer)}` });
  }

  const environment = Option.getOrUndefined(named);
  const resolved = resolveCliWorkspace({ environment }, answer.workspaces);

  if ("workspace" in resolved) return resolved.workspace.id;

  return yield* new CheckFailed({
    message: `Name the workspace with ${ENVIRONMENT.WORKSPACE}; the account has ${answer.workspaces.length}.`,
  });
});

/** A Manager made for the check on `choice`, archived as the check ends however it ends. */
const throwawayManager = Effect.fnUntraced(function* (
  client: HostedAgentClient,
  workspace: string,
  choice: ModelChoice,
) {
  const created = yield* client.createManager({
    idempotencyKey: randomUUID(),
    workspaceId: workspace,
    name: "Manager switch check",
    runsOn: { machine: AGENT_MACHINE.VERCEL },
    model: choice.model,
    effort: choice.effort,
  });

  if ("failure" in created) {
    return yield* new CheckFailed({
      message: `The Manager was not created: ${failureWords(created)}`,
    });
  }

  const { id } = created.agent;
  yield* Console.log(`Created Manager ${id} on ${choice.model}.`);

  yield* Effect.addFinalizer(() =>
    Effect.flatMap(client.archive(id, { archived: true }), (archived) =>
      Console.log(
        "failure" in archived
          ? `Manager ${id} was not archived: ${failureWords(archived)}`
          : `Archived Manager ${id}.`,
      ),
    ),
  );

  return id;
});

const check = Effect.fnUntraced(function* (settings: Settings, origin: string) {
  const credential = fixedBearer(Redacted.value(settings.token));
  const client = new HostedAgentClient({ serviceBaseUrl: origin, credential });
  const hosted = hostedClient({ baseUrl: origin, credential });

  const catalog = yield* client.models();

  if ("failure" in catalog) {
    return yield* new CheckFailed({ message: `Models unread: ${failureWords(catalog)}` });
  }

  const picks = modelPicks(catalog.models);
  const missing = missingProviders(picks);

  if (missing.length > 0) {
    return yield* new CheckFailed({
      message: `The account has no usable model of ${missing.join(", ")}: connect its key or plan.`,
    });
  }

  const userId = yield* accountId(origin, settings.token);
  const start = STEPS[0] === undefined ? undefined : picks[STEPS[0].provider];

  if (start === undefined) return yield* new CheckFailed({ message: "No first step." });

  const agentId = yield* Option.match(settings.manager, {
    onSome: Effect.succeed,
    onNone: () =>
      Effect.flatMap(workspaceId(hosted, settings.workspace), (workspace) =>
        throwawayManager(client, workspace, start),
      ),
  });

  const run: Check = { client, hosted, userId, agentId };

  const outcomes = yield* Effect.forEach(STEPS, (step) => {
    const choice = picks[step.provider];

    return choice === undefined
      ? Effect.die("a step's model was checked")
      : runStep(run, step, choice);
  });

  yield* Console.log(`\n${outcomeTable(outcomes)}\n`);
  const failed = outcomes.filter((outcome) => outcome.failure !== undefined).length;

  if (failed > 0) {
    return yield* new CheckFailed({ message: `${failed} of ${outcomes.length} steps failed.` });
  }

  yield* Console.log(`All ${outcomes.length} steps passed.`);
});

const main = Effect.gen(function* () {
  const settings = yield* settingsConfig;
  const origin = yield* previewOrigin(settings.url);

  return yield* Effect.scoped(check(settings, origin)).pipe(
    Effect.provide(previewHttp(origin, settings.bypass)),
  );
});

NodeRuntime.runMain(main);
