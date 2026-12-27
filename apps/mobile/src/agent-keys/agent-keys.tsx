import { signedInAccountId } from "@repo/credentials/snapshot";
import {
  anyHarnessReady,
  CLAUDE_LOGIN_WORDS,
  CREDENTIAL_WORDS,
  type CredentialProvider,
  GEMINI_PLAN_LOGIN_WORDS,
  HARNESS_INFO,
  HARNESS_PLAN,
  HARNESSES_DRAWN,
  keepsPlan,
  keyLineWords,
  keyRemovalWords,
  keysOf,
  PLAN_DISCONNECT_WORDS,
  planProblemWords,
  plansOf,
  providerSections,
} from "@repo/features/agent-credentials-model";
import { SERVER_SECTION } from "@repo/features/agent-servers-model";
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
  FORM_SPACING,
  GLYPH,
  ListSection,
  LoadingRow,
  NoteRow,
  ROW_GROUND,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
  StackTitleMenu,
  useMinute,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { Redirect, Stack, useLocalSearchParams, useRouter } from "expo-router";
import { type ReactElement, type ReactNode, useMemo, useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollow } from "../host/live-follow.js";
import type { SETTINGS_ROUTE } from "../settings-button.js";
import type { SETUP_PROVIDER_ROUTE } from "../setup/setup-place.js";
import { useTasksWorkspace } from "../tasks/tasks-workspace.js";
import { useWrite } from "../use-write.js";

const WORDS = {
  CONNECTED: INTEGRATION_STATUS_WORDS[INTEGRATION_STATUS.CONNECTED],
  ADD_CLAUDE_PLAN: CLAUDE_LOGIN_WORDS.SIGN_IN,
  ADD_CODEX_PLAN: "Sign in with ChatGPT",
  ADD_GEMINI_PLAN: GEMINI_PLAN_LOGIN_WORDS.SIGN_IN,
  READING: "Loading your keys",
} as const;

const AGENT_KEY_ROUTE = {
  PASTE: "/agent-key",
  CHATGPT: "/chatgpt-sign-in",
  CLAUDE: "/claude-sign-in",
  GEMINI: "/gemini-sign-in",
} as const;

type ProviderRoute = typeof SETTINGS_ROUTE.PROVIDER | typeof SETUP_PROVIDER_ROUTE;

export const PASTE_KIND = {
  TOKEN: "token",
  KEY: "key",
} as const;

export type PasteKind = (typeof PASTE_KIND)[keyof typeof PASTE_KIND];

export function agentKeyPasteRoute(provider: CredentialProvider, kind: PasteKind) {
  return { pathname: AGENT_KEY_ROUTE.PASTE, params: { provider, kind } } as const;
}

interface Removal {
  readonly provider: CredentialProvider;
  readonly kind?:
    | typeof PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN
    | typeof PROVIDER_KEY_KIND.CHATGPT_OAUTH
    | typeof PROVIDER_KEY_KIND.GEMINI_PLAN;
  readonly subscriptionId?: string;
  readonly title: string;
  readonly body: string;
  readonly verb: string;
  readonly failed: string;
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
  return answer === undefined ? undefined : anyHarnessReady(answer);
}

function ProviderSections({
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
        <ListSection key={plan.id}>
          <NoteRow
            ground={ROW_GROUND.SYSTEM}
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
        </ListSection>
      ))
    : [];

  const keyRows = keysOf(answer, provider).map((key) => (
    <ListSection key={key.id}>
      <NoteRow
        ground={ROW_GROUND.SYSTEM}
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
    </ListSection>
  ));

  return (
    <>
      {planRows}
      {keyRows}
      <ListSection>
        {provider === PROVIDER_KEY_PROVIDER.ANTHROPIC ? (
          <ActionRow
            ground={ROW_GROUND.SYSTEM}
            label={WORDS.ADD_CLAUDE_PLAN}
            symbol={GLYPH.ADD}
            onPress={() => router.push(AGENT_KEY_ROUTE.CLAUDE)}
          />
        ) : null}
        {provider === PROVIDER_KEY_PROVIDER.OPENAI ? (
          <ActionRow
            ground={ROW_GROUND.SYSTEM}
            label={WORDS.ADD_CODEX_PLAN}
            symbol={GLYPH.ADD}
            onPress={() => router.push(AGENT_KEY_ROUTE.CHATGPT)}
          />
        ) : null}
        {provider === PROVIDER_KEY_PROVIDER.GOOGLE ? (
          <ActionRow
            ground={ROW_GROUND.SYSTEM}
            label={WORDS.ADD_GEMINI_PLAN}
            symbol={GLYPH.ADD}
            onPress={() => router.push(AGENT_KEY_ROUTE.GEMINI)}
          />
        ) : null}
        <ActionRow
          ground={ROW_GROUND.SYSTEM}
          label={CREDENTIAL_WORDS.ADD_API_KEY}
          symbol={GLYPH.ADD}
          onPress={() => router.push(agentKeyPasteRoute(provider, PASTE_KIND.KEY))}
        />
      </ListSection>
    </>
  );
}

function useAgentKeyRemoval(): AgentKeyRemoval {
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
        const { provider, kind, subscriptionId, failed } = asked;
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
            refused: (removed) => ("failure" in removed ? failed : undefined),
            retry: true,
          },
        );
      }}
    />
  );

  return { ask, remove: setAsked };
}

function KeysRead({ children }: { readonly children: (answer: AppProviderKeyList) => ReactNode }) {
  const { answer, failed, retry } = useAgentKeys();

  if (answer !== undefined) return children(answer);

  return (
    <ListSection>
      {failed ? (
        <EmptyState
          title={CREDENTIAL_WORDS.READ_FAILED}
          symbol={GLYPH.FAILED}
          readFailed
          retry={retry}
        />
      ) : (
        <LoadingRow words={WORDS.READING} />
      )}
    </ListSection>
  );
}

export function ProvidersSection({
  route,
  bareUntilConnected = false,
}: {
  readonly route: ProviderRoute;
  readonly bareUntilConnected?: boolean | undefined;
}) {
  const router = useRouter();
  const now = useMinute();

  return (
    <KeysRead>
      {(answer) => {
        const sections = providerSections(answer, now);

        const bare =
          bareUntilConnected &&
          sections.every((section) => section.heading === SERVER_SECTION.NOT_CONNECTED);

        return sections.map(({ heading, rows }) => (
          <ListSection key={heading} title={bare ? undefined : heading}>
            {rows.map(({ provider, line }) => (
              <NoteRow
                key={provider}
                harness={provider}
                words={HARNESS_INFO[provider].name}
                line={line}
                onPress={() => router.push({ pathname: route, params: { provider } })}
              />
            ))}
          </ListSection>
        ));
      }}
    </KeysRead>
  );
}

export function ProviderScreen() {
  const { provider: asked = "" } = useLocalSearchParams<{ provider: string }>();
  const removal = useAgentKeyRemoval();
  const provider = HARNESSES_DRAWN.find((one) => one === asked);

  if (provider === undefined) return <Redirect href="/" />;
  const title = HARNESS_INFO[provider].name;

  return (
    <>
      <Stack.Screen
        options={{
          title,
          headerTitle: () => (
            <StackTitleMenu
              title={title}
              menu={undefined}
              face={{ face: undefined, harness: provider, working: false }}
            />
          ),
        }}
      />
      <Screen ground={SCREEN_GROUND.GROUPED}>
        <SettingsForm spacing={FORM_SPACING.COMPACT}>
          <KeysRead>
            {(answer) => (
              <ProviderSections provider={provider} answer={answer} onRemove={removal.remove} />
            )}
          </KeysRead>
        </SettingsForm>
      </Screen>
      {removal.ask}
    </>
  );
}
