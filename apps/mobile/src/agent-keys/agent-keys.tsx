import { signedInAccountId } from "@repo/credentials/snapshot";
import {
  anyHarnessReady,
  CHATGPT_USAGE_URL,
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
  type ProviderRow,
  planFixAddsKey,
  planFixWords,
  planLineWords,
  planProblemWords,
  planStanding,
  plansOf,
  providerRows,
  providerSections,
  providersWithoutKey,
  usageNeverRead,
  workspaceKeyRows,
  workspaceKeysCaption,
  workspaceKeysShown,
} from "@repo/features/agent-credentials-model";
import { SERVER_SECTION } from "@repo/features/agent-servers-model";
import type { ProviderKeysAnswerView } from "@repo/features/agent-view";
import { INTEGRATION_STATUS_WORDS } from "@repo/features/integration-status-words";
import { INTEGRATION_STATUS } from "@repo/features/integration-wire";
import { percentWords, planUsageMeters, usageHeardSince } from "@repo/features/plan-usage-model";
import {
  apiKeyName,
  type PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_SCOPE,
  type ProviderKeySummary,
  type ProviderKeysAnswer,
  planNamesOf,
  planStopped,
  readsPlanUsage,
  SUBSCRIPTION_LABEL_MAX_CHARS,
  type SubscriptionKeySummary,
  stopsAtUsage,
} from "@repo/features/provider-key-wire";
import { resetCreditExpiryWords, resetCreditPressWords } from "@repo/features/usage-limit-words";
import { loadingWords, MOVE_WORDS } from "@repo/features/words";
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
  footerToneOf,
  GLYPH,
  ListSection,
  LoadingRow,
  MenuRow,
  type MenuRowAct,
  NoteRow,
  PUSH_ROW_GOES,
  PushRow,
  ROW_GROUND,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
  StackTitleMenu,
  type UsageLimitReset,
  useAsyncAction,
  useColors,
  useMinute,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { Redirect, Stack, useLocalSearchParams, useRouter } from "expo-router";
import { openBrowserAsync } from "expo-web-browser";
import { type ReactElement, type ReactNode, useEffect, useMemo, useState } from "react";
import { useResetCreditSpend } from "../agents/use-reset-credit-spend.js";
import { cutLabel } from "../cut-label.js";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollow } from "../host/live-follow.js";
import { PlanMeterRows } from "../plan-meter-rows.js";
import { SETTINGS_ROUTE } from "../settings-button.js";
import { SETUP_PROVIDER_ROUTE } from "../setup/setup-place.js";
import { useTasksWorkspace } from "../tasks/tasks-workspace.js";
import { refusalOf, useWrite } from "../use-write.js";

const WORDS = {
  CONNECTED: INTEGRATION_STATUS_WORDS[INTEGRATION_STATUS.CONNECTED],
  ADD_CLAUDE_PLAN: CLAUDE_LOGIN_WORDS.SIGN_IN,
  ADD_CODEX_PLAN: "Sign in with ChatGPT",
  ADD_GEMINI_PLAN: GEMINI_PLAN_LOGIN_WORDS.SIGN_IN,
  READING: "Loading your keys",
  NO_CAP: "None",
} as const;

const AGENT_KEY_ROUTE = {
  PASTE: "/agent-key",
  CHATGPT: "/chatgpt-sign-in",
  CLAUDE: "/claude-sign-in",
  GEMINI: "/gemini-sign-in",
  USAGE_CAP: "/usage-cap",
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

function usePlanUsageRead(plan: AppSending<SubscriptionKeySummary>) {
  const acts = useHostActs();
  const write = useWrite();
  const workspaceId = useTasksWorkspace()?.id;
  const read = useAsyncAction<string>(() => CREDENTIAL_WORDS.REFRESH_USAGE_FAILED);
  const { run } = read;
  const { id, addedAt } = plan;
  const unread = readsPlanUsage(plan.kind) && usageNeverRead(plan);
  const readsFirst = unread && plan.sending !== true;

  useEffect(() => {
    if (!readsFirst || workspaceId === undefined) return;

    void run(() =>
      acts[ACT_KIND.PROVIDER_KEYS_REFRESH_USAGE]({ subscriptionId: id, workspaceId }).then(
        (answer) => usageRefusal(answer, { id }),
      ),
    );
  }, [readsFirst, run, acts, id, addedAt, workspaceId]);

  const refresh = () => {
    if (workspaceId === undefined) return;

    void run(() =>
      refusalOf(
        write,
        () => acts[ACT_KIND.PROVIDER_KEYS_REFRESH_USAGE]({ subscriptionId: id, workspaceId }),
        (answer) => usageRefusal(answer, plan),
      ),
    );
  };

  return {
    refresh,
    busy: read.running,
    refusal: read.refusal,
    pending: unread && read.refusal === undefined,
  };
}

function PlanSection({
  provider,
  plan,
  name,
  moves,
  reset,
  onRename,
  onAddKey,
  onRemove,
}: {
  readonly provider: PlanProvider;
  readonly plan: AppSending<SubscriptionKeySummary>;
  readonly name: string;
  readonly moves: readonly MenuRowAct[];
  readonly reset: UsageLimitReset | undefined;
  readonly onRename: (name: string) => void;
  readonly onAddKey: () => void;
  readonly onRemove: (removal: Removal) => void;
}) {
  const router = useRouter();
  const colors = useColors();
  const now = useMinute();
  const usage = usePlanUsageRead(plan);
  const { renamed, replace, chatGpt } = PLAN_ACTS[provider];
  const stands = planStanding(plan);
  const settled = plan.sending !== true;
  const meters = stands ? planUsageMeters(plan, now) : undefined;
  const [expiresAt] = plan.resetCreditExpiries ?? [];

  const reconnect = () => router.push(planSignInRoute(provider, plan.id));

  const fix = stands
    ? undefined
    : planFixAddsKey(provider, plan)
      ? { label: CREDENTIAL_WORDS.ADD_API_KEY, onPress: onAddKey }
      : { label: planFixWords(provider, plan), onPress: reconnect };

  const manageUsage = () =>
    void openBrowserAsync(CHATGPT_USAGE_URL, { controlsColor: colors.ACCENT }).catch(
      (cause: unknown) => console.error("ChatGPT's usage page did not open.", cause),
    );

  const menu: readonly MenuRowAct[] = [
    ...(readsPlanUsage(plan.kind) && !usage.busy
      ? [{ label: CREDENTIAL_WORDS.REFRESH_USAGE, symbol: GLYPH.USAGE, onPress: usage.refresh }]
      : []),
    ...(renamed
      ? [{ label: CREDENTIAL_WORDS.RENAME, symbol: GLYPH.RENAME, onPress: () => onRename(name) }]
      : []),
    ...(replace === undefined ? [] : [{ label: replace, symbol: GLYPH.RETRY, onPress: reconnect }]),
    ...(chatGpt
      ? [{ label: CREDENTIAL_WORDS.MANAGE_USAGE, symbol: GLYPH.GOES_OUT, onPress: manageUsage }]
      : []),
    ...moves,
    {
      label: CREDENTIAL_WORDS.DISCONNECT,
      symbol: GLYPH.DELETE,
      destructive: true,
      onPress: () =>
        onRemove({
          provider,
          kind: HARNESS_PLAN[provider].plan,
          subscriptionId: plan.id,
          ...PLAN_DISCONNECT_WORDS[provider],
        }),
    },
  ];

  return (
    <ListSection
      footer={
        usage.busy && meters !== undefined
          ? CREDENTIAL_WORDS.REFRESHING_USAGE
          : (usage.refusal ?? meters?.updated)
      }
      footerTone={footerToneOf(usage.busy ? undefined : usage.refusal)}
      footerComesAndGoes
    >
      <ConnectionRow
        ground={ROW_GROUND.SYSTEM}
        swipeSymbols
        harness={provider}
        name={name}
        lines={[
          {
            text:
              (planStopped(plan, now)
                ? planLineWords(provider, plan, now)
                : planProblemWords(provider, plan, now)) ?? WORDS.CONNECTED,
            problem: !stands,
          },
        ]}
        act={settled ? fix : undefined}
        menu={settled ? menu : []}
      />
      {meters !== undefined ? (
        <PlanMeterRows rows={meters.rows} now={now} ground={ROW_GROUND.SYSTEM} />
      ) : usage.pending ? (
        <LoadingRow words={loadingWords("plan usage")} ground={ROW_GROUND.SYSTEM} />
      ) : null}
      {settled && stopsAtUsage(plan.kind) ? (
        <PushRow
          ground={ROW_GROUND.SYSTEM}
          label={CREDENTIAL_WORDS.USAGE_CAP_TITLE}
          detail={
            plan.stopAtPercent === undefined ? WORDS.NO_CAP : percentWords(plan.stopAtPercent)
          }
          goes={PUSH_ROW_GOES.PAGE}
          onPress={() =>
            router.push({
              pathname: AGENT_KEY_ROUTE.USAGE_CAP,
              params: { subscriptionId: plan.id },
            })
          }
        />
      ) : null}
      {reset === undefined ? null : (
        <ActionRow
          ground={ROW_GROUND.SYSTEM}
          label={resetCreditPressWords(plan.resetCredits ?? 0)}
          detail={expiresAt === undefined ? undefined : resetCreditExpiryWords(expiresAt, now)}
          disabled={reset.busy}
          onPress={reset.use}
        />
      )}
    </ListSection>
  );
}

function usageRefusal(
  answer: ProviderKeysAnswerView,
  plan: Pick<SubscriptionKeySummary, "id" | "usageHeardAt">,
): string | undefined {
  return "failure" in answer || !usageHeardSince(answer, plan)
    ? CREDENTIAL_WORDS.REFRESH_USAGE_FAILED
    : undefined;
}

function KeyRow({
  provider,
  held,
  scope,
  manages = true,
  rename,
  moves = [],
  onRemove,
}: {
  readonly provider: CredentialProvider;
  readonly held: AppSending<ProviderKeySummary>;
  readonly scope?: typeof PROVIDER_KEY_SCOPE.WORKSPACE;
  readonly manages?: boolean;
  readonly rename?: MenuRowAct | undefined;
  readonly moves?: readonly MenuRowAct[];
  readonly onRemove: (removal: Removal) => void;
}) {
  const router = useRouter();
  const now = useMinute();
  const stands = keyStanding(held.status);
  const changes = manages && held.sending !== true;
  const replace = () => router.push(agentKeyPasteRoute(provider, PASTE_KIND.KEY, held.id, scope));

  return (
    <ConnectionRow
      ground={ROW_GROUND.SYSTEM}
      swipeSymbols
      harness={provider}
      name={apiKeyName(held)}
      lines={[{ text: keyLineWords(provider, held, now) ?? WORDS.CONNECTED, problem: !stands }]}
      act={
        stands || !changes ? undefined : { label: CREDENTIAL_WORDS.REPLACE_KEY, onPress: replace }
      }
      menu={
        changes
          ? [
              ...(rename === undefined ? [] : [rename]),
              { label: CREDENTIAL_WORDS.REPLACE_KEY, symbol: GLYPH.KEY, onPress: replace },
              ...moves,
              {
                label: CREDENTIAL_WORDS.DELETE_KEY,
                symbol: GLYPH.DELETE,
                destructive: true,
                onPress: () =>
                  onRemove({
                    provider,
                    ...(scope === undefined ? undefined : { scope }),
                    ...(held.id === undefined ? undefined : { subscriptionId: held.id }),
                    ...keyRemovalWords(provider),
                  }),
              },
            ]
          : []
      }
    />
  );
}

function ProviderSections({
  provider,
  answer,
  offerReset,
  onRemove,
}: {
  readonly provider: CredentialProvider;
  readonly answer: AppProviderKeyList;
  readonly offerReset: (plan: SubscriptionKeySummary) => UsageLimitReset | undefined;
  readonly onRemove: (removal: Removal) => void;
}) {
  const router = useRouter();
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

  return (
    <>
      {credentials.map((credential, at) =>
        "key" in credential ? (
          <ListSection key={credential.id}>
            <KeyRow
              provider={provider}
              held={credential.key}
              rename={
                credential.key.id === undefined
                  ? undefined
                  : renameAct(credential, apiKeyName(credential.key))
              }
              moves={moveActs(at)}
              onRemove={onRemove}
            />
          </ListSection>
        ) : keepsPlan(provider) ? (
          <PlanSection
            key={credential.id}
            provider={provider}
            plan={credential.plan}
            name={names.get(credential.plan.id) ?? HARNESS_PLAN[provider].planName}
            moves={moveActs(at)}
            reset={offerReset(credential.plan)}
            onRename={(name) => writes.rename(credential, name)}
            onAddKey={addKey}
            onRemove={onRemove}
          />
        ) : null,
      )}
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

function KeysRead({
  title,
  children,
}: {
  readonly title?: string;
  readonly children: (answer: AppProviderKeyList) => ReactNode;
}) {
  const { answer, failed, retry } = useAgentKeys();

  if (answer !== undefined) return children(answer);

  return (
    <ListSection title={title}>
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

function ProviderRows({
  rows,
  onOpen,
}: {
  readonly rows: readonly ProviderRow[];
  readonly onOpen?: ((provider: CredentialProvider) => void) | undefined;
}) {
  return rows.map(({ provider, line }) => (
    <NoteRow
      key={provider}
      harness={provider}
      words={HARNESS_INFO[provider].name}
      line={line}
      onPress={onOpen === undefined ? undefined : () => onOpen(provider)}
    />
  ));
}

export function SetupProvidersSection() {
  const router = useRouter();
  const now = useMinute();

  return (
    <KeysRead>
      {(answer) => {
        const sections = providerSections(answer, now);
        const bare = sections.every(({ heading }) => heading === SERVER_SECTION.NOT_CONNECTED);

        return sections.map(({ heading, rows }) => (
          <ListSection key={heading} title={bare ? undefined : heading}>
            <ProviderRows
              rows={rows}
              onOpen={(provider) =>
                router.push({ pathname: SETUP_PROVIDER_ROUTE, params: { provider } })
              }
            />
          </ListSection>
        ));
      }}
    </KeysRead>
  );
}

export function ProvidersSection() {
  const router = useRouter();
  const now = useMinute();
  const title = SETTINGS_SECTIONS[SECTION.PROVIDERS].head;

  return (
    <KeysRead title={title}>
      {(answer) => (
        <ListSection title={title} footer={`${CREDENTIAL_WORDS.YOURS_USED_BY}.`}>
          <ProviderRows
            rows={providerRows(answer, now).map(({ provider, line }) => ({
              provider,
              line: line ?? SERVER_SECTION.NOT_CONNECTED,
            }))}
            onOpen={(provider) =>
              router.push({ pathname: SETTINGS_ROUTE.PROVIDER, params: { provider } })
            }
          />
        </ListSection>
      )}
    </KeysRead>
  );
}

export function WorkspaceKeysSection() {
  const router = useRouter();
  const now = useMinute();
  const workspace = useTasksWorkspace();
  const { answer } = useAgentKeys();

  if (answer === undefined || workspace === undefined) return null;
  const keys = answer.workspaceKeys ?? [];

  if (!workspaceKeysShown(workspace, keys)) return null;
  const manages = managesWorkspace(workspace);
  const unkeyed = providersWithoutKey(keys);

  const open = (provider: CredentialProvider) =>
    router.push({
      pathname: SETTINGS_ROUTE.PROVIDER,
      params: { provider, scope: PROVIDER_KEY_SCOPE.WORKSPACE },
    });

  return (
    <ListSection
      title={SETTINGS_SECTIONS[SECTION.WORKSPACE_API_KEYS].head}
      footer={workspaceKeysCaption(workspace)}
    >
      <ProviderRows rows={workspaceKeyRows(keys, now)} onOpen={manages ? open : undefined} />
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
            onPress: () => router.push(workspaceKeyPasteRoute(provider)),
          }))}
        />
      ) : null}
    </ListSection>
  );
}

function workspaceKeyPasteRoute(provider: CredentialProvider) {
  return agentKeyPasteRoute(provider, PASTE_KIND.KEY, undefined, PROVIDER_KEY_SCOPE.WORKSPACE);
}

function WorkspaceProviderSection({
  provider,
  answer,
  onRemove,
}: {
  readonly provider: CredentialProvider;
  readonly answer: AppProviderKeyList;
  readonly onRemove: (removal: Removal) => void;
}) {
  const router = useRouter();
  const workspace = useTasksWorkspace();

  if (workspace === undefined) return null;
  const keys = (answer.workspaceKeys ?? []).filter((key) => key.provider === provider);
  const manages = managesWorkspace(workspace);

  return (
    <ListSection
      title={SETTINGS_SECTIONS[SECTION.WORKSPACE_API_KEYS].head}
      footer={workspaceKeysCaption(workspace)}
    >
      {keys.map((key) => (
        <KeyRow
          key={key.id ?? provider}
          provider={provider}
          held={key}
          scope={PROVIDER_KEY_SCOPE.WORKSPACE}
          manages={manages}
          onRemove={onRemove}
        />
      ))}
      {keys.length > 0 ? null : manages ? (
        <ActionRow
          ground={ROW_GROUND.SYSTEM}
          label={CREDENTIAL_WORDS.ADD_API_KEY}
          symbol={GLYPH.ADD}
          onPress={() => router.push(workspaceKeyPasteRoute(provider))}
        />
      ) : (
        <NoteRow ground={ROW_GROUND.SYSTEM} words={CREDENTIAL_WORDS.NO_WORKSPACE_KEYS} />
      )}
    </ListSection>
  );
}

export function ProviderScreen() {
  const { provider: asked = "", scope } = useLocalSearchParams<{
    provider: string;
    scope?: string;
  }>();

  const removal = useAgentKeyRemoval();
  const resets = useResetCreditSpend();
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
            {(answer) =>
              scope === PROVIDER_KEY_SCOPE.WORKSPACE ? (
                <WorkspaceProviderSection
                  provider={provider}
                  answer={answer}
                  onRemove={removal.remove}
                />
              ) : (
                <ProviderSections
                  provider={provider}
                  answer={answer}
                  offerReset={resets.offer}
                  onRemove={removal.remove}
                />
              )
            }
          </KeysRead>
        </SettingsForm>
      </Screen>
      {removal.ask}
      {resets.ask}
    </>
  );
}
