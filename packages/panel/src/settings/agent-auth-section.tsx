import { signedInAccountId } from "@repo/credentials/snapshot";
import {
  CREDENTIAL_WORDS,
  type CredentialProvider,
  HARNESS_INFO,
  HARNESS_PLAN,
  type HarnessInfo,
  harnessesDrawn,
  harnessReady,
  keepsPlan,
  keyLineWords,
  keyRejectionWords,
  keyRemovalWords,
  keyStanding,
  keysOf,
  MACHINE_SIGN_IN_FIRST,
  PLAN_DISCONNECT_WORDS,
  type PlanProvider,
  planDownWords,
  plansOf,
  signInFix,
  planStanding as standing,
  tokenRejectionWords,
} from "@repo/features/agent-credentials-model";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import {
  apiKeyName,
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_REJECTION,
  PROVIDER_KEY_STATUS,
  type ProviderKeyRejection,
  type ProviderKeySummary,
  type ProviderKeysAnswer,
  pastedKeyFits,
  planNamesOf,
  SUBSCRIPTION_LABEL_MAX_CHARS,
  type SubscriptionKeySummary,
} from "@repo/features/provider-key-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { readingWords } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import type { AppProviderKeyList, AppSending } from "@repo/host/app-state";
import { selectExperimentInAnyWorkspace } from "@repo/host/app-state-reads";
import type { PortActPayload } from "@repo/host/contract";
import { EXPERIMENT } from "@repo/settings";
import { SETTINGS_SECTION } from "@repo/settings/settings-views";
import {
  ANNOUNCE,
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  CONFIRM_LOSS,
  COPY_FIELD_PROMPT,
  COPY_FIELD_WIDTH,
  ConfirmDialog,
  CopyField,
  type DialogConfirm,
  type DialogQuestion,
  GAP,
  type Gap,
  HarnessMark,
  MARK_PROVIDER,
  MoreButton,
  moreLabel,
  OutsideLink,
  type PasteFirstStep,
  PasteSteps,
  PROGRESS_TONE,
  PROVIDER_MARK_SIZE,
  type ProgressTone,
  ProviderMark,
  RenamableName,
  SETTINGS_ORDER_HANDLE,
  SETTINGS_ROW_CONTROLS,
  SETTINGS_ROW_MARK_WIDTH,
  SETTINGS_ROW_STATE,
  SETTINGS_SKELETON_CONTROL,
  SettingsLine,
  SettingsOrderedRows,
  SettingsRow,
  SettingsRowAction,
  SettingsRowMark,
  SettingsRowMeter,
  type SettingsRowSkeletonLayout,
  SettingsRowStateLine,
  SettingsRowUsage,
  SettingsSection,
  SettingsSectionsSkeleton,
  STATUS_TONE,
  Stack,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  Tooltip,
  type UsageMeterRow,
  useConfirmDialog,
  useMenu,
} from "@repo/ui";
import { GLYPH, PlusIcon } from "@repo/ui/icons";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { type InlineRename, type RenameWrite, useInlineRename } from "@repo/ui/use-inline-rename";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ActResult } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { useConfirmAct } from "../confirm-act.js";
import { copyThroughShell } from "../copy-feedback.js";
import { ActionMenu, type MenuAction } from "../desktop/action-menu.js";
import { useRowDrag } from "../desktop/use-row-drag.js";
import { confirmFailure, refusedShown } from "../failure-report.js";
import { providerKeysQuery, providerKeysRetryMutation } from "../live-reads.js";
import { type PlanUsageMeters, planUsageMeters } from "../plan-usage.js";
import { renameWrite } from "../rename-write.js";
import { ResetCreditCard, useResetCreditOffer } from "../reset-credit.js";
import { useOpenLink } from "../tasks/use-open-link.js";
import { useWorkingToast } from "../toast.js";
import { useAnnounceShown } from "../use-announce-shown.js";
import {
  appStateQuery,
  selectAccount,
  selectExperiment,
  useAppStateSlice,
} from "../use-app-state.js";
import { ChatGptDeviceLogin } from "./chatgpt-device-login.js";
import { GeminiPlanLogin } from "./gemini-plan-login.js";
import { rejectedWith, useRefusalToast } from "./instant-writes.js";
import { ReadFailed } from "./marks.js";

const CHATGPT_USAGE_URL = "https://chatgpt.com/settings/usage";

type SettingsProvider = CredentialProvider;

interface Harness extends HarnessInfo {
  readonly rowMark: React.JSX.Element;
  readonly anchor: string;
}

const HARNESS = {
  [PROVIDER_KEY_PROVIDER.ANTHROPIC]: {
    ...HARNESS_INFO[PROVIDER_KEY_PROVIDER.ANTHROPIC],
    rowMark: <ProviderMark provider={MARK_PROVIDER.CLAUDE} size={PROVIDER_MARK_SIZE.ROW} />,
    anchor: SETTINGS_SECTION.CLAUDE,
  },
  [PROVIDER_KEY_PROVIDER.OPENAI]: {
    ...HARNESS_INFO[PROVIDER_KEY_PROVIDER.OPENAI],
    rowMark: (
      <SettingsRowMark>
        <HarnessMark provider={MODEL_PROVIDER.OPENAI} />
      </SettingsRowMark>
    ),
    anchor: SETTINGS_SECTION.CODEX,
  },
  [PROVIDER_KEY_PROVIDER.CURSOR]: {
    ...HARNESS_INFO[PROVIDER_KEY_PROVIDER.CURSOR],
    rowMark: (
      <SettingsRowMark>
        <HarnessMark provider={MODEL_PROVIDER.CURSOR} />
      </SettingsRowMark>
    ),
    anchor: SETTINGS_SECTION.CURSOR,
  },
  [PROVIDER_KEY_PROVIDER.GOOGLE]: {
    ...HARNESS_INFO[PROVIDER_KEY_PROVIDER.GOOGLE],
    rowMark: <ProviderMark provider={MARK_PROVIDER.GOOGLE} size={PROVIDER_MARK_SIZE.ROW} />,
    anchor: SETTINGS_SECTION.GEMINI,
  },
} as const satisfies Record<SettingsProvider, Harness>;

const SECTION_ROWS = 1;

const CREDENTIAL_ROW_SKELETON: SettingsRowSkeletonLayout = {
  described: false,
  mark: SETTINGS_ROW_MARK_WIDTH,
  controls: [SETTINGS_SKELETON_CONTROL.BUTTON],
};

const WORDS = CREDENTIAL_WORDS;

const ACCEPTED_KEY: ActionResult = { status: ACTION_RESULT_STATUS.ACCEPTED };

const PLAN_DISCONNECT_REFUSED = {
  [PROVIDER_KEY_PROVIDER.ANTHROPIC]: {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: WORDS.CLAUDE_DISCONNECT_FAILED,
  },
  [PROVIDER_KEY_PROVIDER.OPENAI]: {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: WORDS.CHATGPT_DISCONNECT_FAILED,
  },
  [PROVIDER_KEY_PROVIDER.GOOGLE]: {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: WORDS.GEMINI_DISCONNECT_FAILED,
  },
} as const satisfies Record<PlanProvider, ActionResult>;

const KEY_REMOVE_REFUSED: ActionResult = {
  status: ACTION_RESULT_STATUS.REJECTED,
  reason: WORDS.DELETE_KEY_FAILED,
};

const PLAN_DISCONNECT = {
  [PROVIDER_KEY_PROVIDER.ANTHROPIC]: {
    ...PLAN_DISCONNECT_WORDS[PROVIDER_KEY_PROVIDER.ANTHROPIC],
    loss: CONFIRM_LOSS.IRREVERSIBLE,
  },
  [PROVIDER_KEY_PROVIDER.OPENAI]: {
    ...PLAN_DISCONNECT_WORDS[PROVIDER_KEY_PROVIDER.OPENAI],
    loss: CONFIRM_LOSS.IRREVERSIBLE,
  },
  [PROVIDER_KEY_PROVIDER.GOOGLE]: {
    ...PLAN_DISCONNECT_WORDS[PROVIDER_KEY_PROVIDER.GOOGLE],
    loss: CONFIRM_LOSS.IRREVERSIBLE,
  },
} as const satisfies Record<PlanProvider, DialogQuestion>;

interface PlanLine {
  readonly words?: string;
  readonly ok: boolean;
  readonly usage?: PlanUsageMeters;
  readonly meter?: { readonly value: number; readonly tone: ProgressTone };
}

function planLine(provider: PlanProvider, plan: SubscriptionKeySummary, now: number): PlanLine {
  const usage = planUsageMeters(plan, now);

  if (plan.status === PROVIDER_KEY_STATUS.LIMIT_REACHED) {
    return {
      ok: false,
      ...(usage === undefined
        ? { meter: { value: 100, tone: PROGRESS_TONE.ATTENTION } }
        : { usage }),
    };
  }

  if (standing(plan)) return usage === undefined ? { ok: true } : { ok: true, usage };

  return { words: planDownWords(provider, plan), ok: false };
}

function refreshedIn(
  answer: ActResult<typeof ACT_KIND.PROVIDER_KEYS_REFRESH_USAGE>,
  plan: SubscriptionKeySummary,
): boolean {
  if ("failure" in answer) return false;
  const heardAt = answer.subscriptions?.find((one) => one.id === plan.id)?.usageHeardAt;

  return heardAt !== undefined && heardAt > (plan.usageHeardAt ?? Number.NEGATIVE_INFINITY);
}

function refreshOutcome(refreshed: boolean, cause: unknown) {
  return refreshed
    ? { words: WORDS.USAGE_REFRESHED, replayUnmasked: true, tone: STATUS_TONE.COMPLETE }
    : {
        words: WORDS.REFRESH_USAGE_FAILED,
        replayUnmasked: true,
        tone: STATUS_TONE.DANGER,
        failure: {
          surface: FAILURE_SURFACE.ACT,
          act: ACT_KIND.PROVIDER_KEYS_REFRESH_USAGE,
          cause,
        },
      };
}

function keyRemovalQuestion(provider: SettingsProvider): DialogQuestion {
  return { ...keyRemovalWords(provider), loss: CONFIRM_LOSS.IRREVERSIBLE };
}

function State({ ok, children }: { ok: boolean; children: string }): React.JSX.Element {
  useAnnounceShown(ANNOUNCE.ALERT, ok ? "" : children);

  return (
    <SettingsRowStateLine state={ok ? SETTINGS_ROW_STATE.PLAIN : SETTINGS_ROW_STATE.ATTENTION}>
      {children}
    </SettingsRowStateLine>
  );
}

function RemovalQuestion({
  confirm,
  question,
}: {
  confirm: DialogConfirm;
  question: DialogQuestion;
}): React.JSX.Element {
  return <ConfirmDialog open confirm={confirm} question={{ ...question, replayUnmasked: true }} />;
}

function GetKeyLink({
  provider,
  onOpened,
}: {
  provider: SettingsProvider;
  onOpened: () => void;
}): React.JSX.Element {
  const openLink = useOpenLink();
  const { keyUrl, keySite } = HARNESS[provider];

  return (
    <OutsideLink href={keyUrl} open={openLink} onOpened={onOpened}>
      {`Open ${keySite}`}
    </OutsideLink>
  );
}

function CredentialMenu({
  thing,
  groups,
  door,
}: {
  thing: string;
  groups: readonly (readonly MenuAction[])[];
  door: React.RefObject<HTMLButtonElement | null>;
}): React.JSX.Element {
  const menu = useMenu(true);

  return (
    <>
      <MoreButton ref={door} thing={thing} {...menu.trigger()} />
      {menu.drawn === undefined ? null : (
        <ActionMenu
          label={moreLabel(thing)}
          subject={{ name: moreLabel(thing) }}
          menu={menu.drawn}
          groups={groups}
          replayUnmasked
          onClose={menu.close}
        />
      )}
    </>
  );
}

interface PastedSecret {
  readonly pasted: string;
  readonly rejection: string | undefined;
  readonly change: (value: string) => void;
  readonly save: () => void;
  readonly paste: (value: string) => void;
}

function usePastedSecret({
  payload,
  failed,
  refused,
  onKept,
}: {
  payload: (key: string) => PortActPayload<typeof ACT_KIND.PROVIDER_KEYS_SAVE>;
  failed: string;
  refused: (rejection: ProviderKeyRejection) => string;
  onKept: () => void;
}): PastedSecret {
  const { mutateAsync: sendProviderKeysSave } = useMutation(
    actMutation(ACT_KIND.PROVIDER_KEYS_SAVE),
  );

  const [pasted, setPasted] = useState("");
  const [rejection, setRejection] = useState<string | undefined>(undefined);
  const refusalToast = useRefusalToast(FAILURE_SURFACE.AGENT_KEY_SAVE);

  const save = (value = pasted) => {
    const key = value.trim();

    if (key === "") return;

    if (!pastedKeyFits(key)) {
      setRejection(refused(PROVIDER_KEY_REJECTION.INVALID));

      return;
    }

    setRejection(undefined);
    setPasted("");
    onKept();
    void sendProviderKeysSave(payload(key)).then(
      (answer) => {
        if ("failure" in answer) refusalToast(rejectedWith(failed));
        else if (answer.rejected !== undefined)
          refusalToast(rejectedWith(refused(answer.rejected)));
      },
      () => refusalToast(rejectedWith(failed)),
    );
  };

  return {
    pasted,
    rejection,
    change: (value) => {
      setPasted(value);
      setRejection(undefined);
    },
    save: () => save(),
    paste: (value) => save(value),
  };
}

const SETUP_TOKEN_FIRST: PasteFirstStep = {
  title: WORDS.RUN_SETUP_TOKEN,
  body: (done) => (
    <CopyField
      label={WORDS.SETUP_TOKEN_COMMAND_LABEL}
      value={WORDS.SETUP_TOKEN_COMMAND}
      what={WORDS.COMMAND}
      copy={(text) => copyThroughShell(text).then(done)}
      width={COPY_FIELD_WIDTH.FULL}
      prompt={COPY_FIELD_PROMPT.SHELL}
    />
  ),
};

function keyFirst(provider: SettingsProvider): PasteFirstStep {
  return {
    title: WORDS.CREATE_KEY,
    body: (done) => <GetKeyLink provider={provider} onOpened={done} />,
  };
}

interface PasteKind {
  readonly first: PasteFirstStep;
  readonly label: string;
  readonly placeholder: string;
  readonly payload: (key: string) => PortActPayload<typeof ACT_KIND.PROVIDER_KEYS_SAVE>;
  readonly failed: string;
  readonly refused: (rejection: ProviderKeyRejection) => string;
}

type PlanPlacement = { readonly subscriptionId: string } | { readonly add: true };

const ADD_PLAN: PlanPlacement = { add: true };

function setupTokenPaste(placement: PlanPlacement): PasteKind {
  return {
    first: SETUP_TOKEN_FIRST,
    label: WORDS.PASTE_TOKEN,
    placeholder: WORDS.TOKEN_EXAMPLE,
    payload: (key) => ({
      provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
      kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
      key,
      ...placement,
    }),
    failed: WORDS.SAVE_TOKEN_FAILED,
    refused: tokenRejectionWords,
  };
}

function keyPaste(provider: SettingsProvider, replacing?: string): PasteKind {
  return {
    first: keyFirst(provider),
    label: WORDS.PASTE_KEY,
    placeholder: HARNESS[provider].keyExample,
    payload: (key) => ({
      provider,
      key,
      ...(replacing === undefined ? undefined : { subscriptionId: replacing }),
    }),
    failed: WORDS.SAVE_KEY_FAILED,
    refused: (rejection) => keyRejectionWords(provider, rejection),
  };
}

function CredentialPasteSteps({
  kind,
  held,
  onKept,
  onEscape,
}: {
  kind: PasteKind;
  held: boolean;
  onKept: () => void;
  onEscape: () => void;
}): React.JSX.Element {
  const field = useRef<HTMLInputElement | null>(null);

  const secret = usePastedSecret({
    payload: kind.payload,
    failed: kind.failed,
    refused: kind.refused,
    onKept,
  });

  useEffect(() => field.current?.focus(), []);

  return (
    <PasteSteps
      first={kind.first}
      fieldRef={field}
      label={kind.label}
      placeholder={kind.placeholder}
      saved={held}
      error={refusedShown(secret.rejection, FAILURE_SURFACE.AGENT_KEY_SAVE)}
      value={secret.pasted}
      onChange={secret.change}
      onSave={secret.paste}
      onEscape={onEscape}
    />
  );
}

function usePlanRemoval(
  provider: PlanProvider,
  plan: SubscriptionKeySummary,
  onUnconfirmed: (unconfirmed: boolean) => void,
): DialogConfirm {
  const keyRemoving = useMutation(actMutation(ACT_KIND.PROVIDER_KEYS_REMOVE));
  const refused = PLAN_DISCONNECT_REFUSED[provider];
  const refusalToast = useRefusalToast(FAILURE_SURFACE.AGENT_KEY_REMOVE);
  const { mutateAsync: removeAtOnce } = useMutation(actMutation(ACT_KIND.PROVIDER_KEYS_REMOVE));

  const disconnect = useCallback((): Promise<ActionResult> => {
    const removal = { provider, kind: plan.kind, subscriptionId: plan.id };

    void removeAtOnce(removal)
      .catch(() => undefined)
      .then((answer): ActionResult => {
        if (answer === undefined || "failure" in answer) return refused;
        onUnconfirmed(answer.revocationUnconfirmed === true);

        return ACCEPTED_KEY;
      })
      .then(refusalToast);

    return Promise.resolve(ACCEPTED_KEY);
  }, [onUnconfirmed, provider, plan.kind, plan.id, refused, refusalToast, removeAtOnce]);

  const removalAct = useConfirmAct(keyRemoving, {
    send: disconnect,
    answered: (removed): ActionResult => ("failure" in removed ? refused : ACCEPTED_KEY),
    failed: () => refused,
  });

  return useConfirmDialog(
    { subject: true, surfaceOpen: true },
    removalAct,
    confirmFailure(FAILURE_SURFACE.AGENT_KEY_REMOVE),
  );
}

function useKeyRemoval(provider: SettingsProvider, key: ProviderKeySummary): DialogConfirm {
  const keyRemoving = useMutation(actMutation(ACT_KIND.PROVIDER_KEYS_REMOVE));
  const keyId = key.id;
  const refusalToast = useRefusalToast(FAILURE_SURFACE.AGENT_KEY_REMOVE);
  const { mutateAsync: removeAtOnce } = useMutation(actMutation(ACT_KIND.PROVIDER_KEYS_REMOVE));

  const remove = useCallback((): Promise<ActionResult> => {
    const removal = {
      provider,
      ...(keyId === undefined ? undefined : { subscriptionId: keyId }),
    };

    void removeAtOnce(removal)
      .catch(() => undefined)
      .then(
        (answer): ActionResult =>
          answer === undefined || "failure" in answer ? KEY_REMOVE_REFUSED : ACCEPTED_KEY,
      )
      .then(refusalToast);

    return Promise.resolve(ACCEPTED_KEY);
  }, [provider, keyId, refusalToast, removeAtOnce]);

  const removalAct = useConfirmAct(keyRemoving, {
    send: remove,
    answered: (answer): ActionResult => ("failure" in answer ? KEY_REMOVE_REFUSED : ACCEPTED_KEY),
    failed: () => KEY_REMOVE_REFUSED,
  });

  return useConfirmDialog(
    { subject: true, surfaceOpen: true },
    removalAct,
    confirmFailure(FAILURE_SURFACE.AGENT_KEY_REMOVE),
  );
}

type Credential =
  | { readonly plan: SubscriptionKeySummary; readonly id: string }
  | { readonly key: ProviderKeySummary; readonly id: string };

function placeOf(credential: Credential): number {
  return "plan" in credential
    ? credential.plan.position
    : (credential.key.position ?? Number.POSITIVE_INFINITY);
}

const KEY_WITHOUT_ID = "api-key";

function addedOf(credential: Credential): number {
  return "plan" in credential ? credential.plan.addedAt : credential.key.addedAt;
}

function credentialsOf(
  plans: readonly SubscriptionKeySummary[],
  keys: readonly ProviderKeySummary[],
): readonly Credential[] {
  const keyed: Credential[] = keys.map((key) => ({ key, id: key.id ?? KEY_WITHOUT_ID }));

  return [...plans.map((plan) => ({ plan, id: plan.id })), ...keyed].toSorted(
    (a, b) => placeOf(a) - placeOf(b) || addedOf(a) - addedOf(b),
  );
}

type UseCredentialOrderResult = {
  ordered: readonly Credential[];
  move: (from: number, to: number) => void;
  refused: string | undefined;
};

function useCredentialOrder(
  provider: SettingsProvider,
  credentials: readonly Credential[],
): UseCredentialOrderResult {
  const reordering = useMutation(actMutation(ACT_KIND.SUBSCRIPTIONS_REORDER));
  const sentOrder = reordering.isPending ? reordering.variables.subscriptionIds : undefined;
  const byId = new Map(credentials.map((credential) => [credential.id, credential]));

  const refused =
    reordering.isError || (reordering.data !== undefined && "failure" in reordering.data)
      ? WORDS.REORDER_FAILED
      : undefined;

  const ordered =
    sentOrder === undefined
      ? credentials
      : [
          ...sentOrder.flatMap((id) => byId.get(id) ?? []),
          ...credentials.filter((credential) => !sentOrder.includes(credential.id)),
        ];

  const kind = keepsPlan(provider) ? HARNESS_PLAN[provider].plan : PROVIDER_KEY_KIND.API_KEY;

  const move = (from: number, to: number) => {
    const ids = ordered.map((credential) => credential.id);
    const [moved] = ids.splice(from, 1);

    if (moved === undefined || from === to) return;
    ids.splice(to, 0, moved);
    reordering.mutate({ provider, kind, subscriptionIds: ids });
  };

  return { ordered, move, refused };
}

function useCredentialRename(
  provider: SettingsProvider,
  credentials: readonly Credential[],
): RenameWrite {
  const renaming = useMutation(actMutation(ACT_KIND.SUBSCRIPTION_RENAME));
  const plan = keepsPlan(provider) ? HARNESS_PLAN[provider].plan : PROVIDER_KEY_KIND.API_KEY;

  const plans = new Set(
    credentials.flatMap((credential) => ("plan" in credential ? [credential.id] : [])),
  );

  return renameWrite(renaming, {
    ask: (subscriptionId, label) => ({
      provider,
      kind: plans.has(subscriptionId) ? plan : PROVIDER_KEY_KIND.API_KEY,
      subscriptionId,
      label,
    }),
    asked: ({ subscriptionId, label }) => ({ subjectId: subscriptionId, name: label ?? "" }),
    refused: (answer) => "failure" in answer,
  });
}

const STEPS = {
  ADD: "add",
  REPLACE: "replace",
  KEY: "key",
} as const;

type OpenSteps =
  | {
      readonly provider: SettingsProvider;
      readonly steps: typeof STEPS.ADD | typeof STEPS.KEY;
    }
  | {
      readonly provider: SettingsProvider;
      readonly steps: typeof STEPS.REPLACE;
      readonly subscriptionId: string;
    };

type HarnessSteps = OpenSteps extends infer Each
  ? Each extends OpenSteps
    ? Omit<Each, "provider">
    : never
  : never;

function CancelPress({ onCancel }: { onCancel: () => void }): React.JSX.Element {
  return (
    <Button variant={BUTTON_VARIANT.QUIET} onClick={onCancel}>
      {WORDS.CANCEL}
    </Button>
  );
}

function AddKeyPress({
  provider,
  press,
  onOpen,
}: {
  provider: SettingsProvider;
  press: React.RefObject<HTMLButtonElement | null>;
  onOpen: (steps: typeof STEPS.KEY) => void;
}): React.JSX.Element {
  return (
    <Button
      ref={press}
      variant={BUTTON_VARIANT.OUTLINE}
      icon={<PlusIcon />}
      label={`${WORDS.ADD_KEY} to ${HARNESS[provider].name}`}
      onClick={() => onOpen(STEPS.KEY)}
    >
      {WORDS.ADD_KEY}
    </Button>
  );
}

function AddPress({
  provider,
  press,
  onOpen,
}: {
  provider: PlanProvider;
  press: React.RefObject<HTMLButtonElement | null>;
  onOpen: (steps: typeof STEPS.ADD | typeof STEPS.KEY) => void;
}): React.JSX.Element {
  const harness = HARNESS[provider];
  const { planName } = HARNESS_PLAN[provider];
  const menu = useMenu(true);

  return (
    <>
      <Button
        ref={press}
        variant={BUTTON_VARIANT.OUTLINE}
        icon={<PlusIcon />}
        label={`${WORDS.ADD} to ${harness.name}`}
        {...menu.trigger()}
      >
        {WORDS.ADD}
      </Button>
      {menu.drawn === undefined ? null : (
        <ActionMenu
          label={`${WORDS.ADD} to ${harness.name}`}
          menu={menu.drawn}
          groups={[
            [
              { label: planName, onSelect: () => onOpen(STEPS.ADD) },
              { label: WORDS.API_KEY, onSelect: () => onOpen(STEPS.KEY) },
            ],
          ]}
          replayUnmasked
          onClose={menu.close}
        />
      )}
    </>
  );
}

function planFixWords(provider: PlanProvider, plan: SubscriptionKeySummary): string {
  switch (provider) {
    case PROVIDER_KEY_PROVIDER.ANTHROPIC:
      return WORDS.REPLACE_TOKEN;
    case PROVIDER_KEY_PROVIDER.OPENAI:
      return signInFix(plan);
    case PROVIDER_KEY_PROVIDER.GOOGLE:
      return WORDS.RECONNECT;
  }
}

interface PlanActs {
  readonly refreshed: boolean;
  readonly renamed: boolean;
  readonly replace: string | undefined;
  readonly chatGpt: boolean;
}

const PLAN_ACTS = {
  [PROVIDER_KEY_PROVIDER.ANTHROPIC]: {
    refreshed: true,
    renamed: true,
    replace: WORDS.REPLACE_TOKEN,
    chatGpt: false,
  },
  [PROVIDER_KEY_PROVIDER.OPENAI]: {
    refreshed: true,
    renamed: false,
    replace: undefined,
    chatGpt: true,
  },
  [PROVIDER_KEY_PROVIDER.GOOGLE]: {
    refreshed: false,
    renamed: true,
    replace: WORDS.RECONNECT,
    chatGpt: false,
  },
} as const satisfies Record<PlanProvider, PlanActs>;

function PlanFix({
  provider,
  plan,
  onOpen,
}: {
  provider: PlanProvider;
  plan: SubscriptionKeySummary;
  onOpen: () => void;
}): React.JSX.Element | null {
  if (standing(plan)) return null;

  return (
    <Button variant={BUTTON_VARIANT.OUTLINE} onClick={onOpen}>
      {planFixWords(provider, plan)}
    </Button>
  );
}

function PlanSteps({
  provider,
  placement,
  held,
  onDone,
}: {
  provider: PlanProvider;
  placement: PlanPlacement;
  held: boolean;
  onDone: () => void;
}): React.JSX.Element {
  switch (provider) {
    case PROVIDER_KEY_PROVIDER.ANTHROPIC:
      return (
        <CredentialPasteSteps
          kind={setupTokenPaste(placement)}
          held={held}
          onKept={onDone}
          onEscape={onDone}
        />
      );
    case PROVIDER_KEY_PROVIDER.OPENAI:
      return <ChatGptDeviceLogin add onConnected={onDone} />;
    case PROVIDER_KEY_PROVIDER.GOOGLE:
      return <GeminiPlanLogin landing={placement} onDone={onDone} />;
  }
}

function renameIn(rename: InlineRename, onClose: () => void): void {
  onClose();
  rename.begin();
}

function PlanRow({
  provider,
  plan,
  name,
  open,
  onOpen,
  onClose,
  renames,
  onUnconfirmed,
  alignWith,
}: {
  provider: PlanProvider;
  plan: AppSending<SubscriptionKeySummary>;
  name: string;
  alignWith: readonly UsageMeterRow[];
  open: typeof STEPS.REPLACE | undefined;
  onOpen: (steps: typeof STEPS.REPLACE) => void;
  onClose: () => void;
  renames: RenameWrite;
  onUnconfirmed: (unconfirmed: boolean) => void;
}): React.JSX.Element {
  const harness = HARNESS[provider];
  const acts = PLAN_ACTS[provider];
  const removal = usePlanRemoval(provider, plan, onUnconfirmed);
  const door = useRef<HTMLButtonElement | null>(null);
  const line = planLine(provider, plan, Date.now());
  const offer = useResetCreditOffer(acts.chatGpt ? plan : undefined);
  const rename = useInlineRename(plan.id, renames);
  const openLink = useOpenLink();
  const refresh = useMutation(actMutation(ACT_KIND.PROVIDER_KEYS_REFRESH_USAGE));
  const working = useWorkingToast();

  const refreshUsage = () => {
    const settle = working(WORDS.REFRESHING_USAGE);

    void refresh.mutateAsync({ subscriptionId: plan.id }).then(
      (answer) => settle(refreshOutcome(refreshedIn(answer, plan), answer)),
      (cause: unknown) => settle(refreshOutcome(false, cause)),
    );
  };

  const own = [
    ...(acts.refreshed
      ? [{ label: WORDS.REFRESH_USAGE, disabled: refresh.isPending, onSelect: refreshUsage }]
      : []),
    ...(acts.renamed ? [{ label: WORDS.RENAME, onSelect: () => renameIn(rename, onClose) }] : []),
    ...(acts.replace === undefined
      ? []
      : [{ label: acts.replace, onSelect: () => onOpen(STEPS.REPLACE) }]),
    ...(acts.chatGpt
      ? [{ label: WORDS.MANAGE_USAGE, onSelect: () => openLink(CHATGPT_USAGE_URL) }]
      : []),
  ];

  return (
    <>
      <SettingsRow
        leading={harness.rowMark}
        label={
          <RenamableName
            value={rename.asked ?? name}
            label={WORDS.PLAN_NAME}
            editing={rename.editing}
            onBegin={
              acts.renamed && plan.sending !== true ? () => renameIn(rename, onClose) : undefined
            }
            maxLength={SUBSCRIPTION_LABEL_MAX_CHARS}
            onEnd={({ value }) => rename.end(value === name ? undefined : value)}
          />
        }
        description={
          <>
            {line.words === undefined ? null : <State ok={line.ok}>{line.words}</State>}
            {line.usage !== undefined ? (
              <SettingsRowUsage
                rows={line.usage.rows}
                heard={line.usage.updated}
                alignWith={alignWith}
              />
            ) : line.meter === undefined ? null : (
              <SettingsRowMeter value={line.meter.value} tone={line.meter.tone} />
            )}
            {offer === undefined ? null : (
              <SettingsRowAction>
                <Tooltip label={offer.words} card={<ResetCreditCard plan={plan} />}>
                  <Button
                    variant={BUTTON_VARIANT.OUTLINE}
                    size={BUTTON_SIZE.COMPACT}
                    busy={offer.busy}
                    busyLabel={WORDS.USING_RESET}
                    label={`${offer.words} on ${name}`}
                    onClick={offer.use}
                  >
                    {offer.words}
                  </Button>
                </Tooltip>
              </SettingsRowAction>
            )}
          </>
        }
        controls={SETTINGS_ROW_CONTROLS.BESIDE_UNTIL_NARROW}
        end={
          plan.sending === true
            ? undefined
            : () => (
                <CredentialMenu
                  thing={name}
                  door={door}
                  groups={[
                    ...(own.length === 0 ? [] : [own]),
                    [{ label: WORDS.DISCONNECT, danger: true, onSelect: removal.ask }],
                  ]}
                />
              )
        }
        below={
          open === STEPS.REPLACE
            ? () => (
                <PlanSteps
                  provider={provider}
                  placement={{ subscriptionId: plan.id }}
                  held
                  onDone={onClose}
                />
              )
            : undefined
        }
      >
        {() =>
          open === STEPS.REPLACE ? (
            <CancelPress onCancel={onClose} />
          ) : (
            <PlanFix provider={provider} plan={plan} onOpen={() => onOpen(STEPS.REPLACE)} />
          )
        }
      </SettingsRow>
      <RemovalQuestion confirm={removal} question={PLAN_DISCONNECT[provider]} />
      {offer?.dialog}
    </>
  );
}

function KeyRow({
  provider,
  apiKey,
  open,
  onOpen,
  onClose,
  renames,
}: {
  provider: SettingsProvider;
  apiKey: AppSending<ProviderKeySummary>;
  open: typeof STEPS.REPLACE | undefined;
  onOpen: (steps: typeof STEPS.REPLACE) => void;
  onClose: () => void;
  renames: RenameWrite;
}): React.JSX.Element {
  const harness = HARNESS[provider];
  const removal = useKeyRemoval(provider, apiKey);
  const door = useRef<HTMLButtonElement | null>(null);
  const name = apiKeyName(apiKey);
  const words = keyLineWords(provider, apiKey, Date.now());
  const named = apiKey.id !== undefined && apiKey.sending !== true;
  const rename = useInlineRename(apiKey.id, renames);
  const wasOpen = useRef(open);
  useEffect(() => {
    const was = wasOpen.current;
    wasOpen.current = open;

    if (was !== STEPS.REPLACE || open !== undefined) return;
    const lost = document.activeElement === null || document.activeElement === document.body;

    if (lost) door.current?.focus();
  }, [open]);

  return (
    <>
      <SettingsRow
        leading={harness.rowMark}
        label={
          <RenamableName
            value={rename.asked ?? name}
            label={WORDS.KEY_NAME}
            editing={rename.editing}
            onBegin={named ? () => renameIn(rename, onClose) : undefined}
            maxLength={SUBSCRIPTION_LABEL_MAX_CHARS}
            onEnd={({ value }) => rename.end(value === name ? undefined : value)}
          />
        }
        description={
          words === undefined ? undefined : <State ok={keyStanding(apiKey.status)}>{words}</State>
        }
        controls={SETTINGS_ROW_CONTROLS.BESIDE_UNTIL_NARROW}
        end={
          apiKey.sending === true
            ? undefined
            : () => (
                <CredentialMenu
                  thing={name}
                  door={door}
                  groups={[
                    [
                      ...(named
                        ? [{ label: WORDS.RENAME, onSelect: () => renameIn(rename, onClose) }]
                        : []),
                      { label: WORDS.REPLACE_KEY, onSelect: () => onOpen(STEPS.REPLACE) },
                    ],
                    [
                      {
                        label: WORDS.DELETE_KEY,
                        icon: <GLYPH.DELETE />,
                        danger: true,
                        onSelect: removal.ask,
                      },
                    ],
                  ]}
                />
              )
        }
        below={
          open === STEPS.REPLACE
            ? () => (
                <CredentialPasteSteps
                  kind={keyPaste(provider, apiKey.id)}
                  held
                  onKept={onClose}
                  onEscape={onClose}
                />
              )
            : undefined
        }
      >
        {() =>
          open === STEPS.REPLACE ? (
            <CancelPress onCancel={onClose} />
          ) : keyStanding(apiKey.status) ? null : (
            <Button variant={BUTTON_VARIANT.OUTLINE} onClick={() => onOpen(STEPS.REPLACE)}>
              {WORDS.REPLACE_KEY}
            </Button>
          )
        }
      </SettingsRow>
      <RemovalQuestion confirm={removal} question={keyRemovalQuestion(provider)} />
    </>
  );
}

function HarnessCredentials({
  provider,
  answer,
  open,
  onOpen,
  onClose,
  aligned,
}: {
  provider: SettingsProvider;
  answer: AppProviderKeyList;
  aligned: PageAlignment;
  open: HarnessSteps | undefined;
  onOpen: (steps: HarnessSteps) => void;
  onClose: () => void;
}): React.JSX.Element {
  const harness = HARNESS[provider];
  const plans = plansOf(answer, provider);
  const keys = keysOf(answer, provider);
  const credentials = credentialsOf(plans, keys);
  const order = useCredentialOrder(provider, credentials);
  const renames = useCredentialRename(provider, credentials);
  const sending = [...plans, ...keys].some((each) => each.sending === true);
  const drag = useRowDrag(sending ? undefined : order.move, { handle: SETTINGS_ORDER_HANDLE });
  const [unconfirmed, setUnconfirmed] = useState(false);
  const addPress = useRef<HTMLButtonElement | null>(null);
  const handBack = useRef<typeof STEPS.ADD | typeof STEPS.KEY | undefined>(undefined);
  const names = planNamesOf(provider, plans);
  const planProvider = keepsPlan(provider) ? provider : undefined;
  const machineFirst = MACHINE_SIGN_IN_FIRST[provider];
  const adding = open?.steps === STEPS.ADD || open?.steps === STEPS.KEY ? open.steps : undefined;

  useEffect(() => {
    const back = handBack.current;

    if (open !== undefined || back === undefined) return;
    const lost = document.activeElement === null || document.activeElement === document.body;

    if (lost) addPress.current?.focus();
  }, [open, plans.length, keys.length]);

  const close = (steps: typeof STEPS.ADD | typeof STEPS.KEY) => () => {
    handBack.current = steps;
    onClose();
  };

  const openSteps = (steps: typeof STEPS.ADD | typeof STEPS.KEY) => {
    handBack.current = undefined;

    if (steps === STEPS.ADD) setUnconfirmed(false);
    onOpen({ steps });
  };

  return (
    <SettingsSection anchor={harness.anchor}>
      <SettingsRow
        leading={
          <SettingsRowMark>
            <HarnessMark provider={harness.mark} />
          </SettingsRowMark>
        }
        label={harness.name}
        controls={SETTINGS_ROW_CONTROLS.BESIDE_UNTIL_NARROW}
        below={
          adding === STEPS.ADD && planProvider !== undefined
            ? () => (
                <PlanSteps
                  provider={planProvider}
                  placement={ADD_PLAN}
                  held={false}
                  onDone={close(STEPS.ADD)}
                />
              )
            : adding === STEPS.KEY
              ? () => (
                  <CredentialPasteSteps
                    kind={keyPaste(provider)}
                    held={false}
                    onKept={close(STEPS.KEY)}
                    onEscape={close(STEPS.KEY)}
                  />
                )
              : unconfirmed
                ? () => (
                    <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
                      {WORDS.REVOCATION_UNCONFIRMED}
                    </Text>
                  )
                : undefined
        }
      >
        {() =>
          adding !== undefined ? (
            <CancelPress onCancel={close(adding)} />
          ) : planProvider === undefined ? (
            <AddKeyPress provider={provider} press={addPress} onOpen={openSteps} />
          ) : (
            <AddPress provider={planProvider} press={addPress} onOpen={openSteps} />
          )
        }
      </SettingsRow>
      {order.ordered.length === 0 ? null : (
        <SettingsOrderedRows
          label={harness.name}
          onPointerDown={drag}
          gutter={aligned.gutter}
          rows={order.ordered.map((credential) => {
            const rowOpen =
              open !== undefined &&
              "subscriptionId" in open &&
              open.subscriptionId === credential.id
                ? open.steps
                : undefined;

            const onRowOpen = (steps: typeof STEPS.REPLACE) =>
              onOpen({ steps, subscriptionId: credential.id });

            return {
              key: credential.id,
              row:
                "key" in credential ? (
                  <KeyRow
                    provider={provider}
                    apiKey={credential.key}
                    open={rowOpen}
                    onOpen={onRowOpen}
                    onClose={onClose}
                    renames={renames}
                  />
                ) : planProvider === undefined ? null : (
                  <PlanRow
                    provider={planProvider}
                    plan={credential.plan}
                    name={names.get(credential.id) ?? HARNESS_PLAN[planProvider].planName}
                    open={rowOpen}
                    onOpen={onRowOpen}
                    onClose={onClose}
                    renames={renames}
                    onUnconfirmed={setUnconfirmed}
                    alignWith={aligned.meters}
                  />
                ),
            };
          })}
        />
      )}
      {machineFirst === undefined ? null : <SettingsLine>{machineFirst}</SettingsLine>}
      {order.refused === undefined ? null : (
        <SettingsLine>
          <State ok={false}>{order.refused}</State>
        </SettingsLine>
      )}
      {renames.refused ? (
        <SettingsLine>
          <State ok={false}>{WORDS.RENAME_FAILED}</State>
        </SettingsLine>
      ) : null}
    </SettingsSection>
  );
}

type UseCredentialsResult = {
  answer: ProviderKeysAnswer | undefined;
  readFailed: boolean;
  readError: unknown;
  retry: () => void;
};

function useCredentials({
  signedIn,
  harnesses,
  onKeys,
  onConnected,
}: {
  signedIn: boolean;
  harnesses: readonly SettingsProvider[];
  onKeys?: ((keys: readonly ProviderKeySummary[]) => void) | undefined;
  onConnected?: ((connected: boolean) => void) | undefined;
}): UseCredentialsResult {
  const accountId = signedInAccountId(useAppStateSlice(selectAccount));
  const keys = useQuery(providerKeysQuery(signedIn ? accountId : undefined));
  const retryKeys = useMutation(providerKeysRetryMutation());
  const answer = keys.data;
  const readFailed = keys.isError;

  useEffect(() => {
    if (onKeys !== undefined && (answer !== undefined || readFailed)) onKeys(answer?.keys ?? []);
  }, [answer, readFailed, onKeys]);

  useEffect(() => {
    if (answer === undefined || onConnected === undefined) return;
    onConnected(harnesses.some((provider) => harnessReady(answer, provider)));
  }, [answer, onConnected, harnesses]);

  return { answer, readFailed, readError: keys.error, retry: () => retryKeys.mutate() };
}

interface PageAlignment {
  readonly gutter: boolean;
  readonly meters: readonly UsageMeterRow[];
}

function pageAlignment(
  answer: ProviderKeysAnswer,
  harnesses: readonly SettingsProvider[],
  now: number,
): PageAlignment {
  return {
    gutter: harnesses.some(
      (provider) => plansOf(answer, provider).length + keysOf(answer, provider).length > 1,
    ),
    meters: (answer.subscriptions ?? []).flatMap((plan) => planUsageMeters(plan, now)?.rows ?? []),
  };
}

function CredentialLists({
  signedIn,
  gap,
  onKeys,
  onConnected,
}: {
  signedIn: boolean;
  gap: Gap;
  onKeys?: ((keys: readonly ProviderKeySummary[]) => void) | undefined;
  onConnected?: ((connected: boolean) => void) | undefined;
}): React.JSX.Element {
  const cursorOn = useQuery({ ...appStateQuery, select: selectExperiment(EXPERIMENT.CURSOR) });

  const geminiOn = useQuery({
    ...appStateQuery,
    select: selectExperimentInAnyWorkspace(EXPERIMENT.GEMINI),
  });

  const harnesses = useMemo(
    () => harnessesDrawn({ cursor: cursorOn.data === true, gemini: geminiOn.data === true }),
    [cursorOn.data, geminiOn.data],
  );

  const { answer, readFailed, readError, retry } = useCredentials({
    signedIn,
    harnesses,
    onKeys,
    onConnected,
  });

  const [open, setOpen] = useState<OpenSteps | undefined>(undefined);
  const geminiShown = signedIn && geminiOn.data === true;

  useEffect(() => {
    if (!geminiShown && open?.provider === PROVIDER_KEY_PROVIDER.GOOGLE) setOpen(undefined);
  }, [geminiShown, open?.provider]);

  if (!signedIn) {
    return (
      <SettingsSection>
        <SettingsLine>{WORDS.SIGNED_OUT}</SettingsLine>
      </SettingsSection>
    );
  }

  if (answer === undefined) {
    return readFailed ? (
      <SettingsSection>
        <ReadFailed
          line={WORDS.READ_FAILED}
          surface={FAILURE_SURFACE.AGENT_KEYS_READ}
          error={readError}
          onRetry={retry}
        />
      </SettingsSection>
    ) : (
      <SettingsSectionsSkeleton
        label={readingWords("your keys")}
        sections={harnesses.map(() => ({
          headed: false,
          rows: Array.from({ length: SECTION_ROWS }, () => CREDENTIAL_ROW_SKELETON),
        }))}
      />
    );
  }

  const aligned = pageAlignment(answer, harnesses, Date.now());

  return (
    <ReplayMask>
      <Stack gap={gap}>
        {harnesses.map((provider) => (
          <HarnessCredentials
            key={provider}
            provider={provider}
            answer={answer}
            open={open?.provider === provider ? open : undefined}
            onOpen={(steps) => setOpen({ ...steps, provider })}
            onClose={() => setOpen(undefined)}
            aligned={aligned}
          />
        ))}
      </Stack>
    </ReplayMask>
  );
}

export function AgentAuthSection({
  signedIn,
  onKeys,
}: {
  signedIn: boolean;
  onKeys: (keys: readonly ProviderKeySummary[]) => void;
}): React.JSX.Element {
  return <CredentialLists signedIn={signedIn} gap={GAP.PAGE} onKeys={onKeys} />;
}

export function AgentConnectSection({
  onConnected,
}: {
  onConnected: (connected: boolean) => void;
}): React.JSX.Element {
  return <CredentialLists signedIn gap={GAP.SECTION} onConnected={onConnected} />;
}
