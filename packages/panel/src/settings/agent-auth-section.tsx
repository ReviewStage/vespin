import { MOTION_DELAY_MS } from "@repo/brand";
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
import { useAsyncAction } from "@repo/ui/use-async-action";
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
import { rejectedWith, useInstantAccountWrites, useRefusalToast } from "./instant-writes.js";
import { ReadFailed } from "./marks.js";

/**
 * agent-auth-section.tsx -- the agents' credentials, Settings › Agents' and setup's Connect an agent alike: a card each for Claude, Codex, Cursor, and Gemini, its plans and its API keys in the one order new turns try them, each added, replaced, renamed, reordered, and removed in place.
 *
 * The account holds as many plans per harness as it adds (Claude's
 * `claude setup-token`, the Codex sign-in through ChatGPT, or Gemini's
 * Google AI sign-in through `agy`), and as many API keys. Each harness is a card of its own, opening on a header row: its
 * harness's mark and name, and Add, whose menu adds a plan or an API key.
 * Under it its plans and its keys stand in the account's order, each led
 * by its provider's logo and dragged up and down by its grip (`@repo/ui`'s
 * `SettingsOrderedRows`) or moved from its ⋯. A turn starts on the first
 * with room, a key having it unless its provider refused it for credit, which the
 * page's own line under its title says once for both
 * (`../desktop/desktop-settings.tsx`'s `pageDescription`). A plan is
 * named by the name the account gave it, renamed in place for a Claude or
 * a Google AI plan, whose credential names no account; else by the ChatGPT
 * account it signed in as; else by its harness's plan name, numbered where
 * there are several.
 * Under its name it says how much of its usage window it has used, with a
 * bar, nothing before a turn has said, or that it is at its limit until
 * when, its bar full in the attention ink, or what is wrong with it in the
 * attention tint; and ends in a ⋯ holding Rename, Replace
 * token (Reconnect for a Google AI plan), and Disconnect, the fix its state
 * asks for standing beside it: Replace token for a Claude token Anthropic
 * refused, Reconnect for a Codex or Google AI plan whose sign-in no longer
 * stands (Sign in again for a Codex plan whose plan has no Codex, since
 * another account mends it). A ChatGPT plan's ⋯ also holds
 * Manage usage in ChatGPT, which opens ChatGPT's usage settings, and a plan
 * holding rate-limit reset credits offers one under its meters
 * (`reset-credit.tsx`). A key is named by the name the
 * account gave it, else API key and its hint, renamed in place as a Claude
 * plan is; says what is wrong with it, if anything; and ends in a ⋯ holding
 * Rename, Replace key, and Remove key. With neither a plan nor a key, no agent
 * starts on that provider's models, since our key pays for no coding agent.
 * Calls and dictation run on the OpenAI API key alone, so every answer here
 * is handed to the window too (`../openai-key.tsx`), and removing that key
 * says they stop.
 *
 * Adding, Replace token, and Replace key open their steps under their own
 * row, one row at a time across both harnesses, the row's end turning into
 * Cancel, which puts them away as Escape in the field does, handing the
 * focus back to the press that opened them: a paste's two steps, getting
 * the secret and pasting it, the Codex plan's device code
 * (`chatgpt-device-login.tsx`), or the Google AI plan's `agy` login
 * (`gemini-plan-login.tsx`). Whatever is added joins the bottom of the
 * order, but a Codex plan signed in as a ChatGPT account the order holds
 * replaces that one, and a Google AI plan's Reconnect lands in its place. The steps go once their credential is kept.
 *
 * The service never answers a key or a token, so nothing here holds one but
 * what is being pasted: it stands in the open field alone, is sent once,
 * and is cleared as soon as the service keeps it. Every answer is the
 * account's credentials whole, which Settings hands to New agents' Model
 * row (`onKeys`) so its note follows a save at once, and setup reads for
 * whether either harness can start an agent (`onConnected`). The lists
 * stand under the mask mark, since a saved key's hint, a plan's email, its
 * name, and its usage are the account's.
 *
 * Cursor keeps no plan here: its card, drawn only for an account with the
 * Cursor experiment on (`EXPERIMENT.CURSOR`), holds its API keys alone, its
 * Add opening a key's paste at once, with no plan to choose. Gemini's card
 * is drawn where any workspace the account is in has Gemini on
 * (`EXPERIMENT.GEMINI`), since its plans and keys are the member's own and
 * launching on them is each workspace's to allow.
 *
 * Disconnecting a plan or removing a key asks first, over the window
 * (`ConfirmDialog`).
 */

/** Where ChatGPT's usage settings are, which Manage usage opens as OpenAI's guidelines ask. */
const CHATGPT_USAGE_URL = "https://chatgpt.com/settings/usage";

/** The providers whose harness Agents draws a card for: Claude Code's, Codex's, Cursor's, and Gemini's. */
type SettingsProvider = CredentialProvider;

/** What a harness's section and its keys' rows are drawn from: its words, with the logo its rows lead with and the section a search or a remedy lands on. */
interface Harness extends HarnessInfo {
  /** The logo its plans' rows and its keys' rows lead with. */
  readonly rowMark: React.JSX.Element;
  readonly anchor: string;
}

/**
 * Each harness by the provider whose models it runs: its name and logo,
 * the provider's name on its key, where a key is made, what deleting one
 * costs, and the section a search or a remedy lands on.
 */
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
    // Note that Gemini's rows lead with Google's own mark until Gemini's own is drawn, since `HarnessMark` draws Claude's spark for it meanwhile; the card's header goes through `HarnessMark` as every Gemini mark in the panel does, and takes Gemini's mark with them.
    rowMark: <ProviderMark provider={MARK_PROVIDER.GOOGLE} size={PROVIDER_MARK_SIZE.ROW} />,
    anchor: SETTINGS_SECTION.GEMINI,
  },
} as const satisfies Record<SettingsProvider, Harness>;

/** The rows a harness's section draws with nothing connected: its header alone. */
const SECTION_ROWS = 1;

/** A credential's row while the keys are read: its mark, its name, and its press. */
const CREDENTIAL_ROW_SKELETON: SettingsRowSkeletonLayout = {
  described: false,
  mark: SETTINGS_ROW_MARK_WIDTH,
  controls: [SETTINGS_SKELETON_CONTROL.BUTTON],
};

const WORDS = CREDENTIAL_WORDS;

/** What a confirmed removal answers where it went. */
const ACCEPTED_KEY: ActionResult = { status: ACTION_RESULT_STATUS.ACCEPTED };

/** What a confirmed removal answers where it did not go, by what it removed. */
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

/** What disconnecting each harness's plan asks. */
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

/**
 * A plan's line under its name: its words, whether they need a hand, and
 * under them its usage, each window's meter where its usage is known
 * (`usage`), else one full bar at its limit (`meter`). A plan with room
 * says no words, since only a state that needs a hand is worded.
 */
interface PlanLine {
  readonly words?: string;
  readonly ok: boolean;
  readonly usage?: PlanUsageMeters;
  readonly meter?: { readonly value: number; readonly tone: ProgressTone };
}

/** What a plan's line says, by its harness: its usage with room, its limit, or what is wrong with it. */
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

/** Whether a refresh's answer holds a newer reading of the plan than the one it was pressed over. */
function refreshedIn(
  answer: ActResult<typeof ACT_KIND.PROVIDER_KEYS_REFRESH_USAGE>,
  plan: SubscriptionKeySummary,
): boolean {
  if ("failure" in answer) return false;
  const heardAt = answer.subscriptions?.find((one) => one.id === plan.id)?.usageHeardAt;

  return heardAt !== undefined && heardAt > (plan.usageHeardAt ?? Number.NEGATIVE_INFINITY);
}

/** What a refresh's toast settles into: refreshed, or that it brought back no newer reading, whatever kept it: the service, the provider, or the way there. */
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

/** What removing a provider's key asks. */
function keyRemovalQuestion(provider: SettingsProvider): DialogQuestion {
  return { ...keyRemovalWords(provider), loss: CONFIRM_LOSS.IRREVERSIBLE };
}

/* ----- Small parts ----- */

/** How a credential stands, plain or in the attention tint, announced where it needs a hand. */
function State({ ok, children }: { ok: boolean; children: string }): React.JSX.Element {
  useAnnounceShown(ANNOUNCE.ALERT, ok ? "" : children);

  return (
    <SettingsRowStateLine state={ok ? SETTINGS_ROW_STATE.PLAIN : SETTINGS_ROW_STATE.ATTENTION}>
      {children}
    </SettingsRowStateLine>
  );
}

/** A removal's question over the window, worded from fixed tables, so a screen recording shows it as it reads. */
function RemovalQuestion({
  confirm,
  question,
}: {
  confirm: DialogConfirm;
  question: DialogQuestion;
}): React.JSX.Element {
  return <ConfirmDialog open confirm={confirm} question={{ ...question, replayUnmasked: true }} />;
}

/** Where a provider's keys are made, named for the site and opened through the window's own link door. */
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

/** A credential row's ⋯ and the menu it opens, its acts in groups with a rule between each. */
function CredentialMenu({
  thing,
  groups,
  door,
}: {
  /** The credential it acts on, which names the ⋯ and its menu. */
  thing: string;
  groups: readonly (readonly MenuAction[])[];
  /** The ⋯, which a closing row's steps hand the focus back to. */
  door: React.RefObject<HTMLButtonElement | null>;
}): React.JSX.Element {
  const menu = useMenu(true);

  return (
    <>
      <MoreButton ref={door} thing={thing} {...menu.trigger()} />
      {menu.drawn === undefined ? null : (
        <ActionMenu
          label={moreLabel(thing)}
          // Note that the credential's name heads a phone's sheet as its subject, which a recording masks, since the account may have named it.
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

/* ----- A pasted secret ----- */

/** A pasted secret's form as its steps hold it: the words in it, the save under way, and why the last one kept nothing. */
interface PastedSecret {
  readonly pasted: string;
  readonly saving: boolean;
  /** Whether the service kept it, the check standing a moment before the steps close. */
  readonly accepted: boolean;
  readonly rejection: string | undefined;
  readonly change: (value: string) => void;
  readonly save: () => void;
  /** Saves what a paste left in the field, as it lands. */
  readonly paste: (value: string) => void;
}

/**
 * A pasted secret's save, a Claude token's and an API key's alike: it sends
 * the paste once, trimmed, and once the service keeps it holds the field's
 * check for a confirmation's stand (`MOTION_DELAY_MS.CONFIRM`) before it
 * clears the paste and tells its owner (`onKept`); a refusal stands under the field saying why,
 * the paste kept. A paste no key could be is refused as the provider's
 * invalid one, unsent.
 */
function usePastedSecret({
  payload,
  failed,
  refused,
  onKept,
}: {
  payload: (key: string) => PortActPayload<typeof ACT_KIND.PROVIDER_KEYS_SAVE>;
  /** What a save the service never answered says. */
  failed: string;
  refused: (rejection: ProviderKeyRejection) => string;
  onKept: () => void;
}): PastedSecret {
  const { mutateAsync: sendProviderKeysSave } = useMutation(
    actMutation(ACT_KIND.PROVIDER_KEYS_SAVE),
  );

  const [pasted, setPasted] = useState("");
  const [accepted, setAccepted] = useState(false);
  const saving = useAsyncAction(() => failed);
  const kept = useRef(onKept);
  kept.current = onKept;

  // Note that the check stands its moment and then the steps close, the paste leaving with them; the owner is read through a ref, because a parent's new callback must not restart the stand.
  useEffect(() => {
    if (!accepted) return undefined;

    const stand = setTimeout(() => {
      setAccepted(false);
      setPasted("");
      kept.current();
    }, MOTION_DELAY_MS.CONFIRM);

    return () => clearTimeout(stand);
  }, [accepted]);
  const instant = useInstantAccountWrites();
  const refusalToast = useRefusalToast(FAILURE_SURFACE.AGENT_KEY_SAVE);

  const save = (value = pasted) => {
    const key = value.trim();

    if (key === "" || saving.running || accepted) return;

    if (!pastedKeyFits(key)) {
      saving.refuse(refused(PROVIDER_KEY_REJECTION.INVALID));

      return;
    }

    // Note that the host draws the key by its hint as it is asked, so the paste leaves the field at once and a refusal, the row taken back, says why in a toast in our own words, never the key's.
    if (instant) {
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

      return;
    }

    void saving.run(() =>
      sendProviderKeysSave(payload(key)).then((answer) => {
        if ("failure" in answer) return failed;

        if (answer.rejected !== undefined) return refused(answer.rejected);
        // Kept: the check stands in the field, then the secret leaves it and the row draws the service's word for it.
        setAccepted(true);

        return undefined;
      }),
    );
  };

  return {
    pasted,
    saving: saving.running,
    accepted,
    rejection: saving.refusal,
    change: (value) => {
      setPasted(value);
      saving.clear();
    },
    save: () => save(),
    paste: (value) => save(value),
  };
}

/** A setup-token's first step: its command, copied to run in a terminal. */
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

/** An API key's first step: the provider's site, opened to make one. */
function keyFirst(provider: SettingsProvider): PasteFirstStep {
  return {
    title: WORDS.CREATE_KEY,
    body: (done) => <GetKeyLink provider={provider} onOpened={done} />,
  };
}

/** What a paste's steps save, by the credential they stand under. */
interface PasteKind {
  readonly first: PasteFirstStep;
  /** What the field is called, which says what to paste. */
  readonly label: string;
  readonly placeholder: string;
  readonly running: string;
  readonly payload: (key: string) => PortActPayload<typeof ACT_KIND.PROVIDER_KEYS_SAVE>;
  readonly failed: string;
  readonly refused: (rejection: ProviderKeyRejection) => string;
}

/** Where a plan its steps keep lands: on the plan of this id, or added at the bottom of the account's order. */
type PlanPlacement = { readonly subscriptionId: string } | { readonly add: true };

const ADD_PLAN: PlanPlacement = { add: true };

/** Claude's setup-token, pasted as a plan where `placement` says. */
function setupTokenPaste(placement: PlanPlacement): PasteKind {
  return {
    first: SETUP_TOKEN_FIRST,
    label: WORDS.PASTE_TOKEN,
    placeholder: WORDS.TOKEN_EXAMPLE,
    running: WORDS.SAVING_TOKEN,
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

/** An API key of the provider's, pasted: added at the bottom of the order, or in place of the key `replacing` names. */
function keyPaste(provider: SettingsProvider, replacing?: string): PasteKind {
  return {
    first: keyFirst(provider),
    label: WORDS.PASTE_KEY,
    placeholder: HARNESS[provider].keyExample,
    running: WORDS.CHECKING,
    payload: (key) => ({
      provider,
      key,
      ...(replacing === undefined ? undefined : { subscriptionId: replacing }),
    }),
    failed: WORDS.SAVE_KEY_FAILED,
    refused: (rejection) => keyRejectionWords(provider, rejection),
  };
}

/**
 * A pasted secret's steps, every credential's alike: getting the secret,
 * which checks off once its command is copied or its link opened, then the
 * field, which takes the focus as the steps open, a paste saving as it
 * lands and Enter what was typed. Escape puts them away, as the row's
 * Cancel does.
 */
function CredentialPasteSteps({
  kind,
  held,
  onKept,
  onEscape,
}: {
  kind: PasteKind;
  /** Whether a secret is already held, which the empty field says in its place. */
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
      busy={secret.saving}
      busyWords={kind.running}
      accepted={secret.accepted}
      acceptedWords={WORDS.ACCEPTED}
      error={refusedShown(secret.rejection, FAILURE_SURFACE.AGENT_KEY_SAVE)}
      value={secret.pasted}
      onChange={secret.change}
      onSave={secret.paste}
      onEscape={onEscape}
    />
  );
}

/* ----- Removing a credential ----- */

/**
 * A plan's Disconnect, asked first; a ChatGPT sign-out OpenAI did not
 * confirm is told to the harness (`onUnconfirmed`), which says so under its
 * list afterward, since the plan's own row goes with it.
 */
function usePlanRemoval(
  provider: PlanProvider,
  plan: SubscriptionKeySummary,
  onUnconfirmed: (unconfirmed: boolean) => void,
): DialogConfirm {
  const { mutateAsync: sendProviderKeysRemove, ...keyRemoving } = useMutation(
    actMutation(ACT_KIND.PROVIDER_KEYS_REMOVE),
  );

  const refused = PLAN_DISCONNECT_REFUSED[provider];
  const instant = useInstantAccountWrites();
  const refusalToast = useRefusalToast(FAILURE_SURFACE.AGENT_KEY_REMOVE);
  const { mutateAsync: removeAtOnce } = useMutation(actMutation(ACT_KIND.PROVIDER_KEYS_REMOVE));

  const disconnect = useCallback((): Promise<ActionResult> => {
    const removal = { provider, kind: plan.kind, subscriptionId: plan.id };

    // Note that a removal drawn at once is sent apart from the question's mutation, so the question never stands busy on it.
    const removed = (instant ? removeAtOnce(removal) : sendProviderKeysRemove(removal))
      .catch(() => undefined)
      .then((answer): ActionResult => {
        if (answer === undefined || "failure" in answer) return refused;
        onUnconfirmed(answer.revocationUnconfirmed === true);

        return ACCEPTED_KEY;
      });

    // Note that the host takes the plan's row away as it is asked, so the question goes at once and a refusal, the row back, is said in a toast.
    if (!instant) return removed;
    void removed.then(refusalToast);

    return Promise.resolve(ACCEPTED_KEY);
  }, [
    sendProviderKeysRemove,
    onUnconfirmed,
    provider,
    plan.kind,
    plan.id,
    refused,
    instant,
    refusalToast,
    removeAtOnce,
  ]);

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

/** One of the provider's API keys' Remove, by its id, asked first. */
function useKeyRemoval(provider: SettingsProvider, key: ProviderKeySummary): DialogConfirm {
  const { mutateAsync: sendProviderKeysRemove, ...keyRemoving } = useMutation(
    actMutation(ACT_KIND.PROVIDER_KEYS_REMOVE),
  );

  const keyId = key.id;
  const instant = useInstantAccountWrites();
  const refusalToast = useRefusalToast(FAILURE_SURFACE.AGENT_KEY_REMOVE);
  const { mutateAsync: removeAtOnce } = useMutation(actMutation(ACT_KIND.PROVIDER_KEYS_REMOVE));

  const remove = useCallback((): Promise<ActionResult> => {
    const removal = {
      provider,
      ...(keyId === undefined ? undefined : { subscriptionId: keyId }),
    };

    // Note that a removal drawn at once is sent apart from the question's mutation, so the question never stands busy on it.
    const removed = (instant ? removeAtOnce(removal) : sendProviderKeysRemove(removal))
      .catch(() => undefined)
      .then((answer): ActionResult => {
        if (answer === undefined || "failure" in answer) return KEY_REMOVE_REFUSED;

        return ACCEPTED_KEY;
      });

    // Note that the host takes the key's row away as it is asked, so the question goes at once and a refusal, the row back, is said in a toast.
    if (!instant) return removed;
    void removed.then(refusalToast);

    return Promise.resolve(ACCEPTED_KEY);
  }, [sendProviderKeysRemove, provider, keyId, instant, refusalToast, removeAtOnce]);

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

/* ----- Ordering and naming the credentials ----- */

/** One row of a harness's order: one of its plans, or one of its API keys. */
type Credential =
  | { readonly plan: SubscriptionKeySummary; readonly id: string }
  | { readonly key: ProviderKeySummary; readonly id: string };

/** Where a credential stands in the order; a key from a service that names no place stands last, where it paid before. */
function placeOf(credential: Credential): number {
  return "plan" in credential
    ? credential.plan.position
    : (credential.key.position ?? Number.POSITIVE_INFINITY);
}

/** What a key from a service that predates the order is told apart by among its harness's rows. */
const KEY_WITHOUT_ID = "api-key";

/** When a credential was added, which breaks a tie between two at one place as the service's payer choice does. */
function addedOf(credential: Credential): number {
  return "plan" in credential ? credential.plan.addedAt : credential.key.addedAt;
}

/** The harness's plans and its keys in the account's order: by place, then the earlier added, as a turn tries them. */
function credentialsOf(
  plans: readonly SubscriptionKeySummary[],
  keys: readonly ProviderKeySummary[],
): readonly Credential[] {
  // Note that a key from a service that names no id is still drawn; the order it is sent in names an id no row holds, which the service passes over.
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

/**
 * The harness's credentials in the order the account keeps, a reorder drawn
 * at once and sent as the whole order, its key's place among it; the list
 * rests on the order the newest reorder asks for while it is out, as the
 * docs' Optimistic Updates guide draws a mutation's `variables`, and says
 * why under the list where that reorder was refused.
 */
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

  // Note that a credential added or removed meanwhile is drawn where the service says, after those sent.
  const ordered =
    sentOrder === undefined
      ? credentials
      : [
          ...sentOrder.flatMap((id) => byId.get(id) ?? []),
          ...credentials.filter((credential) => !sentOrder.includes(credential.id)),
        ];

  // Note that the service orders a provider's credentials whatever kind is named, and a harness with no plan orders its keys alone.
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

/**
 * The harness's renames, one row's at a time, each sent as the kind its
 * credential is; a refusal is the rename's own, apart from a reorder's, and
 * reopens the row's field over the name asked.
 */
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
    // Note that a rename here always asks for a label; a cleared one, which only other callers send, reads as none.
    asked: ({ subscriptionId, label }) => ({ subjectId: subscriptionId, name: label ?? "" }),
    refused: (answer) => "failure" in answer,
  });
}

/* ----- A harness's list ----- */

/** What a harness's steps stand open for: adding a plan or a key, or a row's own replace. */
const STEPS = {
  ADD: "add",
  REPLACE: "replace",
  KEY: "key",
} as const;

/** Which steps stand open, across both harnesses; a plan's own name the plan they stand under. */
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

/** What a harness's rows open, without the harness, which the lists add. */
type HarnessSteps = OpenSteps extends infer Each
  ? Each extends OpenSteps
    ? Omit<Each, "provider">
    : never
  : never;

/** The row's end while its steps stand: Cancel, which puts them away. */
function CancelPress({ onCancel }: { onCancel: () => void }): React.JSX.Element {
  return (
    <Button variant={BUTTON_VARIANT.QUIET} onClick={onCancel}>
      {WORDS.CANCEL}
    </Button>
  );
}

/** The header's Add for a harness with no plan, which opens a key's paste at once under the header. */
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

/** The header's Add, whose menu adds the harness's plan or an API key; what it opens stands under the header. */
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

/** What mends a plan that does not stand, by its harness: a Claude token replaced, a Codex sign-in's own fix, or a Google AI plan reconnected. */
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

/** What a plan's row offers beyond Disconnect, by its harness. */
interface PlanActs {
  /** Whether its usage is read again on asking, which only Claude's and Codex's providers answer. */
  readonly refreshed: boolean;
  /** Whether it is renamed in place, which a plan whose credential names no account is. */
  readonly renamed: boolean;
  /** What its ⋯ calls opening its steps again over it, where it offers that. */
  readonly replace: string | undefined;
  /** Whether it is a ChatGPT plan, with ChatGPT's usage page and its reset credits. */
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

/** A set-up plan's fix beside its ⋯, where its state asks for one. */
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

/**
 * A plan's steps: a Claude token's paste, a ChatGPT sign-in, which lands as
 * a new plan unless it signs in as one the account holds, or a Google AI
 * plan's `agy` login, which lands where `placement` says.
 */
function PlanSteps({
  provider,
  placement,
  held,
  onDone,
}: {
  provider: PlanProvider;
  /** Where the plan lands: on the plan it replaces, or at the bottom of the order. */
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

/** A row's rename opened, the harness's other steps put away first, as opening any of them puts away the rest. */
function renameIn(rename: InlineRename, onClose: () => void): void {
  onClose();
  rename.begin();
}

/**
 * One plan's row in its harness's order: its logo, its name, renamed by
 * pressing it for a Claude or a Google AI plan (`RenamableName`), and its
 * line, how much of its window it has used with a bar under it, or how it
 * stands; its fix where its state asks for one, and a ⋯ holding what its
 * harness offers (`PLAN_ACTS`) and Disconnect. Its replace's steps open
 * under it.
 */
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
  /** Every plan's meter rows on the page, which its meters line up with. */
  alignWith: readonly UsageMeterRow[];
  open: typeof STEPS.REPLACE | undefined;
  onOpen: (steps: typeof STEPS.REPLACE) => void;
  onClose: () => void;
  /** The harness's renames, of which this row's is the one asked for its credential. */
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

  // Note that a refresh the service answered still fails where it holds no newer reading, since the service keeps what it held when the provider answers nothing.
  // Note that the toast settles on the promise, not on `mutate`'s own callbacks, which are dropped once the row unmounts, as it does when Settings closes mid-refresh.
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
        // Note that a plan drawn at once offers no act until the service has made it, since it holds no id of the service's yet.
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

/**
 * One of the harness's API keys' rows in the same order: its provider's
 * logo, its name, renamed by pressing it as a Claude plan's is, and what is
 * wrong with it, if anything; Replace key beside a ⋯ where its provider refused it,
 * and a ⋯ holding Rename, Replace key, and Remove key.
 * Its replace's steps open under it.
 */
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
  /** The harness's renames, of which this row's is the one asked for its credential. */
  renames: RenameWrite;
}): React.JSX.Element {
  const harness = HARNESS[provider];
  const removal = useKeyRemoval(provider, apiKey);
  const door = useRef<HTMLButtonElement | null>(null);
  const name = apiKeyName(apiKey);
  const words = keyLineWords(provider, apiKey, Date.now());
  // Note that a key from a service that names no id has nothing to rename it or replace it by.
  const named = apiKey.id !== undefined && apiKey.sending !== true;
  const rename = useInlineRename(apiKey.id, renames);
  const wasOpen = useRef(open);
  // The focus goes back to the ⋯ as its replace's steps go, wherever their going left it on nothing.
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
        // Note that a key drawn at once offers no act until the service has made it, since it holds no id of the service's yet.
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

/**
 * A harness's card: its header, whose Add adds a plan or a key, then its
 * plans and its keys in the order new turns try them, each dragged by its
 * grip or moved from its ⋯, and, for a harness a member's machine runs, a
 * line saying its agents there use the machine's own sign-in first
 * (`MACHINE_SIGN_IN_FIRST`). Each row ends in its press, its steps opening
 * under it while `open` names it, an add's under the header. The focus goes
 * back to Add as an add's steps go.
 */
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
  /** What every harness's card lines up with: whether one draws grips, and every plan's meters on the page. */
  aligned: PageAlignment;
  /** Which of this harness's steps stand open, if any. */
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
  // Note that the order stands still while a credential drawn at once is sending, since a reorder would name its minted id, which the service passes over.
  const sending = [...plans, ...keys].some((each) => each.sending === true);
  const drag = useRowDrag(sending ? undefined : order.move, { handle: SETTINGS_ORDER_HANDLE });
  const [unconfirmed, setUnconfirmed] = useState(false);
  const addPress = useRef<HTMLButtonElement | null>(null);
  const handBack = useRef<typeof STEPS.ADD | typeof STEPS.KEY | undefined>(undefined);
  const names = planNamesOf(provider, plans);
  const planProvider = keepsPlan(provider) ? provider : undefined;
  const machineFirst = MACHINE_SIGN_IN_FIRST[provider];
  const adding = open?.steps === STEPS.ADD || open?.steps === STEPS.KEY ? open.steps : undefined;

  // Note that the focus goes back to the row's press wherever the steps' going left it on nothing, and again once a credential they kept draws in its place, since the keys the host lays can land a draw after the steps go.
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
              // Note that a harness with no plan has no plan among its credentials (`plansOf`), so none is drawn for it.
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
  /** The error the read failed with, which its report reads; none while it stands. */
  readError: unknown;
  retry: () => void;
};

/* ----- The lists ----- */

/**
 * The account's credentials as the host holds them (`LIVE_READ.PROVIDER_KEYS`),
 * each write's own answer laid there, which New agents' Model row
 * (`onKeys`) and setup (`onConnected`) hear.
 */
function useCredentials({
  signedIn,
  harnesses,
  onKeys,
  onConnected,
}: {
  signedIn: boolean;
  /** The harnesses drawn, whose readiness setup hears. */
  harnesses: readonly SettingsProvider[];
  onKeys?: ((keys: readonly ProviderKeySummary[]) => void) | undefined;
  onConnected?: ((connected: boolean) => void) | undefined;
}): UseCredentialsResult {
  const accountId = signedInAccountId(useAppStateSlice(selectAccount));
  const keys = useQuery(providerKeysQuery(signedIn ? accountId : undefined));
  const retryKeys = useMutation(providerKeysRetryMutation());
  const answer = keys.data;
  const readFailed = keys.isError;

  // New agents' Model row hears every answer, so nothing there says what a key used to be.
  useEffect(() => {
    if (onKeys !== undefined && (answer !== undefined || readFailed)) onKeys(answer?.keys ?? []);
  }, [answer, readFailed, onKeys]);

  // Setup hears whether either harness can now start an agent.
  useEffect(() => {
    if (answer === undefined || onConnected === undefined) return;
    onConnected(harnesses.some((provider) => harnessReady(answer, provider)));
  }, [answer, onConnected, harnesses]);

  return { answer, readFailed, readError: keys.error, retry: () => retryKeys.mutate() };
}

/**
 * Both harnesses' lists over the account's credentials read once and
 * changed in place, one credential's steps open at a time: signed out, a
 * read that failed, or the sections' skeleton while it is out.
 */
/** What every harness's card on the page lines up with. */
interface PageAlignment {
  /** Whether any card draws grips, so every card keeps their gutter and its marks stand in one column with theirs. */
  readonly gutter: boolean;
  /** Every plan's meter rows on the page, so each plan's meters line up with every other's as one table. */
  readonly meters: readonly UsageMeterRow[];
}

/** What the page's cards line up with, as the account's keys stand `now` on the harnesses drawn. */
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
  /** How far apart the harnesses' sections stand: a page's sections apart in Settings, a form's groups apart in setup. */
  gap: Gap;
  onKeys?: ((keys: readonly ProviderKeySummary[]) => void) | undefined;
  onConnected?: ((connected: boolean) => void) | undefined;
}): React.JSX.Element {
  // Note that Cursor's card stands only for an account trying Cursor, as nothing else of Cursor stands for one that is not.
  const cursorOn = useQuery({ ...appStateQuery, select: selectExperiment(EXPERIMENT.CURSOR) });

  // Note that Gemini's card stands where any workspace the account is in has Gemini on, since its key is the member's own.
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

  // Note that Gemini's plan login is put away whenever its card goes, signed out or Gemini turned off, so it never starts again unasked as the card comes back.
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

/** Settings › Agents' credentials, whose every answer New agents' Model row hears. */
export function AgentAuthSection({
  signedIn,
  onKeys,
}: {
  signedIn: boolean;
  /** The API keys as last read or changed, none where they could not be read; not called while the read is out. */
  onKeys: (keys: readonly ProviderKeySummary[]) => void;
}): React.JSX.Element {
  return <CredentialLists signedIn={signedIn} gap={GAP.PAGE} onKeys={onKeys} />;
}

/**
 * Setup's Connect an agent: the same lists; `onConnected` hears whether
 * either harness can start an agent, as each answer leaves them.
 */
export function AgentConnectSection({
  onConnected,
}: {
  onConnected: (connected: boolean) => void;
}): React.JSX.Element {
  return <CredentialLists signedIn gap={GAP.SECTION} onConnected={onConnected} />;
}
