import {
  apiKeyDetail,
  CREDENTIAL_WORDS,
  type CredentialProvider,
  credentialsLine,
  HARNESS_INFO,
  HARNESS_PLAN,
  HARNESSES_DRAWN,
  type HarnessInfo,
  harnessReady,
  keepsPlan,
  keyLineWords,
  keyRejectionWords,
  keyRemovalWords,
  keyStanding,
  keysOf,
  PLAN_DISCONNECT_WORDS,
  type PlanProvider,
  pastedKeyRejectionWords,
  planDownWords,
  planFixAddsKey,
  planProblemWords,
  planStopWords,
  plansOf,
  signInFix,
  planStanding as standing,
  tokenRejectionWords,
} from "@repo/features/agent-credentials-model";
import type { ProviderKeySaveParams } from "@repo/features/agent-view";
import { PRODUCT_SURFACE_EVENT } from "@repo/features/analytics";
import { gatewayBaseUrlOf } from "@repo/features/gateway-base-url";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import {
  type PlanUsageMeters,
  type PlanUsageRow,
  planUsageMeters,
} from "@repo/features/plan-usage-model";
import {
  type AvailableConnection,
  apiKeyName,
  CREDENTIAL_SAVE_KIND,
  type CredentialSaveKind,
  GATEWAY_BASE_URL_MAX_CHARS,
  KEY_REJECTION_STAGE,
  type KeyRejectionStage,
  type PastedKeyKind,
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_SCOPE,
  PROVIDER_KEY_STATUS,
  type ProviderKeyRejection,
  type ProviderKeySummary,
  type ProviderKeysAnswer,
  planNamesOf,
  readsPlanUsage,
  SUBSCRIPTION_LABEL_MAX_CHARS,
  type SubscriptionKeySummary,
  stopsAtUsage,
  takesGatewayBaseUrl,
  validatePastedKey,
} from "@repo/features/provider-key-wire";
import { readFailed } from "@repo/features/read-failed";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { loadingWords } from "@repo/features/words";
import { managesWorkspace } from "@repo/features/workspace-role";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppProviderKeyList, AppSending } from "@repo/host/app-state";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { searchAnchorProps } from "@repo/settings/settings-anchors";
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
  ConnectForm,
  CopyField,
  type DialogConfirm,
  type DialogQuestion,
  FormField,
  GAP,
  type Gap,
  MARK_PROVIDER,
  MoreButton,
  moreLabel,
  OutsideLink,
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
  SettingsConnectedMark,
  SettingsLine,
  SettingsOrderedRows,
  SettingsRow,
  SettingsRowAction,
  SettingsRowMark,
  SettingsRowMeter,
  type SettingsRowSkeletonLayout,
  SettingsRowStateLine,
  SettingsSection,
  SettingsSectionsSkeleton,
  Stack,
  TEXT_FIELD_AUTO_COMPLETE,
  TEXT_FIELD_TYPE,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TextButton,
  TextField,
  Tooltip,
  useMenu,
  useMinute,
} from "@repo/ui";
import type { ConfirmSurroundings } from "@repo/ui/confirm-state";
import { GLYPH, PlusIcon } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { type InlineRename, type RenameWrite, useInlineRename } from "@repo/ui/use-inline-rename";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { useMutation } from "@tanstack/react-query";
import { Option } from "effect";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { usePreferencesWorkspace, useProviderKeys } from "../account-choices.js";
import { actMutation } from "../act-mutations.js";
import { appPlatform } from "../app-platform.js";
import { ANSWER_ACCEPTED, useConfirmAtOnce } from "../confirm-act.js";
import { copyThroughShell } from "../copy-feedback.js";
import { ActionMenu, type MenuAction, type MenuEntry } from "../desktop/action-menu.js";
import { useRowDrag } from "../desktop/use-row-drag.js";
import { refusalCause, refusedShown } from "../failure-report.js";
import { HarnessMark } from "../harness-mark.js";
import { renameWrite } from "../rename-write.js";
import { ResetCreditCard, useResetCreditOffer } from "../reset-credit.js";
import { useOpenLink } from "../tasks/use-open-link.js";
import { useWorkingToast } from "../toast.js";
import { SettingsRowUsage, SettingsRowUsageSkeleton } from "../usage-meters.js";
import { useAnnounceShown } from "../use-announce-shown.js";
import { selectWorkspaces, useAppStateSlice } from "../use-app-state.js";
import {
  AddConnection,
  ConnectionMark,
  type CopyConnections,
  connectionOrigin,
  useCopyConnections,
} from "./carry-over-connections.js";
import { ChatGptDeviceLogin } from "./chatgpt-device-login.js";
import { ClaudeLogin } from "./claude-login.js";
import { GeminiPlanLogin } from "./gemini-plan-login.js";
import { rejectedWith, useRefusalToast } from "./instant-writes.js";
import { KeysWorkspaceProvider, useKeysWorkspace } from "./keys-workspace.js";
import { ReadFailed } from "./marks.js";
import { useStopAt } from "./plan-stop-at.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";
import { usageRefreshAnswered, usageRefreshFailed } from "./usage-refresh-outcome.js";

const CHATGPT_USAGE_URL = "https://chatgpt.com/settings/usage";

type SettingsProvider = CredentialProvider;

interface Harness extends HarnessInfo {
  readonly rowMark: React.JSX.Element;
  readonly createKeyIn: string;
  readonly anchor: string;
}

const HARNESS = {
  [PROVIDER_KEY_PROVIDER.ANTHROPIC]: {
    ...HARNESS_INFO[PROVIDER_KEY_PROVIDER.ANTHROPIC],
    createKeyIn: "Create a key in the ",
    rowMark: <ProviderMark provider={MARK_PROVIDER.CLAUDE} size={PROVIDER_MARK_SIZE.ROW} />,
    anchor: SETTINGS_SECTION.CLAUDE,
  },
  [PROVIDER_KEY_PROVIDER.OPENAI]: {
    ...HARNESS_INFO[PROVIDER_KEY_PROVIDER.OPENAI],
    createKeyIn: "Create a key in the ",
    rowMark: (
      <SettingsRowMark>
        <HarnessMark provider={MODEL_PROVIDER.OPENAI} />
      </SettingsRowMark>
    ),
    anchor: SETTINGS_SECTION.CODEX,
  },
  [PROVIDER_KEY_PROVIDER.CURSOR]: {
    ...HARNESS_INFO[PROVIDER_KEY_PROVIDER.CURSOR],
    createKeyIn: "Create a key in ",
    rowMark: (
      <SettingsRowMark>
        <HarnessMark provider={MODEL_PROVIDER.CURSOR} />
      </SettingsRowMark>
    ),
    anchor: SETTINGS_SECTION.CURSOR,
  },
  [PROVIDER_KEY_PROVIDER.GOOGLE]: {
    ...HARNESS_INFO[PROVIDER_KEY_PROVIDER.GOOGLE],
    createKeyIn: "Create a key in ",
    rowMark: (
      <SettingsRowMark>
        <HarnessMark provider={MODEL_PROVIDER.GOOGLE} />
      </SettingsRowMark>
    ),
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

interface PlanLine {
  readonly words?: string;
  readonly ok: boolean;
  readonly usage?: PlanUsageMeters;
  readonly meter?: { readonly value: number; readonly tone: ProgressTone };
}

function usageNeverRead(plan: SubscriptionKeySummary): boolean {
  return (
    plan.usageHeardAt === undefined &&
    plan.status !== PROVIDER_KEY_STATUS.LIMIT_REACHED &&
    standing(plan)
  );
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

  if (standing(plan)) {
    const words = planStopWords(plan, now);

    return {
      ok: true,
      ...(words === undefined ? undefined : { words }),
      ...(usage === undefined ? undefined : { usage }),
    };
  }

  return { words: planDownWords(provider, plan), ok: false };
}

function State({
  ok,
  block = false,
  subject,
  children,
}: {
  ok: boolean;
  block?: boolean;
  subject?: string | undefined;
  children: string;
}): React.JSX.Element {
  useAnnounceShown(ANNOUNCE.ALERT, ok ? "" : children);

  return (
    <SettingsRowStateLine
      state={ok ? SETTINGS_ROW_STATE.PLAIN : SETTINGS_ROW_STATE.ATTENTION}
      block={block}
    >
      {subject === undefined ? null : <ReplayPrivate>{`${subject} · `}</ReplayPrivate>}
      {children}
    </SettingsRowStateLine>
  );
}

function RemovalQuestion({
  confirm,
  question,
}: {
  confirm: DialogConfirm;
  question: Omit<DialogQuestion, "loss">;
}): React.JSX.Element {
  return (
    <ConfirmDialog
      open
      confirm={confirm}
      question={{ ...question, loss: CONFIRM_LOSS.IRREVERSIBLE }}
    />
  );
}

function CredentialMenu({
  thing,
  groups,
  door,
}: {
  thing: string;
  groups: readonly (readonly MenuEntry[])[];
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
          onClose={menu.close}
        />
      )}
    </>
  );
}

const KEY_SAVE_FAILURE_REASON = {
  SAVE_FAILED: "save_failed",
  INVALID_BASE_URL: "invalid_base_url",
} as const;

interface PastedRejection {
  readonly words: string;
  readonly stage: KeyRejectionStage;
  readonly reason: string;
}

interface PastedSecret {
  readonly pasted: string;
  readonly rejection: PastedRejection | undefined;
  readonly checking: boolean;
  readonly change: (value: string) => void;
  readonly save: () => void;
  readonly paste: (value: string) => void;
}

function usePastedSecret({
  provider,
  keyKind,
  credentialKind,
  throughGateway,
  payload,
  failed,
  refused,
  onKept,
}: {
  provider: SettingsProvider;
  keyKind: PastedKeyKind;
  credentialKind: CredentialSaveKind;
  throughGateway: boolean;
  payload: (key: string) => SavePayload;
  failed: string;
  refused: (rejection: ProviderKeyRejection) => string;
  onKept: () => void;
}): PastedSecret {
  const { mutateAsync: sendProviderKeysSave } = useMutation(
    actMutation(ACT_KIND.PROVIDER_KEYS_SAVE),
  );

  const workspaceId = useKeysWorkspace();

  const [pasted, setPasted] = useState("");
  const [rejection, setRejection] = useState<PastedRejection | undefined>(undefined);
  const [checking, setChecking] = useState(false);
  const drawn = useRef(true);

  const refusalToast = useRefusalToast(FAILURE_SURFACE.AGENT_KEY_SAVE, {
    provider,
    credentialKind,
  });

  useEffect(() => {
    drawn.current = true;

    return () => {
      drawn.current = false;
    };
  }, []);

  const refuse = (words: string, stage: KeyRejectionStage, reason: string) => {
    if (!drawn.current) {
      refusalToast(rejectedWith(words), {
        provider,
        credentialKind,
        rejectionStage: stage,
        rejectionReason: reason,
      });

      return;
    }

    setChecking(false);
    setRejection({ words, stage, reason });
  };

  const save = (value = pasted) => {
    const trimmed = value.trim();

    if (checking || trimmed === "") return;

    const checked = validatePastedKey(trimmed, { provider, kind: keyKind, throughGateway });

    if (!checked.ok) {
      appPlatform().recordSurfaceEvent(PRODUCT_SURFACE_EVENT.PROVIDER_KEY_CLIENT_REJECT, {
        provider,
        credential_kind: credentialKind,
        rejection_stage: KEY_REJECTION_STAGE.CLIENT_FORMAT_CHECK,
        rejection_reason: checked.reason,
      });
      setRejection({
        words: pastedKeyRejectionWords({ provider, kind: keyKind }, checked),
        stage: KEY_REJECTION_STAGE.CLIENT_FORMAT_CHECK,
        reason: checked.reason,
      });

      return;
    }

    setPasted(checked.key);
    setRejection(undefined);
    setChecking(true);
    void sendProviderKeysSave({ ...payload(checked.key), workspaceId }).then(
      (answer) => {
        if ("failure" in answer) {
          refuse(failed, KEY_REJECTION_STAGE.SERVER, KEY_SAVE_FAILURE_REASON.SAVE_FAILED);
        } else if (answer.rejected !== undefined) {
          refuse(refused(answer.rejected), KEY_REJECTION_STAGE.SERVER, answer.rejected);
        } else if (drawn.current) {
          onKept();
        }
      },
      () => refuse(failed, KEY_REJECTION_STAGE.SERVER, KEY_SAVE_FAILURE_REASON.SAVE_FAILED),
    );
  };

  return {
    pasted,
    rejection,
    checking,
    change: (value) => {
      setPasted(value);
      setRejection(undefined);
    },
    save: () => save(),
    paste: (value) => save(value),
  };
}

function Caption({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
      {children}
    </Text>
  );
}

function SetupTokenLead(): React.JSX.Element {
  return (
    <>
      <Caption>{WORDS.RUN_THEN_PASTE}</Caption>
      <CopyField
        label={WORDS.SETUP_TOKEN_COMMAND_LABEL}
        value={WORDS.SETUP_TOKEN_COMMAND}
        what={WORDS.COMMAND}
        copy={copyThroughShell}
        width={COPY_FIELD_WIDTH.FULL}
        prompt={COPY_FIELD_PROMPT.SHELL}
      />
    </>
  );
}

function KeyLead({ provider }: { provider: SettingsProvider }): React.JSX.Element {
  const openLink = useOpenLink();
  const { keyUrl, keySite, createKeyIn } = HARNESS[provider];

  return (
    <Caption>
      {createKeyIn}
      <OutsideLink href={keyUrl} open={openLink}>
        {keySite}
      </OutsideLink>
    </Caption>
  );
}

type SavePayload = Omit<ProviderKeySaveParams, "workspaceId">;

interface PasteKind {
  readonly provider: SettingsProvider;
  readonly keyKind: PastedKeyKind;
  readonly credentialKind: CredentialSaveKind;
  readonly lead: React.JSX.Element | undefined;
  readonly label: string;
  readonly description?: string;
  readonly payload: (key: string, baseUrl?: string | null) => SavePayload;
  readonly failed: string;
  readonly refused: (rejection: ProviderKeyRejection) => string;
  readonly gateway?: { readonly saved: string | undefined; readonly required: boolean };
}

type PlanPlacement = { readonly subscriptionId: string } | { readonly add: true };

const ADD_PLAN: PlanPlacement = { add: true };

function setupTokenPaste(placement: PlanPlacement): PasteKind {
  return {
    provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
    keyKind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
    credentialKind: CREDENTIAL_SAVE_KIND.SETUP_TOKEN,
    lead: <SetupTokenLead />,
    label: WORDS.TOKEN,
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

function keyPaste(provider: SettingsProvider, replacing?: ProviderKeySummary): PasteKind {
  return {
    provider,
    keyKind: PROVIDER_KEY_KIND.API_KEY,
    credentialKind: CREDENTIAL_SAVE_KIND.API_KEY,
    lead: <KeyLead provider={provider} />,
    label: WORDS.KEY,
    ...(provider === PROVIDER_KEY_PROVIDER.ANTHROPIC
      ? { description: WORDS.ANTHROPIC_KEY_CHECK }
      : undefined),
    payload: (key, baseUrl) => ({
      provider,
      key,
      ...(replacing?.id === undefined ? undefined : { subscriptionId: replacing.id }),
      ...(baseUrl === undefined ? undefined : { baseUrl }),
    }),
    failed: WORDS.SAVE_KEY_FAILED,
    refused: (rejection) => keyRejectionWords(provider, rejection),
    ...(replacing !== undefined && takesGatewayBaseUrl(provider, PROVIDER_KEY_KIND.API_KEY)
      ? { gateway: { saved: replacing.baseUrl, required: false } }
      : undefined),
  };
}

function workspaceKeyPaste(provider: SettingsProvider, replacing?: ProviderKeySummary): PasteKind {
  const paste = keyPaste(provider, replacing);
  const endpoint = takesEndpoint(provider);
  const shownBaseUrl = replacing === undefined ? undefined : (replacing.baseUrl ?? null);

  return {
    ...paste,
    payload: (key, baseUrl) => ({
      ...paste.payload(key, baseUrl === undefined && endpoint ? shownBaseUrl : baseUrl),
      scope: PROVIDER_KEY_SCOPE.WORKSPACE,
    }),
    ...(endpoint ? { gateway: { saved: replacing?.baseUrl, required: false } } : undefined),
  };
}

function endpointPaste(provider: SettingsProvider): PasteKind {
  return {
    ...keyPaste(provider),
    lead: undefined,
    label: WORDS.AUTH_TOKEN,
    gateway: { saved: undefined, required: true },
  };
}

function takesEndpoint(provider: SettingsProvider): boolean {
  return takesGatewayBaseUrl(provider, PROVIDER_KEY_KIND.API_KEY);
}

const GATEWAY_BASE_URL_STATE = {
  UNCHANGED: "unchanged",
  CLEARED: "cleared",
  SET: "set",
  INVALID: "invalid",
} as const;

type GatewayBaseUrlWritten =
  | { readonly state: typeof GATEWAY_BASE_URL_STATE.UNCHANGED }
  | { readonly state: typeof GATEWAY_BASE_URL_STATE.CLEARED }
  | { readonly state: typeof GATEWAY_BASE_URL_STATE.SET; readonly baseUrl: string }
  | { readonly state: typeof GATEWAY_BASE_URL_STATE.INVALID };

function gatewayBaseUrlWritten(written: string, touched: boolean): GatewayBaseUrlWritten {
  if (!touched) return { state: GATEWAY_BASE_URL_STATE.UNCHANGED };

  if (written.trim() === "") return { state: GATEWAY_BASE_URL_STATE.CLEARED };
  const baseUrl = gatewayBaseUrlOf(written);

  return Option.isSome(baseUrl) && baseUrl.value.length <= GATEWAY_BASE_URL_MAX_CHARS
    ? { state: GATEWAY_BASE_URL_STATE.SET, baseUrl: baseUrl.value }
    : { state: GATEWAY_BASE_URL_STATE.INVALID };
}

function sentBaseUrl(written: GatewayBaseUrlWritten): string | null | undefined {
  switch (written.state) {
    case GATEWAY_BASE_URL_STATE.UNCHANGED:
    case GATEWAY_BASE_URL_STATE.INVALID:
      return undefined;
    case GATEWAY_BASE_URL_STATE.CLEARED:
      return null;
    case GATEWAY_BASE_URL_STATE.SET:
      return written.baseUrl;
  }
}

function CredentialConnectForm({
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
  const saved = kind.gateway?.saved;
  const required = kind.gateway?.required === true;
  const [baseUrl, setBaseUrl] = useState(saved ?? "");
  const [touched, setTouched] = useState(required);
  const [baseUrlRefused, setBaseUrlRefused] = useState(false);
  const written = gatewayBaseUrlWritten(baseUrl, touched);
  const throughGateway = required || baseUrl.trim() !== "";
  const missing = required && written.state !== GATEWAY_BASE_URL_STATE.SET;

  const secret = usePastedSecret({
    provider: kind.provider,
    keyKind: kind.keyKind,
    credentialKind: kind.credentialKind,
    throughGateway,
    payload: (key) => kind.payload(key, sentBaseUrl(written)),
    failed: kind.failed,
    refused: kind.refused,
    onKept,
  });

  useEffect(() => {
    if (!required) field.current?.focus();
  }, [required]);

  useEffect(() => {
    if (secret.rejection === undefined) return;
    field.current?.focus();
    field.current?.select();
  }, [secret.rejection]);

  const baseUrlField = (
    <FormField
      labelHidden
      label={required ? WORDS.ENDPOINT_BASE_URL : WORDS.BASE_URL}
      optional={!required}
      error={refusedShown(
        baseUrlRefused ? WORDS.BASE_URL_INVALID : undefined,
        FAILURE_SURFACE.AGENT_KEY_SAVE,
        {
          provider: kind.provider,
          credentialKind: kind.credentialKind,
          rejectionStage: KEY_REJECTION_STAGE.CLIENT_FORMAT_CHECK,
          rejectionReason: KEY_SAVE_FAILURE_REASON.INVALID_BASE_URL,
        },
        refusalCause(KEY_SAVE_FAILURE_REASON.INVALID_BASE_URL),
      )}
    >
      {(control) => (
        <TextField
          field={control}
          type={TEXT_FIELD_TYPE.URL}
          autoComplete={TEXT_FIELD_AUTO_COMPLETE.OFF}
          autoCorrect={false}
          autoFocus={required}
          spellCheck={false}
          placeholder={required ? WORDS.BASE_URL_EXAMPLE : WORDS.BASE_URL_OPTIONAL}
          readOnly={secret.checking}
          value={baseUrl}
          onChange={(value) => {
            setBaseUrl(value);
            setTouched(true);
            setBaseUrlRefused(false);
          }}
          onEscape={onEscape}
        />
      )}
    </FormField>
  );

  return (
    <ConnectForm
      fieldRef={field}
      label={throughGateway ? WORDS.AUTH_TOKEN : kind.label}
      description={throughGateway ? undefined : kind.description}
      saved={held}
      busy={secret.checking}
      busyWords={WORDS.CHECKING}
      error={
        secret.rejection === undefined
          ? undefined
          : refusedShown(
              secret.rejection.words,
              FAILURE_SURFACE.AGENT_KEY_SAVE,
              {
                provider: kind.provider,
                credentialKind: kind.credentialKind,
                rejectionStage: secret.rejection.stage,
                rejectionReason: secret.rejection.reason,
              },
              refusalCause(secret.rejection.reason),
            )
      }
      value={secret.pasted}
      onChange={secret.change}
      preservePastedLines={!throughGateway}
      onSave={(value) => {
        if (written.state === GATEWAY_BASE_URL_STATE.INVALID || missing) {
          setBaseUrlRefused(true);
        } else secret.paste(value);
      }}
      onEscape={onEscape}
    >
      {kind.gateway === undefined ? null : baseUrlField}
      {kind.lead}
    </ConnectForm>
  );
}

function usePlanRemoval(
  provider: PlanProvider,
  plan: SubscriptionKeySummary,
  onUnconfirmed: (unconfirmed: boolean) => void,
  surroundings?: ConfirmSurroundings,
): DialogConfirm {
  const { mutateAsync: sendRemoval, ...removing } = useMutation(
    actMutation(ACT_KIND.PROVIDER_KEYS_REMOVE),
  );

  const refused = PLAN_DISCONNECT_REFUSED[provider];
  const workspaceId = useKeysWorkspace();

  const answered = (answer: NonNullable<typeof removing.data>): ActionResult =>
    "failure" in answer ? refused : ANSWER_ACCEPTED;

  return useConfirmAtOnce(
    {
      send: () => sendRemoval({ provider, kind: plan.kind, subscriptionId: plan.id, workspaceId }),
      failed: () => refused,
    },
    {
      surface: FAILURE_SURFACE.AGENT_KEY_REMOVE,
      answered: (sent) => {
        if (sent === undefined) return refused;

        if (!("failure" in sent)) onUnconfirmed(sent.revocationUnconfirmed === true);

        return answered(sent);
      },
      ...surroundings,
    },
  );
}

function useKeyRemoval(
  provider: SettingsProvider,
  key: ProviderKeySummary,
  surroundings?: ConfirmSurroundings,
  scope?: typeof PROVIDER_KEY_SCOPE.WORKSPACE,
): DialogConfirm {
  const { mutateAsync: sendRemoval, ...removing } = useMutation(
    actMutation(ACT_KIND.PROVIDER_KEYS_REMOVE),
  );

  const keyId = key.id;
  const workspaceId = useKeysWorkspace();

  const answered = (answer: NonNullable<typeof removing.data>): ActionResult =>
    "failure" in answer ? KEY_REMOVE_REFUSED : ANSWER_ACCEPTED;

  return useConfirmAtOnce(
    {
      send: () =>
        sendRemoval({
          provider,
          workspaceId,
          ...(scope === undefined ? undefined : { scope }),
          ...(keyId === undefined ? undefined : { subscriptionId: keyId }),
        }),
      failed: () => KEY_REMOVE_REFUSED,
    },
    {
      surface: FAILURE_SURFACE.AGENT_KEY_REMOVE,
      answered: (sent) => (sent === undefined ? KEY_REMOVE_REFUSED : answered(sent)),
      ...surroundings,
    },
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
  const workspaceId = useKeysWorkspace();
  const sentOrder = reordering.isPending ? reordering.variables.subscriptionIds : undefined;
  const byId = new Map(credentials.map((credential) => [credential.id, credential]));

  const refused = readFailed(reordering) ? WORDS.REORDER_FAILED : undefined;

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
    reordering.mutate({ provider, kind, subscriptionIds: ids, workspaceId });
  };

  return { ordered, move, refused };
}

function useCredentialRename(
  provider: SettingsProvider,
  credentials: readonly Credential[],
): RenameWrite {
  const renaming = useMutation(actMutation(ACT_KIND.SUBSCRIPTION_RENAME));
  const workspaceId = useKeysWorkspace();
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
      workspaceId,
    }),
    asked: ({ subscriptionId, label }) => ({ subjectId: subscriptionId, name: label ?? "" }),
    refused: (answer) => "failure" in answer,
  });
}

const STEPS = {
  ADD: "add",
  REPLACE: "replace",
  KEY: "key",
  ENDPOINT: "endpoint",
} as const;

type AddSteps = typeof STEPS.ADD | typeof STEPS.KEY | typeof STEPS.ENDPOINT;

type OpenSteps =
  | {
      readonly provider: SettingsProvider;
      readonly steps: AddSteps;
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

interface Connectable {
  readonly connection: AvailableConnection;
  readonly name: string;
  readonly detail: string | undefined;
}

function connectableOf(answer: ProviderKeysAnswer, provider: SettingsProvider): Connectable[] {
  const available = (answer.availableConnections ?? []).filter(
    (item) => item.provider === provider,
  );

  const planNames = planNamesOf(
    provider,
    available.filter((item) => item.kind !== PROVIDER_KEY_KIND.API_KEY),
  );

  return available.map((connection) =>
    connection.kind === PROVIDER_KEY_KIND.API_KEY
      ? { connection, name: apiKeyName(connection), detail: apiKeyDetail(connection) }
      : {
          connection,
          name: planNames.get(connection.id) ?? HARNESS[provider].name,
          detail: undefined,
        },
  );
}

function AddPress({
  provider,
  action,
  press,
  connectable,
  copying,
  onOpen,
}: {
  provider: SettingsProvider;
  action: string;
  press: React.RefObject<HTMLButtonElement | null>;
  connectable: readonly Connectable[];
  copying: CopyConnections;
  onOpen: (steps: AddSteps) => void;
}): React.JSX.Element {
  const label = `${WORDS.ADD} to ${HARNESS[provider].name}`;
  const menu = useMenu(true);
  const asksKind = keepsPlan(provider) || takesEndpoint(provider) || connectable.length > 0;

  const setup: MenuEntry[] = [
    ...(keepsPlan(provider)
      ? [{ label: HARNESS_PLAN[provider].planName, onSelect: () => onOpen(STEPS.ADD) }]
      : []),
    { label: WORDS.API_KEY, onSelect: () => onOpen(STEPS.KEY) },
    ...(takesEndpoint(provider)
      ? [{ label: WORDS.CUSTOM_ENDPOINT, onSelect: () => onOpen(STEPS.ENDPOINT) }]
      : []),
  ];

  const carried: MenuEntry[] = connectable.map(({ connection, name }) => ({
    key: connection.id,
    label: name,
    section: "From other workspaces",
    tag: (
      <span className="ms-auto inline-flex">
        <ReplayPrivate>
          <ConnectionMark connection={connection} />
        </ReplayPrivate>
      </span>
    ),
    markWords: connectionOrigin(connection),
    replayMasked: true,
    disabled: copying.copyingFrom !== undefined,
    onSelect: () => copying.copyOne(connection),
  }));

  return (
    <>
      <Button
        ref={press}
        variant={BUTTON_VARIANT.OUTLINE}
        icon={<PlusIcon />}
        label={label}
        busy={connectable.some(({ connection }) => connection.id === copying.copyingId)}
        busyLabel={WORDS.ADDING}
        {...(asksKind ? menu.trigger() : { onClick: () => onOpen(STEPS.KEY) })}
      >
        {action}
      </Button>
      {menu.drawn === undefined ? null : (
        <ActionMenu
          label={label}
          menu={menu.drawn}
          groups={carried.length === 0 ? [setup] : [setup, carried]}
          onClose={menu.close}
        />
      )}
    </>
  );
}

function planFixWords(provider: PlanProvider, plan: SubscriptionKeySummary): string {
  switch (provider) {
    case PROVIDER_KEY_PROVIDER.OPENAI:
      return signInFix(plan);
    case PROVIDER_KEY_PROVIDER.ANTHROPIC:
    case PROVIDER_KEY_PROVIDER.GOOGLE:
      return WORDS.RECONNECT;
  }
}

interface PlanActs {
  readonly renamed: boolean;
  readonly replace: string | undefined;
  readonly chatGpt: boolean;
}

const PLAN_ACTS = {
  [PROVIDER_KEY_PROVIDER.ANTHROPIC]: {
    renamed: true,
    replace: WORDS.RECONNECT,
    chatGpt: false,
  },
  [PROVIDER_KEY_PROVIDER.OPENAI]: {
    renamed: false,
    replace: undefined,
    chatGpt: true,
  },
  [PROVIDER_KEY_PROVIDER.GOOGLE]: {
    renamed: true,
    replace: WORDS.RECONNECT,
    chatGpt: false,
  },
} as const satisfies Record<PlanProvider, PlanActs>;

function PlanFix({
  provider,
  plan,
  onOpen,
  onAddKey,
}: {
  provider: PlanProvider;
  plan: SubscriptionKeySummary;
  onOpen: () => void;
  onAddKey: () => void;
}): React.JSX.Element | null {
  if (standing(plan)) return null;

  if (planFixAddsKey(provider, plan)) {
    return (
      <Button variant={BUTTON_VARIANT.OUTLINE} onClick={onAddKey}>
        {WORDS.ADD_API_KEY}
      </Button>
    );
  }

  return (
    <Button variant={BUTTON_VARIANT.OUTLINE} onClick={onOpen}>
      {planFixWords(provider, plan)}
    </Button>
  );
}

function ClaudePlanSteps({
  placement,
  held,
  onDone,
}: {
  placement: PlanPlacement;
  held: boolean;
  onDone: () => void;
}): React.JSX.Element {
  const [pasting, setPasting] = useState(false);

  return (
    <Stack gap={GAP.CONTROL}>
      {pasting ? (
        <CredentialConnectForm
          kind={setupTokenPaste(placement)}
          held={held}
          onKept={onDone}
          onEscape={onDone}
        />
      ) : (
        <ClaudeLogin placement={placement} onDone={onDone} />
      )}
      <Caption>
        <TextButton onClick={() => setPasting(!pasting)}>
          {pasting ? WORDS.OR_SIGN_IN_CLAUDE : WORDS.OR_PASTE_SETUP_TOKEN}
        </TextButton>
      </Caption>
    </Stack>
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
      return <ClaudePlanSteps placement={placement} held={held} onDone={onDone} />;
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
  onAddKey,
  onClose,
  renames,
  onUnconfirmed,
  alignWith,
}: {
  provider: PlanProvider;
  plan: AppSending<SubscriptionKeySummary>;
  name: string;
  alignWith: readonly PlanUsageRow[];
  open: typeof STEPS.REPLACE | undefined;
  onOpen: (steps: typeof STEPS.REPLACE) => void;
  onAddKey: () => void;
  onClose: () => void;
  renames: RenameWrite;
  onUnconfirmed: (unconfirmed: boolean) => void;
}): React.JSX.Element {
  const harness = HARNESS[provider];
  const acts = PLAN_ACTS[provider];
  const removal = usePlanRemoval(provider, plan, onUnconfirmed);
  const door = useRef<HTMLButtonElement | null>(null);
  const stop = useStopAt(plan);
  const line = planLine(provider, stop.shown, Date.now());
  const offer = useResetCreditOffer(acts.chatGpt ? plan : undefined);
  const rename = useInlineRename(plan.id, renames);
  const openLink = useOpenLink();
  const refresh = useMutation(actMutation(ACT_KIND.PROVIDER_KEYS_REFRESH_USAGE));
  const workspaceId = useKeysWorkspace();
  const working = useWorkingToast();

  const refreshUsage = () => {
    const settle = working(WORDS.REFRESHING_USAGE);

    void refresh.mutateAsync({ subscriptionId: plan.id, workspaceId }).then(
      (answer) => settle(usageRefreshAnswered(answer, plan)),
      (cause: unknown) => settle(usageRefreshFailed(cause)),
    );
  };

  const readsUsage = readsPlanUsage(plan.kind);
  const takesStopAt = stopsAtUsage(plan.kind);
  const usageUnread = readsUsage && usageNeverRead(plan);
  const readsFirstUsage = usageUnread && plan.sending !== true;

  const usagePending =
    usageUnread && (plan.sending === true || refresh.isIdle || refresh.isPending);

  const { mutate: readUsage } = refresh;

  useEffect(() => {
    if (readsFirstUsage) readUsage({ subscriptionId: plan.id, workspaceId });
  }, [readsFirstUsage, readUsage, plan.id, plan.addedAt, workspaceId]);

  const own: MenuEntry[] = [
    ...(readsUsage
      ? [{ label: WORDS.REFRESH_USAGE, disabled: refresh.isPending, onSelect: refreshUsage }]
      : []),
    ...(acts.renamed ? [{ label: WORDS.RENAME, onSelect: () => renameIn(rename, onClose) }] : []),
    ...(takesStopAt ? [stop.entry] : []),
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
            ) : usagePending ? (
              <SettingsRowUsageSkeleton alignWith={alignWith} />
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
                    [
                      {
                        label: WORDS.DISCONNECT,
                        icon: <GLYPH.DISCONNECT />,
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
            <PlanFix
              provider={provider}
              plan={plan}
              onOpen={() => onOpen(STEPS.REPLACE)}
              onAddKey={onAddKey}
            />
          )
        }
      </SettingsRow>
      <RemovalQuestion confirm={removal} question={PLAN_DISCONNECT_WORDS[provider]} />
      {offer?.dialog}
      {takesStopAt ? stop.dialog : null}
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
                <CredentialConnectForm
                  kind={keyPaste(provider, apiKey)}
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
      <RemovalQuestion confirm={removal} question={keyRemovalWords(provider)} />
    </>
  );
}

function credentialName(
  provider: SettingsProvider,
  credential: Credential,
  names: ReadonlyMap<string, string>,
): string {
  if ("key" in credential) return apiKeyName(credential.key);

  return names.get(credential.id) ?? HARNESS_INFO[provider].name;
}

function credentialProblem(
  provider: SettingsProvider,
  credential: Credential,
  now: number,
): string | undefined {
  if ("key" in credential) {
    return keyStanding(credential.key.status)
      ? undefined
      : keyLineWords(provider, credential.key, now);
  }

  return keepsPlan(provider) ? planProblemWords(provider, credential.plan, now) : undefined;
}

function FoldedLine({
  provider,
  plans,
  keys,
  credentials,
  names,
}: {
  provider: SettingsProvider;
  plans: readonly SubscriptionKeySummary[];
  keys: readonly ProviderKeySummary[];
  credentials: readonly Credential[];
  names: ReadonlyMap<string, string>;
}): React.JSX.Element {
  const now = useMinute();
  const several = credentials.length > 1;

  return (
    <>
      {credentialsLine(provider, plans, keys)}
      {credentials.map((credential) => {
        const problem = credentialProblem(provider, credential, now);

        if (problem === undefined) return null;

        return (
          <State
            key={credential.id}
            ok={false}
            block
            subject={several ? credentialName(provider, credential, names) : undefined}
          >
            {problem}
          </State>
        );
      })}
    </>
  );
}

function FoldedFix({
  provider,
  credentials,
  onOpen,
  onAddKey,
}: {
  provider: SettingsProvider;
  credentials: readonly Credential[];
  onOpen: (subscriptionId: string) => void;
  onAddKey: () => void;
}): React.JSX.Element | null {
  const broken = credentials.find((credential) =>
    "key" in credential ? !keyStanding(credential.key.status) : !standing(credential.plan),
  );

  if (broken === undefined) return null;

  if ("key" in broken) {
    return (
      <Button variant={BUTTON_VARIANT.OUTLINE} onClick={() => onOpen(broken.id)}>
        {WORDS.REPLACE_KEY}
      </Button>
    );
  }

  if (!keepsPlan(provider)) return null;

  return (
    <PlanFix
      provider={provider}
      plan={broken.plan}
      onOpen={() => onOpen(broken.id)}
      onAddKey={onAddKey}
    />
  );
}

function FoldedMenu({
  provider,
  credentials,
  names,
  sending,
  door,
  onOpen,
  onRemove,
}: {
  provider: SettingsProvider;
  credentials: readonly Credential[];
  names: ReadonlyMap<string, string>;
  sending: boolean;
  door: React.RefObject<HTMLButtonElement | null>;
  onOpen: (steps: AddSteps) => void;
  onRemove: (credential: Credential) => void;
}): React.JSX.Element {
  const harness = HARNESS[provider];
  const planProvider = keepsPlan(provider) ? provider : undefined;

  const adds: readonly MenuAction[] = [
    ...(planProvider === undefined
      ? []
      : [
          {
            label: `${WORDS.ADD} ${HARNESS_PLAN[planProvider].planName}`,
            onSelect: () => onOpen(STEPS.ADD),
          },
        ]),
    { label: WORDS.ADD_API_KEY, onSelect: () => onOpen(STEPS.KEY) },
    ...(takesEndpoint(provider)
      ? [{ label: WORDS.ADD_CUSTOM_ENDPOINT, onSelect: () => onOpen(STEPS.ENDPOINT) }]
      : []),
  ];

  const [only] = credentials;

  const removal: MenuEntry | undefined = sending
    ? undefined
    : credentials.length === 1 && only !== undefined
      ? {
          label: "key" in only ? WORDS.DELETE_KEY : WORDS.DISCONNECT,
          icon: "key" in only ? <GLYPH.DELETE /> : <GLYPH.DISCONNECT />,
          danger: true,
          onSelect: () => onRemove(only),
        }
      : {
          label: WORDS.DISCONNECT,
          icon: <GLYPH.DISCONNECT />,
          items: credentials.map((credential) => ({
            label: credentialName(provider, credential, names),
            replayMasked: true,
            danger: true,
            onSelect: () => onRemove(credential),
          })),
        };

  return (
    <CredentialMenu
      thing={harness.name}
      door={door}
      groups={removal === undefined ? [adds] : [adds, [removal]]}
    />
  );
}

function PlanRemoval({
  provider,
  plan,
  held,
  onUnconfirmed,
}: {
  provider: PlanProvider;
  plan: SubscriptionKeySummary;
  held: boolean;
  onUnconfirmed: (unconfirmed: boolean) => void;
}): React.JSX.Element {
  const removal = usePlanRemoval(provider, plan, onUnconfirmed, {
    subject: held,
    askedFromStart: true,
  });

  return <RemovalQuestion confirm={removal} question={PLAN_DISCONNECT_WORDS[provider]} />;
}

function KeyRemoval({
  provider,
  apiKey,
  held,
}: {
  provider: SettingsProvider;
  apiKey: ProviderKeySummary;
  held: boolean;
}): React.JSX.Element {
  const removal = useKeyRemoval(provider, apiKey, {
    subject: held,
    askedFromStart: true,
  });

  return <RemovalQuestion confirm={removal} question={keyRemovalWords(provider)} />;
}

function HarnessCredentials({
  provider,
  answer,
  open,
  onOpen,
  onClose,
  aligned,
  copying,
  folds,
}: {
  provider: SettingsProvider;
  answer: AppProviderKeyList;
  aligned: PageAlignment;
  copying: CopyConnections;
  folds: boolean;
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
  const handBack = useRef<AddSteps | typeof STEPS.REPLACE | undefined>(undefined);
  const names = planNamesOf(provider, plans);
  const planProvider = keepsPlan(provider) ? provider : undefined;
  const adding = open === undefined || open.steps === STEPS.REPLACE ? undefined : open.steps;
  const folded = folds && credentials.length > 0;

  const connectable = connectableOf(answer, provider);
  const action = folds && answer.availableConnections?.length ? "Add new" : WORDS.ADD;

  const [removing, setRemoving] = useState<
    { readonly credential: Credential; readonly opening: number } | undefined
  >(undefined);

  const removingHeld =
    removing !== undefined && credentials.some((each) => each.id === removing.credential.id);

  const openedId = open !== undefined && "subscriptionId" in open ? open.subscriptionId : undefined;
  const replacingId = folded ? openedId : undefined;

  const replacing =
    replacingId === undefined
      ? undefined
      : credentials.find((credential) => credential.id === replacingId);

  const replacedAway =
    folds && openedId !== undefined && !credentials.some((each) => each.id === openedId);

  useEffect(() => {
    if (replacedAway) onClose();
  }, [replacedAway, onClose]);

  useEffect(() => {
    const back = handBack.current;

    if (open !== undefined || back === undefined) return;
    const lost = document.activeElement === null || document.activeElement === document.body;

    if (lost) addPress.current?.focus();
  }, [open, plans.length, keys.length]);

  const close = (steps: AddSteps | typeof STEPS.REPLACE) => () => {
    handBack.current = steps;
    onClose();
  };

  const openSteps = (steps: AddSteps) => {
    handBack.current = undefined;

    if (steps === STEPS.ADD) setUnconfirmed(false);
    onOpen({ steps });
  };

  return (
    <SettingsSection anchor={searchAnchorProps(harness.anchor)}>
      <SettingsRow
        leading={
          <SettingsRowMark>
            <HarnessMark provider={harness.mark} />
          </SettingsRowMark>
        }
        label={harness.name}
        {...(folded
          ? {
              adornment: harnessReady(answer, provider) ? (
                <SettingsConnectedMark note={WORDS.ACCEPTED} />
              ) : undefined,
              description: (
                <FoldedLine
                  provider={provider}
                  plans={plans}
                  keys={keys}
                  credentials={order.ordered}
                  names={names}
                />
              ),
              end:
                open === undefined
                  ? () => (
                      <FoldedMenu
                        provider={provider}
                        credentials={order.ordered}
                        names={names}
                        sending={sending}
                        door={addPress}
                        onOpen={openSteps}
                        onRemove={(credential) =>
                          setRemoving((last) => ({
                            credential,
                            opening: (last?.opening ?? 0) + 1,
                          }))
                        }
                      />
                    )
                  : undefined,
            }
          : undefined)}
        controls={SETTINGS_ROW_CONTROLS.BESIDE_UNTIL_NARROW}
        below={
          replacing !== undefined
            ? () =>
                "key" in replacing ? (
                  <CredentialConnectForm
                    kind={keyPaste(provider, replacing.key)}
                    held
                    onKept={close(STEPS.REPLACE)}
                    onEscape={close(STEPS.REPLACE)}
                  />
                ) : planProvider === undefined ? null : (
                  <PlanSteps
                    provider={planProvider}
                    placement={{ subscriptionId: replacing.id }}
                    held
                    onDone={close(STEPS.REPLACE)}
                  />
                )
            : adding === STEPS.ADD && planProvider !== undefined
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
                    <CredentialConnectForm
                      kind={keyPaste(provider)}
                      held={false}
                      onKept={close(STEPS.KEY)}
                      onEscape={close(STEPS.KEY)}
                    />
                  )
                : adding === STEPS.ENDPOINT
                  ? () => (
                      <CredentialConnectForm
                        kind={endpointPaste(provider)}
                        held={false}
                        onKept={close(STEPS.ENDPOINT)}
                        onEscape={close(STEPS.ENDPOINT)}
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
          ) : replacing !== undefined ? (
            <CancelPress onCancel={close(STEPS.REPLACE)} />
          ) : folded ? (
            <FoldedFix
              provider={provider}
              credentials={order.ordered}
              onOpen={(subscriptionId) => {
                handBack.current = undefined;
                onOpen({ steps: STEPS.REPLACE, subscriptionId });
              }}
              onAddKey={() => openSteps(STEPS.KEY)}
            />
          ) : (
            <AddPress
              action={action}
              provider={provider}
              press={addPress}
              connectable={folds ? [] : connectable}
              copying={copying}
              onOpen={openSteps}
            />
          )
        }
      </SettingsRow>
      {folds && connectable.length > 0 ? (
        <SettingsOrderedRows
          label={`Available ${harness.name} connections`}
          gutter
          rows={connectable.map(({ connection, name, detail }) => ({
            key: connection.id,
            row: (
              <SettingsRow
                leading={harness.rowMark}
                label={name}
                description={detail === undefined ? undefined : <State ok>{detail}</State>}
                controls={SETTINGS_ROW_CONTROLS.BESIDE_UNTIL_NARROW}
                end={() => <AddConnection connection={connection} name={name} copying={copying} />}
              />
            ),
          }))}
        />
      ) : null}
      {removing === undefined ? null : "key" in removing.credential ? (
        <KeyRemoval
          key={removing.opening}
          provider={provider}
          apiKey={removing.credential.key}
          held={removingHeld}
        />
      ) : planProvider === undefined ? null : (
        <PlanRemoval
          key={removing.opening}
          provider={planProvider}
          plan={removing.credential.plan}
          held={removingHeld}
          onUnconfirmed={setUnconfirmed}
        />
      )}
      {folded || order.ordered.length === 0 ? null : (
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
                    onAddKey={() => openSteps(STEPS.KEY)}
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
  workspaceId: string | undefined;
  readFailed: boolean;
  readError: unknown;
  retry: () => void;
};

function useCredentials({
  signedIn,
  onConnected,
}: {
  signedIn: boolean;
  onConnected?: ((connected: boolean) => void) | undefined;
}): UseCredentialsResult {
  const workspaceId = usePreferencesWorkspace();
  const { held, retry } = useProviderKeys(signedIn ? workspaceId : undefined);
  const answer = heldValue(held);
  const readFailed = held.standing === HELD_STANDING.NEVER_FAILED;

  useEffect(() => {
    if (answer === undefined || onConnected === undefined) return;
    onConnected(HARNESSES_DRAWN.some((provider) => harnessReady(answer, provider)));
  }, [answer, onConnected]);

  return {
    answer,
    workspaceId,
    readFailed,
    readError: held,
    retry,
  };
}

interface PageAlignment {
  readonly gutter: boolean;
  readonly meters: readonly PlanUsageRow[];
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
  folds,
  onConnected,
}: {
  signedIn: boolean;
  gap: Gap;
  folds: boolean;
  onConnected?: ((connected: boolean) => void) | undefined;
}): React.JSX.Element {
  const { answer, workspaceId, readFailed, readError, retry } = useCredentials({
    signedIn,
    onConnected,
  });

  const [open, setOpen] = useState<OpenSteps | undefined>(undefined);

  const copying = useCopyConnections(workspaceId);

  if (!signedIn) {
    return (
      <SettingsSection>
        <SettingsLine>{WORDS.SIGNED_OUT}</SettingsLine>
      </SettingsSection>
    );
  }

  if (answer === undefined || workspaceId === undefined) {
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
        label={loadingWords("your keys")}
        sections={HARNESSES_DRAWN.map(() => ({
          headed: false,
          rows: Array.from({ length: SECTION_ROWS }, () => CREDENTIAL_ROW_SKELETON),
        }))}
      />
    );
  }

  const aligned = pageAlignment(answer, HARNESSES_DRAWN, Date.now());

  return (
    <KeysWorkspaceProvider value={workspaceId}>
      <ReplayPrivate>
        <Stack gap={gap}>
          {HARNESSES_DRAWN.map((provider) => (
            <HarnessCredentials
              key={provider}
              provider={provider}
              answer={answer}
              open={open?.provider === provider ? open : undefined}
              onOpen={(steps) => setOpen({ ...steps, provider })}
              onClose={() => setOpen(undefined)}
              aligned={aligned}
              copying={copying}
              folds={folds}
            />
          ))}
        </Stack>
      </ReplayPrivate>
    </KeysWorkspaceProvider>
  );
}

export function AgentAuthSection({ signedIn }: { signedIn: boolean }): React.JSX.Element {
  return <CredentialLists signedIn={signedIn} gap={GAP.PAGE} folds={false} />;
}

const WORKSPACE_KEYS_WORDS = {
  ADMIN_CAPTION: "Shared with all coding agents, and Managers switched to workspace keys.",
  MEMBER_CAPTION: "Managed by workspace admins. Shared with all coding agents.",
  NOT_SET: "Not set",
} as const;

function WorkspaceKeyRow({
  provider,
  apiKey,
  manages,
  open,
  onOpen,
  onClose,
}: {
  provider: SettingsProvider;
  apiKey: AppSending<ProviderKeySummary>;
  manages: boolean;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
}): React.JSX.Element {
  const harness = HARNESS[provider];

  const removal = useKeyRemoval(
    provider,
    apiKey,
    { subjectKey: String(apiKey.addedAt) },
    PROVIDER_KEY_SCOPE.WORKSPACE,
  );

  const door = useRef<HTMLButtonElement | null>(null);
  const words = keyLineWords(provider, apiKey, Date.now());
  const label = apiKey.baseUrl === undefined ? harness.name : apiKeyName(apiKey);

  return (
    <>
      <SettingsRow
        leading={harness.rowMark}
        label={label}
        description={
          words === undefined ? undefined : <State ok={keyStanding(apiKey.status)}>{words}</State>
        }
        controls={SETTINGS_ROW_CONTROLS.BESIDE_UNTIL_NARROW}
        end={
          !manages || apiKey.sending === true
            ? undefined
            : () => (
                <CredentialMenu
                  thing={label}
                  door={door}
                  groups={[
                    [{ label: WORDS.REPLACE_KEY, onSelect: onOpen }],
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
          manages && open
            ? () => (
                <CredentialConnectForm
                  key={apiKey.addedAt}
                  kind={workspaceKeyPaste(provider, apiKey)}
                  held
                  onKept={onClose}
                  onEscape={onClose}
                />
              )
            : undefined
        }
      >
        {() =>
          !manages ? null : open ? (
            <CancelPress onCancel={onClose} />
          ) : keyStanding(apiKey.status) ? null : (
            <Button variant={BUTTON_VARIANT.OUTLINE} onClick={onOpen}>
              {WORDS.REPLACE_KEY}
            </Button>
          )
        }
      </SettingsRow>
      {manages ? <RemovalQuestion confirm={removal} question={keyRemovalWords(provider)} /> : null}
    </>
  );
}

function WorkspaceProviderEmptyRow({
  provider,
  manages,
  open,
  onOpen,
  onClose,
}: {
  provider: SettingsProvider;
  manages: boolean;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
}): React.JSX.Element {
  const harness = HARNESS[provider];

  return (
    <SettingsRow
      leading={harness.rowMark}
      label={harness.name}
      description={WORKSPACE_KEYS_WORDS.NOT_SET}
      controls={SETTINGS_ROW_CONTROLS.BESIDE_UNTIL_NARROW}
      below={
        manages && open
          ? () => (
              <CredentialConnectForm
                kind={workspaceKeyPaste(provider)}
                held={false}
                onKept={onClose}
                onEscape={onClose}
              />
            )
          : undefined
      }
    >
      {() =>
        !manages ? null : open ? (
          <CancelPress onCancel={onClose} />
        ) : (
          <Button variant={BUTTON_VARIANT.OUTLINE} onClick={onOpen}>
            {WORDS.ADD_API_KEY}
          </Button>
        )
      }
    </SettingsRow>
  );
}

type WorkspaceKeySlot =
  | { readonly kind: "add"; readonly provider: SettingsProvider }
  | { readonly kind: "replace"; readonly provider: SettingsProvider; readonly id: string | number };

function sameWorkspaceKeySlot(
  left: WorkspaceKeySlot | undefined,
  right: WorkspaceKeySlot,
): boolean {
  if (left === undefined || left.kind !== right.kind || left.provider !== right.provider) {
    return false;
  }

  return left.kind === "add" || (right.kind === "replace" && left.id === right.id);
}

export function WorkspaceApiKeysSection({
  signedIn,
}: {
  signedIn: boolean;
}): React.JSX.Element | null {
  const workspaceId = usePreferencesWorkspace();
  const workspaces = useAppStateSlice(selectWorkspaces);
  const workspace = workspaces?.find((each) => each.id === workspaceId);

  if (!signedIn || workspace === undefined) return null;

  return <WorkspaceApiKeys key={workspace.id} workspace={workspace} />;
}

function WorkspaceApiKeys({ workspace }: { workspace: Workspace }): React.JSX.Element {
  const { answer, readFailed, readError, retry } = useCredentials({ signedIn: true });
  const [openKey, setOpenKey] = useState<WorkspaceKeySlot | undefined>(undefined);
  const manages = managesWorkspace(workspace);
  const workspaceKeys = answer?.workspaceKeys ?? [];

  return (
    <KeysWorkspaceProvider value={workspace.id}>
      <ReplayPrivate>
        <SettingsSection
          {...settingsSectionHead(SECTION.WORKSPACE_API_KEYS)}
          caption={
            manages ? WORKSPACE_KEYS_WORDS.ADMIN_CAPTION : WORKSPACE_KEYS_WORDS.MEMBER_CAPTION
          }
        >
          {answer === undefined ? (
            readFailed ? (
              <ReadFailed
                line={WORDS.READ_FAILED}
                surface={FAILURE_SURFACE.AGENT_KEYS_READ}
                error={readError}
                onRetry={retry}
              />
            ) : (
              <SettingsSectionsSkeleton
                label={loadingWords("workspace keys")}
                sections={[
                  {
                    headed: false,
                    rows: HARNESSES_DRAWN.map(() => CREDENTIAL_ROW_SKELETON),
                  },
                ]}
              />
            )
          ) : (
            HARNESSES_DRAWN.map((provider) => {
              const rows = workspaceKeys.filter((each) => each.provider === provider);

              if (rows.length === 0) {
                const slot: WorkspaceKeySlot = { kind: "add", provider };

                return (
                  <WorkspaceProviderEmptyRow
                    key={provider}
                    provider={provider}
                    manages={manages}
                    open={sameWorkspaceKeySlot(openKey, slot)}
                    onOpen={() => setOpenKey(slot)}
                    onClose={() => setOpenKey(undefined)}
                  />
                );
              }

              return rows.map((apiKey, index) => {
                const slot: WorkspaceKeySlot = {
                  kind: "replace",
                  provider,
                  id: apiKey.id ?? index,
                };

                return (
                  <WorkspaceKeyRow
                    key={apiKey.id ?? index}
                    provider={provider}
                    apiKey={apiKey}
                    manages={manages}
                    open={sameWorkspaceKeySlot(openKey, slot)}
                    onOpen={() => setOpenKey(slot)}
                    onClose={() => setOpenKey(undefined)}
                  />
                );
              });
            })
          )}
        </SettingsSection>
      </ReplayPrivate>
    </KeysWorkspaceProvider>
  );
}

export function AgentConnectSection({
  onConnected,
}: {
  onConnected?: (connected: boolean) => void;
}): React.JSX.Element {
  return <CredentialLists signedIn gap={GAP.SECTION} folds onConnected={onConnected} />;
}
