import { signedInAccountId } from "@repo/credentials/snapshot";
import {
  anyHarnessReady,
  CLAUDE_LOGIN_WORDS,
  CREDENTIAL_WORDS,
  type Credential,
  type CredentialProvider,
  credentialMoved,
  credentialRenamed,
  credentialsOf,
  GEMINI_PLAN_LOGIN_WORDS,
  HARNESS_INFO,
  HARNESS_PLAN,
  HARNESSES_DRAWN,
  keepsPlan,
  keyLineWords,
  keyRemovalWords,
  keyStanding,
  keysOf,
  PLAN_ACTS,
  PLAN_DISCONNECT_WORDS,
  type PlanProvider,
  planFixAddsKey,
  planFixWords,
  planProblemWords,
  planStanding,
  plansOf,
  providerSections,
  providersWithoutKey,
  workspaceKeyName,
  workspaceKeysCaption,
  workspaceKeysShown,
} from "@repo/features/agent-credentials-model";
import { SERVER_SECTION } from "@repo/features/agent-servers-model";
import { INTEGRATION_STATUS_WORDS } from "@repo/features/integration-status-words";
import { INTEGRATION_STATUS } from "@repo/features/integration-wire";
import {
  apiKeyName,
  type PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_SCOPE,
  type ProviderKeySummary,
  type ProviderKeysAnswer,
  planNamesOf,
  SUBSCRIPTION_LABEL_MAX_CHARS,
  type SubscriptionKeySummary,
} from "@repo/features/provider-key-wire";
import { MOVE_WORDS } from "@repo/features/words";
import { managesWorkspace } from "@repo/features/workspace-role";
import { ACT_KIND } from "@repo/host/acts";
import type { AppProviderKeyList, AppSending } from "@repo/host/app-state";
import { selectAccount, selectProviderKeys } from "@repo/host/app-state-reads";
import { SECTION, SETTINGS_SECTIONS } from "@repo/settings/settings-sections";
import {
  ActionRow,
  askForName,
  CHOICE_MARK,
  ConfirmAsk,
  ConnectionRow,
  EmptyState,
  FORM_SPACING,
  GLYPH,
  ListSection,
  LoadingRow,
  MenuRow,
  type MenuRowAct,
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
import { cutLabel } from "../cut-label.js";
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

function planSignInRoute(provider: PlanProvider, subscriptionId: string) {
  switch (provider) {
    case PROVIDER_KEY_PROVIDER.ANTHROPIC:
      return { pathname: AGENT_KEY_ROUTE.CLAUDE, params: { subscriptionId } } as const;
    case PROVIDER_KEY_PROVIDER.OPENAI:
      return { pathname: AGENT_KEY_ROUTE.CHATGPT } as const;
    case PROVIDER_KEY_PROVIDER.GOOGLE:
      return { pathname: AGENT_KEY_ROUTE.GEMINI, params: { subscriptionId } } as const;
  }
}

type ProviderRoute = typeof SETTINGS_ROUTE.PROVIDER | typeof SETUP_PROVIDER_ROUTE;

export const PASTE_KIND = {
  TOKEN: "token",
  KEY: "key",
} as const;

export type PasteKind = (typeof PASTE_KIND)[keyof typeof PASTE_KIND];

export function agentKeyPasteRoute(
  provider: CredentialProvider,
  kind: PasteKind,
  replacing?: string | undefined,
  scope?: typeof PROVIDER_KEY_SCOPE.WORKSPACE,
) {
  return {
    pathname: AGENT_KEY_ROUTE.PASTE,
    params: {
      provider,
      kind,
      ...(replacing === undefined ? undefined : { subscriptionId: replacing }),
      ...(scope === undefined ? undefined : { scope }),
    },
  } as const;
}

interface Removal {
  readonly provider: CredentialProvider;
  readonly kind?:
    | typeof PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN
    | typeof PROVIDER_KEY_KIND.CHATGPT_OAUTH
    | typeof PROVIDER_KEY_KIND.GEMINI_PLAN;
  readonly subscriptionId?: string;
  readonly scope?: typeof PROVIDER_KEY_SCOPE.WORKSPACE;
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

type HeldCredential = Credential<
  AppSending<SubscriptionKeySummary>,
  AppSending<ProviderKeySummary>
>;

interface CredentialWrites {
  readonly rename: (credential: HeldCredential, name: string) => void;
  readonly move: (from: number, to: number) => void;
}

function useCredentialWrites(
  provider: CredentialProvider,
  credentials: readonly HeldCredential[],
): CredentialWrites {
  const acts = useHostActs();
  const write = useWrite();
  const workspaceId = useTasksWorkspace()?.id;

  return {
    rename: (credential, name) =>
      askForName({
        title: "plan" in credential ? CREDENTIAL_WORDS.PLAN_NAME : CREDENTIAL_WORDS.KEY_NAME,
        act: CREDENTIAL_WORDS.RENAME,
        name,
        onName: (typed) => {
          const label = cutLabel(typed, SUBSCRIPTION_LABEL_MAX_CHARS);

          if (workspaceId === undefined || label === name) return;
          const renamed = credentialRenamed(provider, credentials, credential.id, label);
          void write(() => acts[ACT_KIND.SUBSCRIPTION_RENAME]({ ...renamed, workspaceId }), {
            refused: (answer) => ("failure" in answer ? CREDENTIAL_WORDS.RENAME_FAILED : undefined),
            unanswered: CREDENTIAL_WORDS.RENAME_FAILED,
          });
        },
      }),
    move: (from, to) => {
      const moved = credentialMoved(provider, credentials, from, to);

      if (workspaceId === undefined || moved === undefined) return;
      void write(() => acts[ACT_KIND.SUBSCRIPTIONS_REORDER]({ ...moved, workspaceId }), {
        refused: (answer) => ("failure" in answer ? CREDENTIAL_WORDS.REORDER_FAILED : undefined),
        unanswered: CREDENTIAL_WORDS.REORDER_FAILED,
      });
    },
  };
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
  const credentials = credentialsOf(plans, keysOf(answer, provider));
  const writes = useCredentialWrites(provider, credentials);
  const sending = credentials.some((one) => ("plan" in one ? one.plan : one.key).sending === true);

  const addKey = () => router.push(agentKeyPasteRoute(provider, PASTE_KIND.KEY));

  const renameAct = (credential: HeldCredential, name: string): MenuRowAct => ({
    label: CREDENTIAL_WORDS.RENAME,
    symbol: GLYPH.RENAME,
    onPress: () => writes.rename(credential, name),
  });

  const moveActs = (at: number): readonly MenuRowAct[] =>
    sending
      ? []
      : [
          ...(at === 0
            ? []
            : [
                {
                  label: MOVE_WORDS.UP,
                  symbol: GLYPH.MOVE_UP,
                  onPress: () => writes.move(at, at - 1),
                },
              ]),
          ...(at === credentials.length - 1
            ? []
            : [
                {
                  label: MOVE_WORDS.DOWN,
                  symbol: GLYPH.MOVE_DOWN,
                  onPress: () => writes.move(at, at + 1),
                },
              ]),
        ];

  const planRow = (
    planProvider: PlanProvider,
    credential: HeldCredential & { readonly plan: AppSending<SubscriptionKeySummary> },
    at: number,
  ) => {
    const { plan } = credential;
    const name = names.get(plan.id) ?? HARNESS_PLAN[planProvider].planName;
    const { renamed, replace } = PLAN_ACTS[planProvider];
    const signIn = planSignInRoute(planProvider, plan.id);
    const stands = planStanding(plan);

    const reconnect = () => router.push(signIn);

    const fix = stands
      ? undefined
      : planFixAddsKey(planProvider, plan)
        ? { label: CREDENTIAL_WORDS.ADD_API_KEY, onPress: addKey }
        : { label: planFixWords(planProvider, plan), onPress: reconnect };

    return (
      <ConnectionRow
        ground={ROW_GROUND.SYSTEM}
        swipeSymbols
        harness={provider}
        name={name}
        lines={[
          { text: planProblemWords(planProvider, plan, now) ?? WORDS.CONNECTED, problem: !stands },
        ]}
        act={plan.sending === true ? undefined : fix}
        menu={
          plan.sending === true
            ? []
            : [
                ...(renamed ? [renameAct(credential, name)] : []),
                ...(replace === undefined
                  ? []
                  : [{ label: replace, symbol: GLYPH.RETRY, onPress: reconnect }]),
                ...moveActs(at),
                {
                  label: CREDENTIAL_WORDS.DISCONNECT,
                  symbol: GLYPH.DELETE,
                  destructive: true,
                  onPress: () =>
                    onRemove({
                      provider,
                      kind: HARNESS_PLAN[planProvider].plan,
                      subscriptionId: plan.id,
                      ...PLAN_DISCONNECT_WORDS[planProvider],
                    }),
                },
              ]
        }
      />
    );
  };

  const keyRow = (
    credential: HeldCredential & { readonly key: AppSending<ProviderKeySummary> },
    at: number,
  ) => {
    const { key } = credential;
    const name = apiKeyName(key);
    const stands = keyStanding(key.status);
    const replace = () => router.push(agentKeyPasteRoute(provider, PASTE_KIND.KEY, key.id));

    return (
      <ConnectionRow
        ground={ROW_GROUND.SYSTEM}
        swipeSymbols
        harness={provider}
        name={name}
        lines={[{ text: keyLineWords(provider, key, now) ?? WORDS.CONNECTED, problem: !stands }]}
        act={
          stands || key.sending === true
            ? undefined
            : { label: CREDENTIAL_WORDS.REPLACE_KEY, onPress: replace }
        }
        menu={
          key.sending === true
            ? []
            : [
                ...(key.id === undefined ? [] : [renameAct(credential, name)]),
                { label: CREDENTIAL_WORDS.REPLACE_KEY, symbol: GLYPH.KEY, onPress: replace },
                ...moveActs(at),
                {
                  label: CREDENTIAL_WORDS.DELETE_KEY,
                  symbol: GLYPH.DELETE,
                  destructive: true,
                  onPress: () =>
                    onRemove({
                      provider,
                      ...(key.id === undefined ? undefined : { subscriptionId: key.id }),
                      ...keyRemovalWords(provider),
                    }),
                },
              ]
        }
      />
    );
  };

  return (
    <>
      {credentials.map((credential, at) => (
        <ListSection key={credential.id}>
          {"key" in credential
            ? keyRow(credential, at)
            : keepsPlan(provider)
              ? planRow(provider, credential, at)
              : null}
        </ListSection>
      ))}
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
          onPress={addKey}
        />
      </ListSection>
    </>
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
        const { provider, kind, subscriptionId, scope, failed } = asked;
        setAsked(undefined);
        void write(
          () =>
            acts[ACT_KIND.PROVIDER_KEYS_REMOVE]({
              provider,
              workspaceId,
              ...(kind === undefined ? undefined : { kind }),
              ...(subscriptionId === undefined ? undefined : { subscriptionId }),
              ...(scope === undefined ? undefined : { scope }),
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

export function WorkspaceKeysSection({
  onRemove,
}: {
  readonly onRemove: (removal: Removal) => void;
}) {
  const router = useRouter();
  const now = useMinute();
  const workspace = useTasksWorkspace();
  const { answer } = useAgentKeys();

  if (answer === undefined || workspace === undefined) return null;
  const keys = answer.workspaceKeys ?? [];

  if (!workspaceKeysShown(workspace, keys)) return null;
  const manages = managesWorkspace(workspace);
  const unkeyed = providersWithoutKey(keys);

  const paste = (provider: CredentialProvider, replacing?: string) =>
    router.push(
      agentKeyPasteRoute(provider, PASTE_KIND.KEY, replacing, PROVIDER_KEY_SCOPE.WORKSPACE),
    );

  const keyRow = (provider: CredentialProvider, key: AppSending<ProviderKeySummary>) => {
    const line = keyLineWords(provider, key, now);
    const stands = keyStanding(key.status);
    const changes = manages && key.sending !== true;
    const replace = () => paste(provider, key.id);

    return (
      <ConnectionRow
        key={key.id ?? provider}
        swipeSymbols
        harness={provider}
        name={workspaceKeyName(provider, key)}
        lines={line === undefined ? [] : [{ text: line, problem: !stands }]}
        act={
          stands || !changes ? undefined : { label: CREDENTIAL_WORDS.REPLACE_KEY, onPress: replace }
        }
        menu={
          changes
            ? [
                { label: CREDENTIAL_WORDS.REPLACE_KEY, symbol: GLYPH.KEY, onPress: replace },
                {
                  label: CREDENTIAL_WORDS.DELETE_KEY,
                  symbol: GLYPH.DELETE,
                  destructive: true,
                  onPress: () =>
                    onRemove({
                      provider,
                      scope: PROVIDER_KEY_SCOPE.WORKSPACE,
                      ...(key.id === undefined ? undefined : { subscriptionId: key.id }),
                      ...keyRemovalWords(provider),
                    }),
                },
              ]
            : []
        }
      />
    );
  };

  return (
    <ListSection
      title={SETTINGS_SECTIONS[SECTION.WORKSPACE_API_KEYS].head}
      footer={workspaceKeysCaption(workspace)}
    >
      {HARNESSES_DRAWN.flatMap((provider) =>
        keys.filter((key) => key.provider === provider).map((key) => keyRow(provider, key)),
      )}
      {keys.length === 0 && !manages ? (
        <NoteRow words={CREDENTIAL_WORDS.NO_WORKSPACE_KEYS} />
      ) : null}
      {manages && unkeyed.length > 0 ? (
        <MenuRow
          label={CREDENTIAL_WORDS.ADD_API_KEY}
          symbol={GLYPH.ADD}
          acts={unkeyed.map((provider) => ({
            label: HARNESS_INFO[provider].name,
            mark: { kind: CHOICE_MARK.HARNESS, provider },
            onPress: () => paste(provider),
          }))}
        />
      ) : null}
    </ListSection>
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
