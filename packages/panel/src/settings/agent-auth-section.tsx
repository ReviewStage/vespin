import { signedInAccountId } from "@repo/credentials/snapshot";
import {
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
  stopAtLabel,
  tokenRejectionWords,
} from "@repo/features/agent-credentials-model";
import { PRODUCT_SURFACE_EVENT } from "@repo/features/analytics";
import { gatewayBaseUrlOf } from "@repo/features/gateway-base-url";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import {
  apiKeyName,
  CREDENTIAL_SAVE_KIND,
  type CredentialSaveKind,
  GATEWAY_BASE_URL_MAX_CHARS,
  KEY_REJECTION_STAGE,
  type KeyRejectionStage,
  type PastedKeyKind,
  PLAN_STOP_AT,
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
  type ProviderKeyRejection,
  type ProviderKeySummary,
  type ProviderKeysAnswer,
  planNamesOf,
  SUBSCRIPTION_LABEL_MAX_CHARS,
  type SubscriptionKeySummary,
  takesGatewayBaseUrl,
  validatePastedKey,
} from "@repo/features/provider-key-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { loadingWords } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import type { AppProviderKeyList, AppSending } from "@repo/host/app-state";
import type { PortActPayload } from "@repo/host/contract";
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
  FormField,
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
  SettingsConnectedMark,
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
  TEXT_FIELD_AUTO_COMPLETE,
  TEXT_FIELD_TYPE,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TextField,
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
import { Option, Struct } from "effect";
import { useCallback, useEffect, useRef, useState } from "react";
import { actMutation } from "../act-mutations.js";
import { appPlatform } from "../app-platform.js";
import { useConfirmAct } from "../confirm-act.js";
import { copyThroughShell } from "../copy-feedback.js";
import { ActionMenu, type MenuAction, type MenuEntry } from "../desktop/action-menu.js";
import { useRowDrag } from "../desktop/use-row-drag.js";
import { confirmFailure, refusalCause, refusedShown } from "../failure-report.js";
import { providerKeysQuery, providerKeysRetryMutation } from "../live-reads.js";
import { type PlanUsageMeters, planUsageMeters } from "../plan-usage.js";
import { renameWrite } from "../rename-write.js";
import { ResetCreditCard, useResetCreditOffer } from "../reset-credit.js";
import { useOpenLink } from "../tasks/use-open-link.js";
import { type ToastNotice, useToast, useWorkingToast } from "../toast.js";
import { useAnnounceShown } from "../use-announce-shown.js";
import { selectAccount, useAppStateSlice } from "../use-app-state.js";
import { ChatGptDeviceLogin } from "./chatgpt-device-login.js";
import { GeminiPlanLogin } from "./gemini-plan-login.js";
import { rejectedWith, useRefusalToast } from "./instant-writes.js";
import { ReadFailed } from "./marks.js";
import { usageRefreshAnswered, usageRefreshFailed } from "./usage-refresh-outcome.js";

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

function keyRemovalQuestion(provider: SettingsProvider): DialogQuestion {
  return { ...keyRemovalWords(provider), loss: CONFIRM_LOSS.IRREVERSIBLE };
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
      {subject === undefined ? null : <ReplayMask>{`${subject} · `}</ReplayMask>}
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
          replayUnmasked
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
  payload: (key: string) => PortActPayload<typeof ACT_KIND.PROVIDER_KEYS_SAVE>;
  failed: string;
  refused: (rejection: ProviderKeyRejection) => string;
  onKept: () => void;
}): PastedSecret {
  const { mutateAsync: sendProviderKeysSave } = useMutation(
    actMutation(ACT_KIND.PROVIDER_KEYS_SAVE),
  );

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
    void sendProviderKeysSave(payload(checked.key)).then(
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
  readonly provider: SettingsProvider;
  readonly keyKind: PastedKeyKind;
  readonly credentialKind: CredentialSaveKind;
  readonly first: PasteFirstStep;
  readonly label: string;
  readonly placeholder: string;
  readonly payload: (
    key: string,
    baseUrl?: string | null,
  ) => PortActPayload<typeof ACT_KIND.PROVIDER_KEYS_SAVE>;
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

function keyPaste(provider: SettingsProvider, replacing?: ProviderKeySummary): PasteKind {
  return {
    provider,
    keyKind: PROVIDER_KEY_KIND.API_KEY,
    credentialKind: CREDENTIAL_SAVE_KIND.API_KEY,
    first: keyFirst(provider),
    label: WORDS.PASTE_KEY,
    placeholder: HARNESS[provider].keyExample,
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

function endpointPaste(provider: SettingsProvider): PasteKind {
  return {
    ...keyPaste(provider),
    label: WORDS.AUTH_TOKEN,
    placeholder: "",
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

  const baseUrlField = (onWritten: (value: string) => void) => (
    <FormField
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
          placeholder={WORDS.BASE_URL_EXAMPLE}
          readOnly={secret.checking}
          value={baseUrl}
          onChange={(value) => {
            setBaseUrl(value);
            setTouched(true);
            setBaseUrlRefused(false);
            onWritten(value);
          }}
          onEscape={onEscape}
        />
      )}
    </FormField>
  );

  return (
    <PasteSteps
      first={
        required
          ? {
              title: WORDS.ENTER_BASE_URL,
              body: () => baseUrlField(() => undefined),
            }
          : kind.first
      }
      firstDone={required ? !missing : undefined}
      fieldRef={field}
      label={throughGateway ? WORDS.AUTH_TOKEN : kind.label}
      placeholder={throughGateway ? "" : kind.placeholder}
      beforeField={
        kind.gateway === undefined || required ? undefined : baseUrlField(() => undefined)
      }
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
      label={`${WORDS.ADD} to ${HARNESS[provider].name}`}
      onClick={() => onOpen(STEPS.KEY)}
    >
      {WORDS.ADD}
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
  onOpen: (steps: AddSteps) => void;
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
              ...(takesEndpoint(provider)
                ? [{ label: WORDS.CUSTOM_ENDPOINT, onSelect: () => onOpen(STEPS.ENDPOINT) }]
                : []),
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
  readonly stops: boolean;
  readonly refreshed: boolean;
  readonly renamed: boolean;
  readonly replace: string | undefined;
  readonly chatGpt: boolean;
}

const PLAN_ACTS = {
  [PROVIDER_KEY_PROVIDER.ANTHROPIC]: {
    stops: true,
    refreshed: true,
    renamed: true,
    replace: WORDS.REPLACE_TOKEN,
    chatGpt: false,
  },
  [PROVIDER_KEY_PROVIDER.OPENAI]: {
    stops: false,
    refreshed: true,
    renamed: false,
    replace: undefined,
    chatGpt: true,
  },
  [PROVIDER_KEY_PROVIDER.GOOGLE]: {
    stops: false,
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

function stopAtFailed(cause: unknown): ToastNotice {
  return {
    words: WORDS.STOP_AT_FAILED,
    replayUnmasked: true,
    tone: STATUS_TONE.DANGER,
    failure: { surface: FAILURE_SURFACE.ACT, act: ACT_KIND.SUBSCRIPTION_STOP_AT, cause },
  };
}

interface StopAt {
  readonly shown: SubscriptionKeySummary;
  readonly entry: MenuEntry;
}

function useStopAt(plan: SubscriptionKeySummary): StopAt {
  const stopping = useMutation(actMutation(ACT_KIND.SUBSCRIPTION_STOP_AT));
  const toast = useToast();
  const sent = stopping.isPending ? stopping.variables.stopAtPercent : undefined;

  const shown: SubscriptionKeySummary =
    sent === undefined
      ? plan
      : sent === null
        ? Struct.omit(plan, ["stopAtPercent"])
        : { ...plan, stopAtPercent: sent };

  const stopAt = (stopAtPercent: number | null) => {
    void stopping.mutateAsync({ subscriptionId: plan.id, stopAtPercent }).then(
      (answer) => {
        if ("failure" in answer) toast(stopAtFailed(answer));
      },
      (cause: unknown) => toast(stopAtFailed(cause)),
    );
  };

  const percents = [...new Set([...PLAN_STOP_AT.CHOICES, shown.stopAtPercent ?? []].flat())];

  const entry = {
    label: WORDS.STOP_AT,
    items: [
      {
        label: WORDS.STOP_AT_LIMIT,
        checked: shown.stopAtPercent === undefined,
        disabled: stopping.isPending,
        onSelect: () => stopAt(null),
      },
      ...percents
        .toSorted((a, b) => b - a)
        .map((percent) => ({
          label: stopAtLabel(percent),
          checked: shown.stopAtPercent === percent,
          disabled: stopping.isPending,
          onSelect: () => stopAt(percent),
        })),
    ],
  };

  return { shown, entry };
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
  alignWith: readonly UsageMeterRow[];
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
  const working = useWorkingToast();

  const refreshUsage = () => {
    const settle = working(WORDS.REFRESHING_USAGE);

    void refresh.mutateAsync({ subscriptionId: plan.id }).then(
      (answer) => settle(usageRefreshAnswered(answer, plan)),
      (cause: unknown) => settle(usageRefreshFailed(cause)),
    );
  };

  const own: MenuEntry[] = [
    ...(acts.refreshed
      ? [{ label: WORDS.REFRESH_USAGE, disabled: refresh.isPending, onSelect: refreshUsage }]
      : []),
    ...(acts.renamed ? [{ label: WORDS.RENAME, onSelect: () => renameIn(rename, onClose) }] : []),
    ...(acts.stops ? [stop.entry] : []),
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
            <PlanFix
              provider={provider}
              plan={plan}
              onOpen={() => onOpen(STEPS.REPLACE)}
              onAddKey={onAddKey}
            />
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
      <RemovalQuestion confirm={removal} question={keyRemovalQuestion(provider)} />
    </>
  );
}

type RemovalAsks = React.RefObject<Map<string, () => void>>;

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
  const now = Date.now();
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
  asks,
  door,
  onOpen,
}: {
  provider: SettingsProvider;
  credentials: readonly Credential[];
  names: ReadonlyMap<string, string>;
  sending: boolean;
  asks: RemovalAsks;
  door: React.RefObject<HTMLButtonElement | null>;
  onOpen: (steps: AddSteps) => void;
}): React.JSX.Element {
  const harness = HARNESS[provider];
  const planProvider = keepsPlan(provider) ? provider : undefined;
  const ask = (credential: Credential) => () => asks.current.get(credential.id)?.();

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
          danger: true,
          onSelect: ask(only),
        }
      : {
          label: WORDS.DISCONNECT,
          items: credentials.map((credential) => ({
            label: credentialName(provider, credential, names),
            replayMasked: true,
            danger: true,
            onSelect: ask(credential),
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
  asks,
  onUnconfirmed,
}: {
  provider: PlanProvider;
  plan: SubscriptionKeySummary;
  asks: RemovalAsks;
  onUnconfirmed: (unconfirmed: boolean) => void;
}): React.JSX.Element {
  const removal = usePlanRemoval(provider, plan, onUnconfirmed);
  const { ask } = removal;

  useEffect(() => {
    const held = asks.current;
    held.set(plan.id, ask);

    return () => {
      held.delete(plan.id);
    };
  }, [asks, plan.id, ask]);

  return <RemovalQuestion confirm={removal} question={PLAN_DISCONNECT[provider]} />;
}

function KeyRemoval({
  provider,
  apiKey,
  id,
  asks,
}: {
  provider: SettingsProvider;
  apiKey: ProviderKeySummary;
  id: string;
  asks: RemovalAsks;
}): React.JSX.Element {
  const removal = useKeyRemoval(provider, apiKey);
  const { ask } = removal;

  useEffect(() => {
    const held = asks.current;
    held.set(id, ask);

    return () => {
      held.delete(id);
    };
  }, [asks, id, ask]);

  return <RemovalQuestion confirm={removal} question={keyRemovalQuestion(provider)} />;
}

function FoldedRemovals({
  provider,
  credentials,
  asks,
  onUnconfirmed,
}: {
  provider: SettingsProvider;
  credentials: readonly Credential[];
  asks: RemovalAsks;
  onUnconfirmed: (unconfirmed: boolean) => void;
}): React.JSX.Element {
  const planProvider = keepsPlan(provider) ? provider : undefined;

  return (
    <>
      {credentials.map((credential) =>
        "key" in credential ? (
          <KeyRemoval
            key={credential.id}
            provider={provider}
            apiKey={credential.key}
            id={credential.id}
            asks={asks}
          />
        ) : planProvider === undefined ? null : (
          <PlanRemoval
            key={credential.id}
            provider={planProvider}
            plan={credential.plan}
            asks={asks}
            onUnconfirmed={onUnconfirmed}
          />
        ),
      )}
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
  folds,
}: {
  provider: SettingsProvider;
  answer: AppProviderKeyList;
  aligned: PageAlignment;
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
  const asks = useRef(new Map<string, () => void>());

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
    <SettingsSection anchor={harness.anchor}>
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
                        asks={asks}
                        door={addPress}
                        onOpen={openSteps}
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
                  <CredentialPasteSteps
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
                    <CredentialPasteSteps
                      kind={keyPaste(provider)}
                      held={false}
                      onKept={close(STEPS.KEY)}
                      onEscape={close(STEPS.KEY)}
                    />
                  )
                : adding === STEPS.ENDPOINT
                  ? () => (
                      <CredentialPasteSteps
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
          ) : planProvider === undefined ? (
            <AddKeyPress provider={provider} press={addPress} onOpen={openSteps} />
          ) : (
            <AddPress provider={planProvider} press={addPress} onOpen={openSteps} />
          )
        }
      </SettingsRow>
      {folded ? (
        <FoldedRemovals
          provider={provider}
          credentials={order.ordered}
          asks={asks}
          onUnconfirmed={setUnconfirmed}
        />
      ) : null}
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
  folds,
  onKeys,
  onConnected,
}: {
  signedIn: boolean;
  gap: Gap;
  folds: boolean;
  onKeys?: ((keys: readonly ProviderKeySummary[]) => void) | undefined;
  onConnected?: ((connected: boolean) => void) | undefined;
}): React.JSX.Element {
  const { answer, readFailed, readError, retry } = useCredentials({
    signedIn,
    harnesses: HARNESSES_DRAWN,
    onKeys,
    onConnected,
  });

  const [open, setOpen] = useState<OpenSteps | undefined>(undefined);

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
    <ReplayMask>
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
            folds={folds}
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
  return <CredentialLists signedIn={signedIn} gap={GAP.PAGE} folds={false} onKeys={onKeys} />;
}

export function AgentConnectSection({
  onConnected,
}: {
  onConnected: (connected: boolean) => void;
}): React.JSX.Element {
  return <CredentialLists signedIn gap={GAP.SECTION} folds onConnected={onConnected} />;
}
