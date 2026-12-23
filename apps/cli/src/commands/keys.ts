import { CLI_EXIT } from "@repo/features/cli-exit";
import { HARNESS_SPEC, harnessOfProvider } from "@repo/features/harness-spec";
import { MODEL_PROVIDERS, type ModelProvider } from "@repo/features/models-wire";
import {
  PLAN_NAME,
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_REJECTION,
  type ProviderKeyRejection,
  type ProviderKeysAnswer,
  pastedKeyFits,
} from "@repo/features/provider-key-wire";
import { orList } from "@repo/features/words";
import { Effect, Option } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { answer, CommandFailed, columns, confirmOrYes, note, readSecret } from "../output.js";
import { askService, session } from "../session.js";
import { resolveWorkspace } from "../workspace.js";

const planKindOf = (provider: ModelProvider) => HARNESS_SPEC[harnessOfProvider(provider)].plan;

const keyNameOf = (provider: ModelProvider) => HARNESS_SPEC[harnessOfProvider(provider)].keyName;

const credentialNameOf = (provider: ModelProvider, plan: boolean) =>
  plan ? PLAN_NAME[provider] : keyNameOf(provider);

const PLAN_PROVIDERS = MODEL_PROVIDERS.filter((provider) => planKindOf(provider) !== undefined);

const SWITCH = { ON: "on", OFF: "off" } as const;

function rejectionWords(provider: ModelProvider, plan: boolean, why: ProviderKeyRejection) {
  const name = credentialNameOf(provider, plan);

  switch (why) {
    case PROVIDER_KEY_REJECTION.INVALID:
    case PROVIDER_KEY_REJECTION.NEEDS_BILLING:
    case PROVIDER_KEY_REJECTION.OUT_OF_CREDIT:
    case PROVIDER_KEY_REJECTION.UNRESTRICTED_KEY:
    case PROVIDER_KEY_REJECTION.LEAKED_KEY:
    case PROVIDER_KEY_REJECTION.NEEDS_VERIFICATION:
      return plan
        ? "That is not a Claude setup-token. Run claude setup-token and pipe in what it prints."
        : `The provider did not accept this ${name}. Nothing was saved.`;
    case PROVIDER_KEY_REJECTION.WRONG_PROVIDER:
      return `This is no ${name}; it looks like another provider's. Nothing was saved.`;
    case PROVIDER_KEY_REJECTION.UNREACHABLE:
      return `The provider could not be reached to check this ${name}. Try again.`;
    case PROVIDER_KEY_REJECTION.TOO_MANY_TRIES:
      return "Too many keys tried in the last hour. Try again later.";
  }
}

interface Credential {
  readonly kind: string;
  readonly id: string | null;
  readonly status: string;
  readonly label: string | null;
  readonly forAgents: boolean | null;
}

function providersJson(keys: ProviderKeysAnswer) {
  return MODEL_PROVIDERS.map((provider) => {
    const credentials: Credential[] = [
      ...keys.keys
        .filter((key) => key.provider === provider)
        .map((key) => ({
          kind: PROVIDER_KEY_KIND.API_KEY,
          id: key.id ?? null,
          status: key.status,
          label: key.label ?? null,
          forAgents: null,
        })),
      ...(keys.subscriptions ?? [])
        .filter((plan) => plan.provider === provider)
        .map((plan) => ({
          kind: plan.kind,
          id: plan.id,
          status: plan.status,
          label: plan.label ?? null,
          forAgents: plan.forAgents ?? true,
        })),
    ];

    return { provider, set: credentials.length > 0, credentials };
  });
}

function providersLines(providers: ReturnType<typeof providersJson>): string[] {
  return providers.flatMap(({ provider, set, credentials }) => [
    `${provider}  ${set ? "set" : "not set"}`,
    ...columns(
      credentials.map((credential) => [
        " ",
        credential.kind,
        credential.status,
        credential.forAgents === true ? "for agents" : "",
        credential.id ?? "",
        credential.label ?? "",
      ]),
    ),
  ]);
}

function keysAnswer(keys: ProviderKeysAnswer, lines?: readonly string[]) {
  const providers = providersJson(keys);

  return answer({
    json: { providers },
    lines: lines ?? providersLines(providers),
    ids: providers.filter(({ set }) => set).map(({ provider }) => provider),
  });
}

function holds(
  keys: ProviderKeysAnswer,
  provider: ModelProvider,
  plan: boolean,
  id: string | undefined,
) {
  const credentials = providersJson(keys).find((row) => row.provider === provider)?.credentials;
  const kind = plan ? planKindOf(provider) : PROVIDER_KEY_KIND.API_KEY;

  return (credentials ?? []).some(
    (credential) => credential.kind === kind && (id === undefined || credential.id === id),
  );
}

function heldIdOf(keys: ProviderKeysAnswer, provider: ModelProvider, kind: string | undefined) {
  const credentials = providersJson(keys).find((row) => row.provider === provider)?.credentials;

  return credentials?.find((credential) => credential.kind === kind)?.id ?? undefined;
}

function notHeld(provider: ModelProvider, plan: boolean, id: string | undefined) {
  const name = credentialNameOf(provider, plan);

  return new CommandFailed({
    exit: CLI_EXIT.REFUSED,
    message:
      id === undefined
        ? `No ${name} is set. vespin keys list shows what is.`
        : `No ${name} has the id ${id}. vespin keys list shows the ids.`,
  });
}

function noPlan(provider: ModelProvider) {
  return new CommandFailed({
    exit: CLI_EXIT.USAGE,
    message: `${HARNESS_SPEC[harnessOfProvider(provider)].shortName} has no plan to connect, only its API key.`,
  });
}

const providerArgument = Argument.Literals("provider", MODEL_PROVIDERS).pipe(
  Argument.withDescription(orList(MODEL_PROVIDERS)),
);

const planFlag = Flag.Boolean("plan").pipe(
  Flag.withDefault(false),
  Flag.withDescription(
    `The provider's ${orList(PLAN_PROVIDERS.map((provider) => PLAN_NAME[provider]))}, not its API key`,
  ),
);

const setPlanFlag = Flag.Boolean("plan").pipe(
  Flag.withDefault(false),
  Flag.withDescription(
    `With ${PROVIDER_KEY_PROVIDER.ANTHROPIC}, your ${PLAN_NAME[PROVIDER_KEY_PROVIDER.ANTHROPIC]} as a setup-token, not an API key; other plans connect in the app's Settings`,
  ),
);

const idFlag = Flag.String("id").pipe(
  Flag.optional,
  Flag.withDescription(
    "Which one, by the id keys list prints, where several are set (default: the first)",
  ),
);

const listCommand = Command.make("list", {}, () =>
  Effect.gen(function* () {
    const { hosted } = yield* session;
    const { workspace } = yield* resolveWorkspace;
    const keys = yield* askService(hosted.account.providerKeys, { workspaceId: workspace.id });
    yield* keysAnswer(keys);
  }),
).pipe(
  Command.withDescription(
    "List each provider, whether a key or plan of yours is set, and each one's status; never a key",
  ),
  Command.withExamples([
    { command: "vespin keys list", description: "Your keys and plans" },
    { command: "vespin keys list -q", description: "The providers with a key or plan set" },
  ]),
);

const setCommand = Command.make(
  "set",
  { provider: providerArgument, plan: setPlanFlag },
  ({ provider, plan }) =>
    Effect.gen(function* () {
      if (plan && planKindOf(provider) === undefined) return yield* noPlan(provider);

      if (plan && provider !== PROVIDER_KEY_PROVIDER.ANTHROPIC) {
        return yield* new CommandFailed({
          exit: CLI_EXIT.USAGE,
          message: `A ${PLAN_NAME[provider]} connects through its sign-in in the app's Settings, never a pasted key.`,
        });
      }

      const name = credentialNameOf(provider, plan);
      const { hosted } = yield* session;
      const { workspace } = yield* resolveWorkspace;

      const key = yield* readSecret(
        plan ? "Paste what claude setup-token printed:" : `Paste your ${name}:`,
      );

      if (!pastedKeyFits(key)) {
        return yield* new CommandFailed({
          exit: CLI_EXIT.USAGE,
          message: `That is too short or too long to be your ${name}. Nothing was saved.`,
        });
      }

      const saved = yield* askService(hosted.account.saveProviderKey, {
        workspaceId: workspace.id,
        provider,
        key,
        ...(plan ? { kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN } : undefined),
      });

      if (saved.rejected !== undefined) {
        return yield* new CommandFailed({
          exit: CLI_EXIT.REFUSED,
          message: rejectionWords(provider, plan, saved.rejected),
        });
      }

      yield* keysAnswer(saved, [plan ? `Saved your ${name}.` : `Added your ${name}.`]);
    }),
).pipe(
  Command.withDescription(
    "Save a key from stdin, checked with the provider first; --plan saves a Claude setup-token instead",
  ),
  Command.withExamples([
    {
      command: "vespin keys set anthropic",
      description: "Paste an Anthropic API key at the prompt",
    },
    {
      command: "pbpaste | vespin keys set openai",
      description: "An OpenAI API key from the clipboard",
    },
    {
      command: "pbpaste | vespin keys set google",
      description: "A Gemini API key from the clipboard",
    },
    {
      command: "pbpaste | vespin keys set anthropic --plan",
      description:
        "Your Claude plan, as claude setup-token printed it, for coding agents to run on",
    },
  ]),
);

const removeCommand = Command.make(
  "remove",
  {
    provider: providerArgument,
    plan: planFlag,
    id: idFlag,
    yes: Flag.Boolean("yes").pipe(
      Flag.withAlias("y"),
      Flag.withDefault(false),
      Flag.withDescription("Remove without asking; required when stdin is not a terminal"),
    ),
  },
  ({ provider, plan, id, yes }) =>
    Effect.gen(function* () {
      const kind = planKindOf(provider);

      if (plan && kind === undefined) return yield* noPlan(provider);
      const { hosted } = yield* session;
      const { workspace } = yield* resolveWorkspace;
      const named = Option.getOrUndefined(id);

      const before = yield* askService(hosted.account.providerKeys, {
        workspaceId: workspace.id,
      });

      if (!holds(before, provider, plan, named)) return yield* notHeld(provider, plan, named);
      const subscriptionId = plan ? (named ?? heldIdOf(before, provider, kind)) : named;
      const name = credentialNameOf(provider, plan);
      yield* confirmOrYes(`Remove your ${name}? Agents it pays for stop running on it.`, yes);

      const removed = yield* askService(hosted.account.removeProviderKey, {
        query: {
          workspaceId: workspace.id,
          provider,
          ...(plan && kind !== undefined ? { kind } : undefined),
          ...(subscriptionId === undefined ? undefined : { subscriptionId }),
        },
      });

      if (removed.revocationUnconfirmed === true) {
        yield* note(
          "OpenAI did not confirm the sign-in revoked; disconnect the app in ChatGPT's settings to end it there.",
        );
      }

      yield* keysAnswer(removed, [`Removed your ${name}.`]);
    }),
).pipe(
  Command.withDescription("Remove a key or plan of yours; asks first, or takes --yes"),
  Command.withExamples([
    { command: "vespin keys remove openai", description: "Remove your OpenAI API key" },
    {
      command: "vespin keys remove anthropic --plan --yes",
      description: "Disconnect your Claude plan, from a script",
    },
  ]),
);

const forAgentsCommand = Command.make(
  "for-agents",
  {
    provider: providerArgument,
    turned: Argument.Literals("on|off", Object.values(SWITCH)).pipe(
      Argument.withDescription(
        "on to pay for your coding agents with the plan by default, off not to",
      ),
    ),
    id: idFlag,
  },
  ({ provider, turned, id }) =>
    Effect.gen(function* () {
      const kind = planKindOf(provider);

      if (kind === undefined) return yield* noPlan(provider);
      const { hosted } = yield* session;
      const { workspace } = yield* resolveWorkspace;
      const named = Option.getOrUndefined(id);

      const set = yield* askService(hosted.account.setProviderKeyForAgents, {
        workspaceId: workspace.id,
        provider,
        kind,
        forAgents: turned === SWITCH.ON,
        ...(named === undefined ? undefined : { subscriptionId: named }),
      });

      if (!holds(set, provider, true, named)) return yield* notHeld(provider, true, named);
      const name = PLAN_NAME[provider];
      yield* keysAnswer(set, [
        turned === SWITCH.ON
          ? `Your coding agents run on your ${name} unless you pick another when you start one.`
          : `Your coding agents no longer run on your ${name} unless you pick it when you start one.`,
      ]);
    }),
).pipe(
  Command.withDescription(
    "Turn whether your plan pays for your coding agents by default on or off",
  ),
  Command.withExamples([
    {
      command: "vespin keys for-agents anthropic on",
      description: "Run agents on your Claude plan",
    },
    { command: "vespin keys for-agents openai off", description: "Stop defaulting to ChatGPT" },
  ]),
);

export const keysCommand = Command.make("keys").pipe(
  Command.withDescription(
    `Your own ${orList(MODEL_PROVIDERS)} keys and plans in the workspace: list them, set one from stdin, remove one`,
  ),
  Command.withSubcommands([listCommand, setCommand, removeCommand, forAgentsCommand]),
  Command.withExamples([
    { command: "vespin keys list", description: "Which keys and plans are set" },
  ]),
);
