import { signedInAccountId } from "@repo/credentials/snapshot";
import {
  anyHarnessReady,
  CHATGPT_USAGE_URL,
  CREDENTIAL_WORDS,
  type Credential,
  type CredentialProvider,
  connectableOf,
  connectionCopy,
  connectionOrigin,
  copyRefusalWords,
  credentialMoved,
  credentialRenamed,
  credentialsOf,
  HARNESS_INFO,
  HARNESS_PLAN,
  HARNESSES_DRAWN,
  iosKeyLineWords,
  keepsPlan,
  keyRemovalWords,
  keyStanding,
  keysOf,
  PLAN_ACTS,
  PLAN_DISCONNECT_WORDS,
  type PlanProvider,
  planFixAddsKey,
  planFixWords,
  planLineWords,
  planProblemWords,
  planStanding,
  plansOf,
  providerSections,
  providersWithoutKey,
  usageNeverRead,
  workspaceKeyName,
  workspaceKeysCaption,
} from "@repo/features/agent-credentials-model";
import { SERVER_SECTION } from "@repo/features/agent-servers-model";
import type { ProviderKeysAnswerView } from "@repo/features/agent-view";
import { INTEGRATION_STATUS_WORDS } from "@repo/features/integration-status-words";
import { INTEGRATION_STATUS } from "@repo/features/integration-wire";
import { IOS_PLACE_WORDS } from "@repo/features/ios-place-words";
import { percentWords, planUsageMeters, usageHeardSince } from "@repo/features/plan-usage-model";
import {
  type AvailableConnection,
  apiKeyName,
  PROVIDER_KEY_KIND,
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
  takesGatewayBaseUrl,
} from "@repo/features/provider-key-wire";
import { resetCreditExpiryWords, resetCreditPressWords } from "@repo/features/usage-limit-words";
import { loadingWords, MOVE_WORDS } from "@repo/features/words";
import { managesWorkspace } from "@repo/features/workspace-role";
import { ACT_KIND } from "@repo/host/acts";
import type { AppProviderKeyList, AppSending } from "@repo/host/app-state";
import { selectAccount } from "@repo/host/app-state-reads";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { providerKeysQuery, useLiveRead } from "@repo/host/react";
import {
  ActionMenuRow,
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
  type MenuRowAct,
  NoteRow,
  PUSH_ROW_GOES,
  PushRow,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
  StackTitleMenu,
  type UsageLimitReset,
  useAsyncAction,
  useColors,
  useMinute,
} from "@repo/ui-native";

import { Redirect, Stack, useLocalSearchParams, useRouter } from "expo-router";
import { openBrowserAsync } from "expo-web-browser";
import { type ReactElement, type ReactNode, useCallback, useEffect, useState } from "react";
import { WORKSPACE_KEY } from "../agents/payer-words.js";
import { useResetCreditSpend } from "../agents/use-reset-credit-spend.js";
import { cutLabel } from "../cut-label.js";
import { useHostActs } from "../host/host-provider.js";
import { useAppState } from "../host/use-app-state.js";
import { PlanMeterRows } from "../plan-meter-rows.js";
import { SETUP_PROVIDER_ROUTE } from "../setup/setup-place.js";
import { useTasksWorkspace } from "../tasks/tasks-workspace.js";
import { refusalOf, useWrite } from "../use-write.js";
import { useKeysPlace } from "./keys-place.js";

const WORDS = {
  CONNECTED: INTEGRATION_STATUS_WORDS[INTEGRATION_STATUS.CONNECTED],
  ADD_PLAN_OR_KEY: "Add plan or key",
  READING: "Loading your keys",
  WORKSPACE_KEYS: "Workspace API keys",
} as const;

const AGENT_KEY_ROUTE = {
  PASTE: "/agent-key",
  CHATGPT: "/chatgpt-sign-in",
  GEMINI: "/gemini-sign-in",
  USAGE_CAP: "/usage-cap",
} as const;

export const PASTE_KIND = {
  TOKEN: "token",
  KEY: "key",
  ENDPOINT: "endpoint",
} as const;

export type PasteKind = (typeof PASTE_KIND)[keyof typeof PASTE_KIND];

function agentKeyPasteRoute(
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

function planRoute(provider: PlanProvider, replacing?: string) {
  switch (provider) {
    case PROVIDER_KEY_PROVIDER.ANTHROPIC:
      return agentKeyPasteRoute(provider, PASTE_KIND.TOKEN, replacing);
    case PROVIDER_KEY_PROVIDER.OPENAI:
      return { pathname: AGENT_KEY_ROUTE.CHATGPT } as const;
    case PROVIDER_KEY_PROVIDER.GOOGLE:
      return {
        pathname: AGENT_KEY_ROUTE.GEMINI,
        params: replacing === undefined ? {} : { subscriptionId: replacing },
      } as const;
  }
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
  const accountId = signedInAccountId(useAppState(selectAccount));
  const chosen = useTasksWorkspace()?.id;

  const { held, retry } = useLiveRead(
    providerKeysQuery(accountId, workspace ?? chosen, followed ? undefined : { rests: true }),
  );

  return {
    answer: heldValue(held),
    failed: held.standing === HELD_STANDING.NEVER_FAILED,
    retry: useCallback(() => void retry(), [retry]),
  };
}

export function useManageChatGptUsage(): () => void {
  const colors = useColors();

  return () =>
    void openBrowserAsync(CHATGPT_USAGE_URL, { controlsColor: colors.ACCENT }).catch(
      (cause: unknown) => console.error("ChatGPT's usage page did not open.", cause),
    );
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
  const { workspaceId } = useKeysPlace();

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

interface ConnectionCopies {
  readonly copyingId: string | undefined;
  readonly copy: (connection: AvailableConnection) => void;
}

function useConnectionCopies(): ConnectionCopies {
  const acts = useHostActs();
  const write = useWrite();
  const { workspaceId } = useKeysPlace();
  const [copyingId, setCopyingId] = useState<string | undefined>(undefined);

  return {
    copyingId,
    copy: (connection) => {
      if (workspaceId === undefined || copyingId !== undefined) return;
      const copied = connectionCopy(connection, workspaceId);
      setCopyingId(connection.id);
      void write(() => acts[ACT_KIND.PROVIDER_KEYS_SAVE](copied), {
        refused: (answer) => copyRefusalWords(copied, answer),
        unanswered: CREDENTIAL_WORDS.COPY_FAILED,
      }).finally(() => setCopyingId(undefined));
    },
  };
}

function OtherWorkspaceConnections({
  provider,
  answer,
}: {
  readonly provider: CredentialProvider;
  readonly answer: AppProviderKeyList;
}) {
  const { copyingId, copy } = useConnectionCopies();
  const connectable = connectableOf(answer, provider);

  if (connectable.length === 0) return null;

  return (
    <ListSection title={CREDENTIAL_WORDS.FROM_OTHER_WORKSPACES}>
      {connectable.map(({ connection, name, detail }) => (
        <ConnectionRow
          key={connection.id}
          harness={provider}
          name={name}
          lines={[
            ...(detail === undefined ? [] : [{ text: detail }]),
            { text: `In ${connectionOrigin(connection)}` },
          ]}
          act={{
            label: connection.id === copyingId ? CREDENTIAL_WORDS.ADDING : CREDENTIAL_WORDS.ADD,
            disabled: copyingId !== undefined,
            onPress: () => copy(connection),
          }}
        />
      ))}
    </ListSection>
  );
}

function usePlanUsageRead(plan: AppSending<SubscriptionKeySummary>) {
  const acts = useHostActs();
  const write = useWrite();
  const { workspaceId } = useKeysPlace();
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
  title,
  provider,
  plan,
  name,
  moves,
  reset,
  onRename,
  onAddKey,
  onRemove,
}: {
  readonly title: string | undefined;
  readonly provider: PlanProvider;
  readonly plan: AppSending<SubscriptionKeySummary>;
  readonly name: string;
  readonly moves: readonly MenuRowAct[];
  readonly reset: UsageLimitReset | undefined;
  readonly onRename: (name: string) => void;
  readonly onAddKey: () => void;
  readonly onRemove: (removal: Removal) => void;
}) {
  const { open } = useKeysPlace();
  const manageUsage = useManageChatGptUsage();
  const now = useMinute();
  const usage = usePlanUsageRead(plan);
  const { renamed, replace, chatGpt } = PLAN_ACTS[provider];
  const stands = planStanding(plan);
  const settled = plan.sending !== true;
  const meters = stands ? planUsageMeters(plan, now) : undefined;
  const heard = meters && (usage.busy ? CREDENTIAL_WORDS.REFRESHING_USAGE : meters.updated);

  const status = planStopped(plan, now)
    ? planLineWords(provider, plan, now)
    : planProblemWords(provider, plan, now);

  const [expiresAt] = plan.resetCreditExpiries ?? [];

  const reconnect = () => open(planRoute(provider, plan.id));

  const fix = stands
    ? undefined
    : planFixAddsKey(provider, plan)
      ? { label: CREDENTIAL_WORDS.ADD_API_KEY, onPress: onAddKey }
      : { label: planFixWords(provider, plan), onPress: reconnect };

  const openCap = () =>
    open({ pathname: AGENT_KEY_ROUTE.USAGE_CAP, params: { subscriptionId: plan.id } });

  const menu: readonly MenuRowAct[] = [
    ...(readsPlanUsage(plan.kind) && !usage.busy
      ? [{ label: CREDENTIAL_WORDS.REFRESH_USAGE, symbol: GLYPH.USAGE, onPress: usage.refresh }]
      : []),
    ...(renamed
      ? [{ label: CREDENTIAL_WORDS.RENAME, symbol: GLYPH.RENAME, onPress: () => onRename(name) }]
      : []),
    ...(stopsAtUsage(plan.kind)
      ? [{ label: CREDENTIAL_WORDS.USAGE_CAP_TITLE, symbol: GLYPH.OPTIONS, onPress: openCap }]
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
      title={title}
      footer={usage.busy ? undefined : usage.refusal}
      footerTone={footerToneOf(usage.refusal)}
    >
      <ConnectionRow
        swipeSymbols
        harness={provider}
        name={name}
        lines={
          status === undefined
            ? [{ text: heard ?? WORDS.CONNECTED }]
            : [
                { text: status, problem: !stands },
                ...(heard === undefined ? [] : [{ text: heard }]),
              ]
        }
        menu={settled ? menu : []}
      />
      {settled && fix !== undefined ? <ActionRow {...fix} /> : null}
      {meters !== undefined ? (
        <PlanMeterRows rows={meters.rows} now={now} />
      ) : usage.pending ? (
        <LoadingRow words={loadingWords("plan usage")} carded />
      ) : null}
      {settled && stopsAtUsage(plan.kind) && plan.stopAtPercent !== undefined ? (
        <PushRow
          label={CREDENTIAL_WORDS.USAGE_CAP_TITLE}
          detail={percentWords(plan.stopAtPercent)}
          goes={PUSH_ROW_GOES.PAGE}
          onPress={openCap}
        />
      ) : null}
      {reset === undefined ? null : (
        <ActionRow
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
  name = apiKeyName(held),
  scope,
  rename,
  moves = [],
  onRemove,
}: {
  readonly provider: CredentialProvider;
  readonly held: AppSending<ProviderKeySummary>;
  readonly name?: string;
  readonly scope?: typeof PROVIDER_KEY_SCOPE.WORKSPACE;
  readonly rename?: MenuRowAct | undefined;
  readonly moves?: readonly MenuRowAct[];
  readonly onRemove?: ((removal: Removal) => void) | undefined;
}) {
  const { open } = useKeysPlace();
  const now = useMinute();
  const stands = keyStanding(held.status);
  const remove = held.sending === true ? undefined : onRemove;
  const replace = () => open(agentKeyPasteRoute(provider, PASTE_KIND.KEY, held.id, scope));

  return (
    <>
      <ConnectionRow
        swipeSymbols
        harness={provider}
        name={name}
        lines={[
          { text: iosKeyLineWords(provider, held, now) ?? WORDS.CONNECTED, problem: !stands },
        ]}
        menu={
          remove === undefined
            ? []
            : [
                ...(rename === undefined ? [] : [rename]),
                { label: CREDENTIAL_WORDS.REPLACE_KEY, symbol: GLYPH.KEY, onPress: replace },
                ...moves,
                {
                  label: CREDENTIAL_WORDS.DELETE_KEY,
                  symbol: GLYPH.DELETE,
                  destructive: true,
                  onPress: () =>
                    remove({
                      provider,
                      ...(held.id === undefined ? undefined : { subscriptionId: held.id }),
                      ...(scope === undefined ? undefined : { scope }),
                      ...keyRemovalWords(provider),
                    }),
                },
              ]
        }
      />
      {stands || remove === undefined ? null : (
        <ActionRow label={CREDENTIAL_WORDS.REPLACE_KEY} onPress={replace} />
      )}
    </>
  );
}

function AddCredentialRow({
  provider,
  onAddKey,
}: {
  readonly provider: CredentialProvider;
  readonly onAddKey: () => void;
}) {
  const { open } = useKeysPlace();
  const testId = `add-credential-${provider}`;

  if (!keepsPlan(provider)) {
    return (
      <ActionRow
        label={CREDENTIAL_WORDS.ADD_API_KEY}
        symbol={GLYPH.ADD}
        onPress={onAddKey}
        testId={testId}
      />
    );
  }

  return (
    <ActionMenuRow
      label={WORDS.ADD_PLAN_OR_KEY}
      symbol={GLYPH.ADD}
      acts={[
        {
          label: `${CREDENTIAL_WORDS.ADD} ${HARNESS_PLAN[provider].planName}`,
          onPress: () => open(planRoute(provider)),
        },
        { label: CREDENTIAL_WORDS.ADD_API_KEY, onPress: onAddKey },
        ...(takesGatewayBaseUrl(provider, PROVIDER_KEY_KIND.API_KEY)
          ? [
              {
                label: CREDENTIAL_WORDS.ADD_CUSTOM_ENDPOINT,
                onPress: () => open(agentKeyPasteRoute(provider, PASTE_KIND.ENDPOINT)),
              },
            ]
          : []),
      ]}
      testId={testId}
    />
  );
}

interface ProviderSectionsProps {
  readonly provider: CredentialProvider;
  readonly title: string | undefined;
  readonly answer: AppProviderKeyList;
  readonly offerReset: (plan: SubscriptionKeySummary) => UsageLimitReset | undefined;
  readonly onRemove: (removal: Removal) => void;
}

function CredentialSections({
  provider,
  title,
  answer,
  offerReset,
  onRemove,
}: ProviderSectionsProps) {
  const { open } = useKeysPlace();
  const plans = plansOf(answer, provider);
  const names = planNamesOf(provider, plans);
  const credentials = credentialsOf(plans, keysOf(answer, provider));
  const writes = useCredentialWrites(provider, credentials);
  const sending = credentials.some((one) => ("plan" in one ? one.plan : one.key).sending === true);

  const addKey = () => open(agentKeyPasteRoute(provider, PASTE_KIND.KEY));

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

  return credentials.map((credential, at) =>
    "key" in credential ? (
      <ListSection key={credential.id} title={at === 0 ? title : undefined}>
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
        title={at === 0 ? title : undefined}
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
  );
}

function ProviderSections(props: ProviderSectionsProps) {
  const { provider, title, answer } = props;
  const { open } = useKeysPlace();
  const bare = plansOf(answer, provider).length + keysOf(answer, provider).length === 0;

  return (
    <>
      <CredentialSections {...props} />
      <ListSection title={bare ? title : undefined}>
        <AddCredentialRow
          provider={provider}
          onAddKey={() => open(agentKeyPasteRoute(provider, PASTE_KIND.KEY))}
        />
      </ListSection>
      <OtherWorkspaceConnections provider={provider} answer={answer} />
    </>
  );
}

function useAgentKeyRemoval(): AgentKeyRemoval {
  const acts = useHostActs();
  const write = useWrite();
  const { workspaceId } = useKeysPlace();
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
  const { workspaceId } = useKeysPlace();
  const { answer, failed, retry } = useAgentKeys(true, workspaceId);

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
            {rows.map(({ provider, line }) => (
              <NoteRow
                key={provider}
                harness={provider}
                words={HARNESS_INFO[provider].name}
                line={line}
                onPress={() =>
                  router.push({ pathname: SETUP_PROVIDER_ROUTE, params: { provider } })
                }
              />
            ))}
          </ListSection>
        ));
      }}
    </KeysRead>
  );
}

function WorkspaceKeysSections({
  answer,
  onRemove,
}: {
  readonly answer: AppProviderKeyList;
  readonly onRemove: (removal: Removal) => void;
}) {
  const router = useRouter();
  const workspace = useTasksWorkspace();
  const keys = answer.workspaceKeys ?? [];

  if (workspace === undefined) return null;
  const manages = managesWorkspace(workspace);
  const caption = workspaceKeysCaption(workspace);
  const unkeyed = manages ? providersWithoutKey(keys) : [];

  const drawn = HARNESSES_DRAWN.flatMap((provider) =>
    keys.filter((key) => key.provider === provider).map((key) => ({ provider, key })),
  );

  return (
    <>
      {drawn.map(({ provider, key }, at) => (
        <ListSection
          key={key.id ?? provider}
          footer={unkeyed.length === 0 && at === drawn.length - 1 ? caption : undefined}
        >
          <KeyRow
            provider={provider}
            held={key}
            name={workspaceKeyName(provider, key)}
            scope={PROVIDER_KEY_SCOPE.WORKSPACE}
            onRemove={manages ? onRemove : undefined}
          />
        </ListSection>
      ))}
      {drawn.length === 0 && !manages ? (
        <ListSection footer={caption}>
          <NoteRow words={CREDENTIAL_WORDS.NO_WORKSPACE_KEYS} />
        </ListSection>
      ) : null}
      {unkeyed.length > 0 ? (
        <ListSection footer={caption}>
          <ActionMenuRow
            label={CREDENTIAL_WORDS.ADD_API_KEY}
            symbol={GLYPH.ADD}
            acts={unkeyed.map((provider) => ({
              label: HARNESS_INFO[provider].name,
              mark: { kind: CHOICE_MARK.HARNESS, provider },
              onPress: () =>
                router.push(
                  agentKeyPasteRoute(
                    provider,
                    PASTE_KIND.KEY,
                    undefined,
                    PROVIDER_KEY_SCOPE.WORKSPACE,
                  ),
                ),
            }))}
            testId="add-workspace-api-key"
          />
        </ListSection>
      ) : null}
    </>
  );
}

function CredentialsPage({
  providers,
  titled,
}: {
  readonly providers: readonly CredentialProvider[];
  readonly titled: boolean;
}) {
  const removal = useAgentKeyRemoval();
  const resets = useResetCreditSpend();

  return (
    <>
      <Screen ground={SCREEN_GROUND.GROUPED}>
        <SettingsForm spacing={FORM_SPACING.COMPACT}>
          <KeysRead>
            {(answer) =>
              providers.map((provider) => (
                <ProviderSections
                  key={provider}
                  provider={provider}
                  title={titled ? HARNESS_INFO[provider].name : undefined}
                  answer={answer}
                  offerReset={resets.offer}
                  onRemove={removal.remove}
                />
              ))
            }
          </KeysRead>
        </SettingsForm>
      </Screen>
      {removal.ask}
      {resets.ask}
    </>
  );
}

export function ProviderUsageSections({
  provider,
  workspaceKeys,
}: {
  readonly provider: CredentialProvider;
  readonly workspaceKeys: readonly ProviderKeySummary[];
}) {
  const { workspaceId } = useKeysPlace();
  const removal = useAgentKeyRemoval();
  const resets = useResetCreditSpend(workspaceId);

  return (
    <>
      <KeysRead>
        {(answer) => (
          <ProviderSections
            provider={provider}
            title={undefined}
            answer={answer}
            offerReset={resets.offer}
            onRemove={removal.remove}
          />
        )}
      </KeysRead>
      {workspaceKeys.map((key, at) => (
        <ListSection key={key.id ?? key.hint} title={at === 0 ? WORDS.WORKSPACE_KEYS : undefined}>
          <KeyRow
            provider={provider}
            held={key}
            name={workspaceKeyName(provider, key)}
            scope={PROVIDER_KEY_SCOPE.WORKSPACE}
          />
        </ListSection>
      ))}
      {removal.ask}
      {resets.ask}
    </>
  );
}

export function WorkspaceKeyCards({
  provider,
  keys,
}: {
  readonly provider: CredentialProvider;
  readonly keys: readonly ProviderKeySummary[];
}) {
  return keys.map((key) => (
    <ListSection key={key.id ?? key.hint}>
      <KeyRow
        provider={provider}
        held={key}
        name={WORKSPACE_KEY}
        scope={PROVIDER_KEY_SCOPE.WORKSPACE}
      />
    </ListSection>
  ));
}

export function AllCredentialSections() {
  const { workspaceId } = useKeysPlace();
  const removal = useAgentKeyRemoval();
  const resets = useResetCreditSpend(workspaceId);

  return (
    <>
      <KeysRead>
        {(answer) =>
          HARNESSES_DRAWN.map((provider) => (
            <CredentialSections
              key={provider}
              provider={provider}
              title={HARNESS_INFO[provider].name}
              answer={answer}
              offerReset={resets.offer}
              onRemove={removal.remove}
            />
          ))
        }
      </KeysRead>
      {removal.ask}
      {resets.ask}
    </>
  );
}

export function PlansAndKeysScreen() {
  return <CredentialsPage providers={HARNESSES_DRAWN} titled />;
}

export function UsageScreen() {
  return (
    <>
      <Stack.Screen options={{ title: IOS_PLACE_WORDS.USAGE }} />
      <PlansAndKeysScreen />
    </>
  );
}

export function WorkspaceKeysScreen() {
  const removal = useAgentKeyRemoval();

  return (
    <>
      <Screen ground={SCREEN_GROUND.GROUPED}>
        <SettingsForm spacing={FORM_SPACING.COMPACT}>
          <KeysRead>
            {(answer) => <WorkspaceKeysSections answer={answer} onRemove={removal.remove} />}
          </KeysRead>
        </SettingsForm>
      </Screen>
      {removal.ask}
    </>
  );
}

export function SetupProviderScreen() {
  const { provider: asked = "" } = useLocalSearchParams<{ provider: string }>();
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
      <CredentialsPage providers={[provider]} titled={false} />
    </>
  );
}
