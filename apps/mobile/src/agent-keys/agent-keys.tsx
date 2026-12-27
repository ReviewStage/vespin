import { signedInAccountId } from "@repo/credentials/snapshot";
import {
  CLAUDE_LOGIN_WORDS,
  CREDENTIAL_WORDS,
  type CredentialProvider,
  HARNESS_INFO,
  HARNESS_PLAN,
  HARNESSES,
  harnessReady,
  keepsPlan,
  keyLineWords,
  keyRemovalWords,
  keysOf,
  PLAN_DISCONNECT_WORDS,
  planProblemWords,
  plansOf,
} from "@repo/features/agent-credentials-model";
import { INTEGRATION_STATUS_WORDS } from "@repo/features/integration-status-words";
import { INTEGRATION_STATUS } from "@repo/features/integration-wire";
import {
  apiKeyName,
  type PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  type ProviderKeysAnswer,
  planNamesOf,
} from "@repo/features/provider-key-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppProviderKeyList } from "@repo/host/app-state";
import { selectAccount, selectProviderKeys } from "@repo/host/app-state-reads";
import {
  ActionRow,
  ConfirmAsk,
  EmptyState,
  GLYPH,
  ListSection,
  LoadingRow,
  NoteRow,
  useMinute,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { type ReactElement, useMemo, useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollow } from "../host/live-follow.js";
import { useTasksWorkspace } from "../tasks/tasks-workspace.js";
import { useWrite } from "../use-write.js";

const WORDS = {
  CONNECTED: INTEGRATION_STATUS_WORDS[INTEGRATION_STATUS.CONNECTED],
  ADD_CLAUDE_PLAN: CLAUDE_LOGIN_WORDS.SIGN_IN,
  ADD_CODEX_PLAN: "Sign in with ChatGPT",
  ADD_KEY: (provider: CredentialProvider) => `Add an ${HARNESS_INFO[provider].keyName} API key`,
  READING: "Loading your keys",
} as const;

const AGENT_KEY_ROUTE = {
  PASTE: "/agent-key",
  CHATGPT: "/chatgpt-sign-in",
  CLAUDE: "/claude-sign-in",
} as const;

export const PASTE_KIND = {
  TOKEN: "token",
  KEY: "key",
} as const;

export type PasteKind = (typeof PASTE_KIND)[keyof typeof PASTE_KIND];

export function agentKeyPasteRoute(provider: CredentialProvider, kind: PasteKind) {
  return { pathname: AGENT_KEY_ROUTE.PASTE, params: { provider, kind } } as const;
}

export interface Removal {
  readonly provider: CredentialProvider;
  readonly kind?:
    | typeof PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN
    | typeof PROVIDER_KEY_KIND.CHATGPT_OAUTH
    | typeof PROVIDER_KEY_KIND.GEMINI_PLAN;
  readonly subscriptionId?: string;
  readonly title: string;
  readonly body: string;
  readonly verb: string;
}

interface AgentKeysRead {
  readonly answer: AppProviderKeyList | undefined;
  readonly failed: boolean;
  readonly retry: () => void;
}

interface AgentKeyRemoval {
  readonly ask: ReactElement;
  readonly remove: (removal: Removal) => void;
}

export function useAgentKeys(followed = true, workspace?: string | undefined): AgentKeysRead {
  const acts = useHostActs();
  const accountId = signedInAccountId(useQuery({ ...appStateQuery, select: selectAccount }).data);
  const chosen = useTasksWorkspace()?.id;
  const workspaceId = workspace ?? chosen;
  useLiveFollow(followed ? accountId : undefined, () => acts[ACT_KIND.PROVIDER_KEYS_FOLLOW]());

  const held = useQuery({
    ...appStateQuery,
    select: useMemo(() => selectProviderKeys(workspaceId), [workspaceId]),
  }).data;

  return {
    answer: held?.rows,
    failed: held?.failed === true,
    retry: () =>
      void acts[ACT_KIND.PROVIDER_KEYS_RETRY]().catch((cause: unknown) =>
        console.error("Failed to refetch agent keys.", cause),
      ),
  };
}

export function agentConnected(answer: ProviderKeysAnswer | undefined): boolean | undefined {
  return answer === undefined
    ? undefined
    : HARNESSES.some((provider) => harnessReady(answer, provider));
}

function HarnessSection({
  provider,
  answer,
  onRemove,
}: {
  readonly provider: CredentialProvider;
  readonly answer: AppProviderKeyList;
  readonly onRemove: (removal: Removal) => void;
}) {
  const router = useRouter();
  const now = useMinute();
  const plans = plansOf(answer, provider);
  const names = planNamesOf(provider, plans);

  const planRows = keepsPlan(provider)
    ? plans.map((plan) => (
        <NoteRow
          key={plan.id}
          harness={provider}
          words={names.get(plan.id) ?? HARNESS_PLAN[provider].planName}
          line={planProblemWords(provider, plan, now) ?? WORDS.CONNECTED}
          remove={
            plan.sending === true
              ? undefined
              : {
                  label: CREDENTIAL_WORDS.DISCONNECT,
                  onPress: () =>
                    onRemove({
                      provider,
                      kind: HARNESS_PLAN[provider].plan,
                      subscriptionId: plan.id,
                      ...PLAN_DISCONNECT_WORDS[provider],
                    }),
                }
          }
        />
      ))
    : [];

  const keyRows = keysOf(answer, provider).map((key) => (
    <NoteRow
      key={key.id}
      harness={provider}
      words={key.label ?? apiKeyName(key)}
      line={keyLineWords(provider, key, now) ?? WORDS.CONNECTED}
      remove={
        key.sending === true
          ? undefined
          : {
              label: CREDENTIAL_WORDS.DELETE_KEY,
              onPress: () =>
                onRemove({
                  provider,
                  ...(key.id === undefined ? undefined : { subscriptionId: key.id }),
                  ...keyRemovalWords(provider),
                }),
            }
      }
    />
  ));

  return (
    <ListSection title={HARNESS_INFO[provider].name}>
      {planRows}
      {keyRows}
      {provider === PROVIDER_KEY_PROVIDER.ANTHROPIC ? (
        <ActionRow
          label={WORDS.ADD_CLAUDE_PLAN}
          symbol={GLYPH.ADD}
          onPress={() => router.push(AGENT_KEY_ROUTE.CLAUDE)}
        />
      ) : null}
      {provider === PROVIDER_KEY_PROVIDER.OPENAI ? (
        <ActionRow
          label={WORDS.ADD_CODEX_PLAN}
          symbol={GLYPH.ADD}
          onPress={() => router.push(AGENT_KEY_ROUTE.CHATGPT)}
        />
      ) : null}
      <ActionRow
        label={WORDS.ADD_KEY(provider)}
        symbol={GLYPH.ADD}
        onPress={() => router.push(agentKeyPasteRoute(provider, PASTE_KIND.KEY))}
      />
    </ListSection>
  );
}

export function useAgentKeyRemoval(): AgentKeyRemoval {
  const acts = useHostActs();
  const write = useWrite();
  const workspaceId = useTasksWorkspace()?.id;
  const [asked, setAsked] = useState<Removal | undefined>(undefined);

  const ask = (
    <ConfirmAsk
      title={asked?.title ?? ""}
      message={asked?.body}
      act={asked?.verb ?? ""}
      destructive
      presented={asked !== undefined}
      onDismiss={() => setAsked(undefined)}
      onAct={() => {
        if (asked === undefined || workspaceId === undefined) return;
        const { provider, kind, subscriptionId } = asked;
        setAsked(undefined);
        void write(
          () =>
            acts[ACT_KIND.PROVIDER_KEYS_REMOVE]({
              provider,
              workspaceId,
              ...(kind === undefined ? undefined : { kind }),
              ...(subscriptionId === undefined ? undefined : { subscriptionId }),
            }),
          {
            refused: (removed) =>
              "failure" in removed
                ? kind === undefined
                  ? CREDENTIAL_WORDS.DELETE_KEY_FAILED
                  : provider === PROVIDER_KEY_PROVIDER.ANTHROPIC
                    ? CREDENTIAL_WORDS.CLAUDE_DISCONNECT_FAILED
                    : CREDENTIAL_WORDS.CHATGPT_DISCONNECT_FAILED
                : undefined,
            retry: true,
          },
        );
      }}
    />
  );

  return { ask, remove: setAsked };
}

export function AgentKeySections({ onRemove }: { readonly onRemove: (removal: Removal) => void }) {
  const { answer, failed, retry } = useAgentKeys();

  if (answer === undefined) {
    return failed ? (
      <ListSection>
        <EmptyState
          title={CREDENTIAL_WORDS.READ_FAILED}
          symbol={GLYPH.FAILED}
          readFailed
          retry={retry}
        />
      </ListSection>
    ) : (
      <ListSection>
        <LoadingRow words={WORDS.READING} />
      </ListSection>
    );
  }

  return HARNESSES.map((provider) => (
    <HarnessSection key={provider} provider={provider} answer={answer} onRemove={onRemove} />
  ));
}
