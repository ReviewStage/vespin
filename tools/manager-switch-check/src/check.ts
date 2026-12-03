/**
 * check.ts -- switches a throwaway Manager between harnesses on a Preview, as a client does, and checks each switch answers.
 *
 * Run it against a Vercel Preview, never production (`preview.ts` refuses
 * production's hosts and plain HTTP beyond this machine):
 *
 *   VESPIN_URL=https://<preview>.vercel.app VESPIN_E2E_TOKEN=<cli token> \
 *     pnpm --filter @repo/manager-switch-check check
 *
 * On a Mac from a checkout, with the vespin CLI signed in to the Preview
 * (`vespin login --url <preview>`), leave VESPIN_E2E_TOKEN unset: every call
 * then goes through `vespin api` on the CLI's own sign-in (`cli-transport.ts`),
 * the binary VESPIN_E2E_CLI names, `vespin` by default. VESPIN_E2E_TOKEN, a
 * CLI access token, which lives an hour, is sent directly as the bearer
 * instead, never printed, with VERCEL_AUTOMATION_BYPASS_SECRET, where set,
 * as Vercel's bypass header. E2E_ANTHROPIC_KEY, E2E_OPENAI_KEY, and
 * E2E_GEMINI_KEY are saved as the account's API keys, as
 * Settings › Providers saves one, for a provider it has no model of.
 * VESPIN_E2E_WORKSPACE names the workspace by id or slug where the account
 * has several. VESPIN_E2E_MANAGER names an existing Manager to switch instead
 * of a throwaway one, set back to its model at the end and never archived.
 *
 * It creates a Manager on Claude, then for each step (`plan.ts`) changes its
 * model (`agents.change`), sends a chat message (`messages.chatSend`), polls
 * the chat until the Manager replies with the step's nonce, three minutes at
 * most, and reads the Manager to see it on the step's model. The last step
 * sends while a cross-harness change is still under way, which must be held,
 * never refused. It prints a table and exits non-zero on any failure or a
 * Manager left unarchived, archiving the Manager it made either way.
 */

import { randomUUID } from "node:crypto";
import { NodeRuntime } from "@effect/platform-node";
import { HostedAgentClient } from "@repo/features";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { resolveCliWorkspace } from "@repo/features/cli-workspace";
import { askLiveRead, hostedCall } from "@repo/features/hosted-call";
import { type HostedClient, hostedClient } from "@repo/features/hosted-link";
import { MANAGER_CHAT_AUTHOR, MANAGER_CHAT_READ } from "@repo/features/manager-chat-live";
import { MODEL_PROVIDER, type ModelChoice, type ModelProvider } from "@repo/features/models-wire";
import {
  Clock,
  Config,
  Console,
  Duration,
  Effect,
  Fiber,
  Option,
  Redacted,
  Ref,
  Schema,
} from "effect";
import {
  missingProviders,
  modelPicks,
  OK,
  outcomeTable,
  type PlannedStep,
  providerWords,
  STEP_MODE,
  STEPS,
  type StepOutcome,
} from "./plan.js";
import {
  ACCESS,
  type Access,
  accountId,
  CheckFailed,
  callCredential,
  credentialHeld,
  ENVIRONMENT,
  type Preview,
  previewHttp,
  previewOrigin,
  signInFresh,
} from "./preview.js";

const REPLY_TIMEOUT = Duration.minutes(3);

const CHAT_POLL = Duration.seconds(3);

const CLI_DEADLINE_MS = 30_000;

/** How long the overlapped step waits after starting the change before it sends, so the change is the service's first. */
const OVERLAP_LEAD = Duration.millis(300);

const SEND_WORDS = {
  ACCEPTED: "accepted",
  MID_CHANGE: "accepted mid-change",
  AFTER_CHANGE: "accepted after change",
} as const;

const NO_REPLY = `no reply within ${Duration.format(REPLY_TIMEOUT)}`;

const KEY_VARIABLES: Readonly<Partial<Record<ModelProvider, string>>> = {
  [MODEL_PROVIDER.ANTHROPIC]: ENVIRONMENT.ANTHROPIC_KEY,
  [MODEL_PROVIDER.OPENAI]: ENVIRONMENT.OPENAI_KEY,
  [MODEL_PROVIDER.GOOGLE]: ENVIRONMENT.GEMINI_KEY,
};

const settingsConfig = Config.all({
  url: Config.String(ENVIRONMENT.URL),
  token: Config.option(Config.Redacted(ENVIRONMENT.TOKEN)),
  cli: Config.String(ENVIRONMENT.CLI).pipe(Config.withDefault("vespin")),
  bypass: Config.option(Config.Redacted(ENVIRONMENT.BYPASS)),
  workspace: Config.option(Config.String(ENVIRONMENT.WORKSPACE)),
  manager: Config.option(Config.String(ENVIRONMENT.MANAGER)),
  keys: Config.all({
    [MODEL_PROVIDER.ANTHROPIC]: Config.option(Config.Redacted(ENVIRONMENT.ANTHROPIC_KEY)),
    [MODEL_PROVIDER.OPENAI]: Config.option(Config.Redacted(ENVIRONMENT.OPENAI_KEY)),
    [MODEL_PROVIDER.GOOGLE]: Config.option(Config.Redacted(ENVIRONMENT.GEMINI_KEY)),
  }),
});

type Settings = Config.Success<typeof settingsConfig>;

type Keys = Settings["keys"];

interface Failed {
  readonly failure: string;
  readonly cause?: { readonly refusal?: string; readonly status?: number; readonly code?: string };
}

interface Check {
  readonly preview: Preview;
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

function accessOf(settings: Settings): Effect.Effect<Access, CheckFailed> {
  if (Option.isSome(settings.token)) {
    return Effect.succeed({ kind: ACCESS.TOKEN, secret: settings.token.value });
  }

  // Note that the CLI sends no header of the check's, so a bypass secret would be dropped and its 401 read as signed out.
  if (Option.isSome(settings.bypass)) {
    return Effect.fail(
      new CheckFailed({
        message: `${ENVIRONMENT.BYPASS} reaches the Preview only with ${ENVIRONMENT.TOKEN}; the vespin CLI sends no bypass header.`,
      }),
    );
  }

  return Effect.succeed({ kind: ACCESS.CLI, binary: settings.cli });
}

function keyOf(keys: Keys, provider: ModelProvider): Option.Option<Redacted.Redacted> {
  return provider === MODEL_PROVIDER.CURSOR ? Option.none() : keys[provider];
}

function nonceText(step: PlannedStep, choice: ModelChoice, nonce: string): string {
  return [
    `Manager switch check: "${step.name}" (${choice.model}).`,
    `Reply in this chat with exactly this word and nothing else: ${nonce}`,
  ].join(" ");
}

function sendWords(step: PlannedStep, midChange: boolean): string {
  if (step.mode !== STEP_MODE.OVERLAPPED) return SEND_WORDS.ACCEPTED;

  return midChange ? SEND_WORDS.MID_CHANGE : SEND_WORDS.AFTER_CHANGE;
}

/** Whether the chat holds the Manager's reply naming `nonce`, or why it could not be read. */
const replied = Effect.fnUntraced(function* (check: Check, nonce: string) {
  const answer = yield* askLiveRead(
    check.hosted.live,
    MANAGER_CHAT_READ,
    { id: check.agentId, userId: check.userId },
    {},
  );

  if ("failure" in answer) return { unread: `chat unread: ${failureWords(answer)}` };
  const rows = answer.queries.messages.rows ?? [];
  const page = Schema.decodeUnknownOption(MANAGER_CHAT_READ.rows)({ messages: rows });

  if (Option.isNone(page)) return { unread: "chat unread: a row this build cannot read" };

  const found = page.value.messages.some(
    (message) =>
      message.authorKind === MANAGER_CHAT_AUTHOR.AGENT &&
      message.text.toLowerCase().includes(nonce),
  );

  return { found };
});

/** The milliseconds from `sentAt` until the Manager's reply names `nonce`, or why none came by the timeout. */
const replyAfter = Effect.fnUntraced(function* (check: Check, nonce: string, sentAt: number) {
  const deadline = sentAt + Duration.toMillis(REPLY_TIMEOUT);
  let unread: string | undefined;

  for (;;) {
    const read = yield* replied(check, nonce);
    yield* credentialHeld(check.preview);

    if ("found" in read && read.found) {
      return { replyMs: (yield* Clock.currentTimeMillis) - sentAt };
    }

    unread = "unread" in read ? read.unread : undefined;

    if ((yield* Clock.currentTimeMillis) > deadline) return { failure: unread ?? NO_REPLY };
    yield* Effect.sleep(CHAT_POLL);
  }
});

const timedChange = Effect.fnUntraced(function* (check: Check, choice: ModelChoice) {
  const [took, answer] = yield* Effect.timed(check.client.choose(check.agentId, choice));

  return {
    endedAt: yield* Clock.currentTimeMillis,
    changeMs: Math.round(Duration.toMillis(took)),
    change: "failure" in answer ? failureWords(answer) : OK,
    changed: !("failure" in answer),
  };
});

/** The model and runtime the Manager stands on, as its own page reads. */
const standing = Effect.fnUntraced(function* (check: Check) {
  const answer = yield* hostedCall(check.hosted.agents.read, { id: check.agentId });

  return "failure" in answer
    ? { model: undefined, runtime: undefined }
    : { model: answer.agent.model, runtime: answer.agent.runtime };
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
  const reply = "failure" in sent ? undefined : yield* replyAfter(check, nonce, sentAt);
  const { endedAt, changeMs, change, changed } = yield* Fiber.join(changing);
  const stood = yield* standing(check);
  yield* credentialHeld(check.preview);

  const failure = !changed
    ? `change refused: ${change}`
    : "failure" in sent
      ? "send refused"
      : reply === undefined || "failure" in reply
        ? (reply?.failure ?? NO_REPLY)
        : stood.model !== choice.model
          ? `replied on ${stood.model ?? "an unread model"}`
          : undefined;

  yield* Console.log(`${step.name}: ${failure ?? OK}`);

  return {
    step: step.name,
    model: choice.model,
    runtime: stood.runtime,
    changeMs,
    change,
    send: "failure" in sent ? failureWords(sent) : sendWords(step, endedAt > answeredAt),
    replyMs: reply !== undefined && "replyMs" in reply ? reply.replyMs : undefined,
    failure,
  } satisfies StepOutcome;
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

  const why =
    environment === undefined
      ? `Name the workspace with ${ENVIRONMENT.WORKSPACE}`
      : `${ENVIRONMENT.WORKSPACE} names none of the account's workspaces`;

  return yield* new CheckFailed({
    message: `${why}; the account has ${answer.workspaces.length}.`,
  });
});

/** The catalog's model of each provider, saving the account's API key from the environment for a provider it has none of. */
const usableModels = Effect.fnUntraced(function* (client: HostedAgentClient, keys: Keys) {
  const read = Effect.flatMap(client.models(), (catalog) =>
    "failure" in catalog
      ? Effect.fail(new CheckFailed({ message: `Models unread: ${failureWords(catalog)}` }))
      : Effect.succeed(modelPicks(catalog.models)),
  );

  const first = yield* read;
  const missing = missingProviders(first);

  const keyed = missing.flatMap((provider) =>
    Option.match(keyOf(keys, provider), {
      onNone: () => [],
      onSome: (key) => [{ provider, key }],
    }),
  );

  if (keyed.length === 0 && missing.length === 0) return first;

  yield* Effect.forEach(keyed, ({ provider, key }) =>
    Effect.flatMap(client.saveProviderKey({ provider, key: Redacted.value(key) }), (saved) =>
      "failure" in saved || saved.rejected !== undefined
        ? Effect.fail(
            new CheckFailed({
              message: `The ${providerWords(provider)} key was refused: ${"failure" in saved ? failureWords(saved) : saved.rejected}`,
            }),
          )
        : Console.log(`Saved the account's ${providerWords(provider)} key.`),
    ),
  );

  const picks = keyed.length === 0 ? first : yield* read;
  const still = missingProviders(picks);

  if (still.length === 0) return picks;

  const named = still.map((provider) => {
    const variable = KEY_VARIABLES[provider];

    return variable === undefined
      ? providerWords(provider)
      : `${providerWords(provider)} (or set ${variable})`;
  });

  return yield* new CheckFailed({
    message: `The account has no usable model of ${named.join(", ")}: connect its key or plan.`,
  });
});

/** A Manager made for the check on `choice`, archived as the check ends however it ends; a refused archive is marked in `leftOver`. */
const throwawayManager = Effect.fnUntraced(function* (
  client: HostedAgentClient,
  workspace: string,
  choice: ModelChoice,
  leftOver: Ref.Ref<boolean>,
) {
  const request = {
    idempotencyKey: randomUUID(),
    workspaceId: workspace,
    name: "Manager switch check",
    runsOn: { machine: AGENT_MACHINE.VERCEL },
    model: choice.model,
    effort: choice.effort,
  };

  // Note that a create whose answer was lost is asked once more under the same key, which answers the Manager it made, so none is left behind unarchived.
  const first = yield* client.createManager(request);

  const created =
    "failure" in first && first.failure === AGENT_CALL_FAILURE.UNANSWERED
      ? yield* client.createManager(request)
      : first;

  if ("failure" in created) {
    return yield* new CheckFailed({
      message: `The Manager was not created: ${failureWords(created)}`,
    });
  }

  const { id } = created.agent;
  yield* Console.log(`Created Manager ${id} on ${choice.model}.`);

  yield* Effect.addFinalizer(() =>
    Effect.flatMap(client.archive(id, { archived: true }), (archived) =>
      "failure" in archived
        ? Effect.andThen(
            Ref.set(leftOver, true),
            Console.error(`Manager ${id} was not archived: ${failureWords(archived)}`),
          )
        : Console.log(`Archived Manager ${id}.`),
    ),
  );

  return id;
});

/** The member's own Manager, set back to the model it stood on as the check ends. */
const namedManager = Effect.fnUntraced(function* (
  client: HostedAgentClient,
  hosted: HostedClient,
  id: string,
  leftOver: Ref.Ref<boolean>,
) {
  const answer = yield* hostedCall(hosted.agents.read, { id });

  if ("failure" in answer) {
    return yield* new CheckFailed({ message: `Manager ${id} unread: ${failureWords(answer)}` });
  }

  const { model, effort } = answer.agent;

  yield* Effect.addFinalizer(() =>
    Effect.flatMap(client.choose(id, { model, effort }), (restored) =>
      "failure" in restored
        ? Effect.andThen(
            Ref.set(leftOver, true),
            Console.error(`Manager ${id} was not set back to ${model}: ${failureWords(restored)}`),
          )
        : Console.log(`Set Manager ${id} back to ${model}.`),
    ),
  );

  return id;
});

const check = Effect.fnUntraced(function* (
  settings: Settings,
  preview: Preview,
  leftOver: Ref.Ref<boolean>,
) {
  const credential = callCredential(preview.access);
  // Note that a call through the CLI also pays its start, so it is given longer than the panel's usual deadline.
  const requestTimeoutMs = preview.access.kind === ACCESS.CLI ? CLI_DEADLINE_MS : undefined;

  const client = new HostedAgentClient({
    serviceBaseUrl: preview.origin,
    credential,
    ...(requestTimeoutMs === undefined ? undefined : { requestTimeoutMs }),
  });

  const hosted = hostedClient({ baseUrl: preview.origin, credential, requestTimeoutMs });
  const userId = yield* accountId(preview);
  const picks = yield* usableModels(client, settings.keys);
  const start = STEPS[0] === undefined ? undefined : picks[STEPS[0].provider];

  if (start === undefined) return yield* new CheckFailed({ message: "No first step." });

  const agentId = yield* Option.match(settings.manager, {
    onSome: (id) => namedManager(client, hosted, id, leftOver),
    onNone: () =>
      Effect.flatMap(workspaceId(hosted, settings.workspace), (workspace) =>
        throwawayManager(client, workspace, start, leftOver),
      ),
  });

  const run: Check = { preview, client, hosted, userId, agentId };

  const outcomes = yield* Effect.forEach(STEPS, (step) => {
    const choice = picks[step.provider];

    if (choice === undefined) return Effect.die("a step's model was checked");

    return step.mode === STEP_MODE.OVERLAPPED
      ? Effect.andThen(signInFresh(preview), runStep(run, step, choice))
      : runStep(run, step, choice);
  });

  yield* Console.log(`\n${outcomeTable(outcomes)}\n`);

  if (preview.access.kind === ACCESS.CLI) {
    yield* Console.log("Each change ms includes starting the vespin CLI.\n");
  }

  const failed = outcomes.filter((outcome) => outcome.failure !== undefined).length;

  if (failed > 0) {
    return yield* new CheckFailed({ message: `${failed} of ${outcomes.length} steps failed.` });
  }

  yield* Console.log(`All ${outcomes.length} steps passed.`);
});

const main = Effect.gen(function* () {
  const settings = yield* settingsConfig;
  const origin = yield* previewOrigin(settings.url);
  const access = yield* accessOf(settings);
  const preview: Preview = { origin, access, refused: yield* Ref.make(false) };
  const leftOver = yield* Ref.make(false);

  yield* Effect.scoped(check(settings, preview, leftOver)).pipe(
    Effect.provide(previewHttp(preview, settings.bypass)),
  );

  if (yield* Ref.get(leftOver)) {
    return yield* new CheckFailed({
      message: "The check left a Manager unarchived or off its own model; see above.",
    });
  }
});

NodeRuntime.runMain(main);
