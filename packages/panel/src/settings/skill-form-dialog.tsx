import type {
  InstalledSkillContent,
  InstalledSkillSummary,
} from "@repo/features/installed-skill-route-wire";
import {
  INSTALLED_SKILL_CALL_FAILURE,
  type InstalledSkillDraftView,
} from "@repo/features/installed-skill-view";
import {
  INSTALLED_SKILL_SCOPE,
  type InstalledSkillScope,
} from "@repo/features/installed-skill-wire";
import { skillDrawsAtOnce, skillListFields } from "@repo/features/pending-skills-model";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { EMPTY_SKILL_FORM, type SkillForm } from "@repo/features/skill-form";
import {
  DRAFT_STATE,
  type DraftState,
  draftState,
  dropsLine,
  fillable,
  filledFrom,
  formOfInstalled,
  formSendable,
  INSTRUCTIONS_CHANGE,
  installScopes,
  instructionsChange,
  leftOutLine,
  nameProblem,
  sentForm,
} from "@repo/features/skill-form-model";
import { failureLine, SKILLS_LINE } from "@repo/features/skills-settings-words";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import {
  ANNOUNCE,
  BUTTON_VARIANT,
  Button,
  CHOICE_BAR_LOOK,
  CHOICE_SELECT,
  Checkbox,
  ChoiceBar,
  ChoiceList,
  DIALOG_SIZE,
  DIALOG_TONE,
  Dialog,
  DialogActions,
  ErrorState,
  type FieldControl,
  FormField,
  GAP,
  Inline,
  LabeledRule,
  SETTINGS_ROW_STATE,
  SettingsRowStateLine,
  SpinnerRegion,
  STATUS_TONE,
  Stack,
  TEXT_FIELD_FONT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TextArea,
  TextField,
} from "@repo/ui";
import { inputProblem } from "@repo/ui/reported-failure";
import { ReplayMask, ReplayUnmask } from "@repo/ui/session-replay-marks";
import { useAsyncAction } from "@repo/ui/use-async-action";
import { queryOptions, type UseQueryResult, useMutation, useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { actFailureWords, askAct } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { failureShown, refusedShown, unreadShown } from "../failure-report.js";
import { MarkdownMessage } from "../markdown-message.js";
import { QUERY_ROOT } from "../query-keys.js";
import { useToast } from "../toast.js";
import { useAnnounceShown } from "../use-announce-shown.js";
import {
  DRAWN_AT_ONCE,
  rejectedWith,
  useInstantAccountWrites,
  useInstantWorkspaceWrites,
  useRefusalToast,
} from "./instant-writes.js";
import { replayMaskedError } from "./marks.js";
import { skillAsked, skillLetGo, skillMade } from "./pending-skills.js";

/**
 * skill-form-dialog.tsx -- Settings › Skills' Create skill and Edit skill: one form of a skill's name, its description, whether agents use it on their own, and its instructions in Markdown, which a source's Fill or a pasted SKILL.md fills in.
 *
 * New skill opens it empty, for the people of the group whose New skill
 * opened it; a row's Edit opens it filled from the skill's `SKILL.md`, read
 * as it opens, and says what saving drops where the skill holds files
 * beside it. The box at its head takes an `npx skills add` line or a
 * GitHub link, and its Fill asks the service to draft it
 * (`skill-form-model.ts`), a source of several skills listing them under
 * the box to choose one from, and the draft fills the fields below and
 * says so where it left a skill's scripts out. Pasting a `SKILL.md` into
 * the empty Instructions fills every field at once. Instructions read as written or drawn, Edit and
 * Preview. Create or Save waits for a name by the rule and some
 * instructions, and a refusal is said under the instructions in words;
 * under Instant surfaces in the workspace Save puts the card away at once,
 * the host drawing the skill's new fields, and a refusal is said in a toast.
 * Create does too, the skill standing in the list as Saving… until the
 * service answers (`pending-skills.ts`), and a refusal's toast offers Edit,
 * which opens the form again as it was left.
 */

/** A refused create's toast action, which opens the form again as it was left. */
const EDIT_AGAIN = "Edit";

/** Whether the instructions are being written or read as drawn. */
const INSTRUCTIONS_TAB = {
  WRITE: "write",
  PREVIEW: "preview",
} as const;

type InstructionsTab = (typeof INSTRUCTIONS_TAB)[keyof typeof INSTRUCTIONS_TAB];

const TABS = [
  { value: INSTRUCTIONS_TAB.WRITE, label: SKILLS_LINE.WRITE_TAB },
  { value: INSTRUCTIONS_TAB.PREVIEW, label: SKILLS_LINE.PREVIEW_TAB },
] as const;

/** A source's skills as they list before one is chosen. */
const NONE_CHOSEN: readonly string[] = [];

/** What the form makes: a new skill for the people of a scope, its fields as a refused create left them where Edit opened it again, or a skill the account manages, changed. */
export type SkillFormSubject =
  | { readonly scope: InstalledSkillScope; readonly left?: SkillForm | undefined }
  | { readonly skill: InstalledSkillSummary };

/** A pasted source asked of the service, and the skill of it chosen, where one was. */
interface Drafting {
  readonly text: string;
  readonly skill?: string;
}

/** A skill read whole, asked as View or Edit opens and again on Try again: answered at once on a failure, never tried again on its own. */
export function installedSkillQueryOptions(skillId: string) {
  return queryOptions({
    queryKey: [QUERY_ROOT.INSTALLED_SKILL, skillId],
    queryFn: () => askAct(ACT_KIND.INSTALLED_SKILLS_READ, { skillId }),
    retry: false,
  });
}

/** A pasted source drafted, asked once and again on Retry: answered at once on a failure, never tried again on its own. */
function skillDraftQueryOptions(workspaceId: string, drafting: Drafting | undefined) {
  return queryOptions({
    queryKey: [QUERY_ROOT.INSTALLED_SKILL_DRAFT, workspaceId, drafting?.text, drafting?.skill],
    queryFn: () =>
      askAct(ACT_KIND.INSTALLED_SKILLS_DRAFT, {
        workspaceId,
        text: drafting?.text ?? "",
        ...(drafting?.skill === undefined ? undefined : { skill: drafting.skill }),
      }),
    retry: false,
    enabled: drafting !== undefined,
  });
}

/** A draft's answer as the form reads it: none while it is out, and a call with no answer as a failed draft. */
function draftView(
  drafted: UseQueryResult<InstalledSkillDraftView>,
): InstalledSkillDraftView | undefined {
  if (drafted.isPending || drafted.isFetching) return undefined;

  if (drafted.isError) return { failure: INSTALLED_SKILL_CALL_FAILURE.UNANSWERED };

  return drafted.data;
}

/** A line the form says of a paste, announced as it lands: an alert where it needs a hand. */
function FormLine({ text, attention }: { text: string; attention: boolean }): React.JSX.Element {
  useAnnounceShown(attention ? ANNOUNCE.ALERT : ANNOUNCE.POLITE, text);

  return (
    <SettingsRowStateLine
      block
      state={attention ? SETTINGS_ROW_STATE.ATTENTION : SETTINGS_ROW_STATE.PLAIN}
    >
      <ReplayMask>{text}</ReplayMask>
    </SettingsRowStateLine>
  );
}

/** Where a pasted source's draft stands, under the instructions: its wait, why it failed, or its skills to choose one from. */
function DraftShown({
  state,
  onRetry,
  onChoose,
}: {
  state: Exclude<DraftState, { readonly kind: typeof DRAFT_STATE.FILLED }>;
  onRetry: () => void;
  onChoose: (skill: string) => void;
}): React.JSX.Element {
  switch (state.kind) {
    case DRAFT_STATE.READING:
      return <FormLine text={state.line} attention={false} />;
    case DRAFT_STATE.FAILED:
      return state.retries ? (
        <ErrorState
          failure={failureShown({
            surface: FAILURE_SURFACE.SKILL_PREVIEW,
            cause: { failure: INSTALLED_SKILL_CALL_FAILURE.UNANSWERED },
          })}
          onRetry={onRetry}
        >
          <ReplayMask>{state.line}</ReplayMask>
        </ErrorState>
      ) : (
        <FormLine text={state.line} attention />
      );
    case DRAFT_STATE.CHOOSE:
      return (
        <ChoiceList
          legend={SKILLS_LINE.CHOOSE}
          select={CHOICE_SELECT.ONE}
          options={state.skills.map((skill) => ({
            value: skill.name,
            label: skill.name,
            detail: skill.description,
            replayMasked: true,
          }))}
          value={NONE_CHOSEN}
          onChange={([picked]) => {
            if (picked !== undefined) onChoose(picked);
          }}
        />
      );
  }
}

/** The instructions as written, or drawn as Markdown. */
function Instructions({
  field,
  form,
  tab,
  disabled,
  onTab,
  onChange,
}: {
  field: FieldControl;
  form: SkillForm;
  tab: InstructionsTab;
  disabled: boolean;
  onTab: (tab: InstructionsTab) => void;
  onChange: (instructions: string) => void;
}): React.JSX.Element {
  return (
    <Stack gap={GAP.ITEM}>
      <ReplayUnmask>
        <ChoiceBar
          label={SKILLS_LINE.INSTRUCTIONS_VIEW}
          items={TABS}
          value={tab}
          look={CHOICE_BAR_LOOK.SEGMENTED}
          onChange={onTab}
        />
      </ReplayUnmask>
      {tab === INSTRUCTIONS_TAB.WRITE ? (
        <TextArea
          field={field}
          value={form.instructions}
          rows={10}
          grow
          font={TEXT_FIELD_FONT.MONO}
          spellCheck={false}
          disabled={disabled}
          placeholder={SKILLS_LINE.INSTRUCTIONS_PLACEHOLDER}
          onChange={onChange}
        />
      ) : form.instructions.trim() === "" ? (
        <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          {SKILLS_LINE.NOTHING_TO_PREVIEW}
        </Text>
      ) : (
        <ReplayMask>
          <MarkdownMessage words={form.instructions} link={null} />
        </ReplayMask>
      )}
    </Stack>
  );
}

/** The dialog New skill and a row's Edit open, over the workspace the page shows. */
export function SkillFormDialog({
  open,
  workspace,
  readerId,
  subject,
  onWritten,
  onEditAgain,
  onClose,
  onExited,
}: {
  /** Whether the card stands; falling, it fades out, then tells its owner it is gone. */
  open: boolean;
  workspace: Workspace;
  /** The signed-in account's id, whose own a create drawn at once is; none draws it, and the create waits. */
  readerId?: string | undefined;
  subject: SkillFormSubject;
  /** The skill the form created or changed. */
  onWritten: (skill: InstalledSkillSummary) => void;
  /** Opens the form again on a create refused after it closed, its fields as they were left. */
  onEditAgain?:
    | ((left: { readonly scope: InstalledSkillScope; readonly form: SkillForm }) => void)
    | undefined;
  onClose: () => void;
  /** Its fade has run and it is gone, which its owner takes it out on. */
  onExited: () => void;
}): React.JSX.Element {
  const editing = "skill" in subject ? subject.skill : undefined;
  const { mutateAsync: sendCreate } = useMutation(actMutation(ACT_KIND.INSTALLED_SKILLS_CREATE));
  const { mutateAsync: sendUpdate } = useMutation(actMutation(ACT_KIND.INSTALLED_SKILLS_UPDATE));

  const [form, setForm] = useState<SkillForm>(
    "scope" in subject ? (subject.left ?? EMPTY_SKILL_FORM) : EMPTY_SKILL_FORM,
  );

  const [scope, setScope] = useState<InstalledSkillScope>(
    "scope" in subject ? subject.scope : INSTALLED_SKILL_SCOPE.PERSONAL,
  );

  const [tab, setTab] = useState<InstructionsTab>(INSTRUCTIONS_TAB.WRITE);
  const [source, setSource] = useState("");
  const [drafting, setDrafting] = useState<Drafting | undefined>(undefined);
  const [leftOut, setLeftOut] = useState(0);

  const writing = useAsyncAction(() =>
    failureLine({ failure: INSTALLED_SKILL_CALL_FAILURE.UNANSWERED }),
  );

  const instant = useInstantWorkspaceWrites(workspace.id);
  // Note that a personal skill belongs to no workspace, so its create is drawn at once where Instant surfaces is on in any of the account's, as its save is.
  const instantAccount = useInstantAccountWrites();
  const refusalToast = useRefusalToast(FAILURE_SURFACE.SKILL_ADD);
  const toast = useToast();

  const nameField = useRef<HTMLInputElement | null>(null);
  const scopes = installScopes(workspace);

  // An installed skill is read as Edit opens, and fills the form once, as React's guide adjusts state to a prop that changed.
  // Note that the skill is read afresh each time Edit opens, and the form waits for that read, since one held from before a save would write the old words back.
  const content = useQuery({
    ...installedSkillQueryOptions(editing?.id ?? ""),
    enabled: editing !== undefined,
    refetchOnMount: "always",
  });

  const read =
    content.data !== undefined && !("failure" in content.data) && !content.isFetching
      ? content.data
      : undefined;

  // Note that the form is filled from the first fresh read and kept through later ones, so a read asked again while the card stands never takes the form from under what is typed.
  const [filled, setFilled] = useState<InstalledSkillContent | undefined>(undefined);

  if (editing !== undefined && read !== undefined && filled === undefined) {
    setFilled(read);
    setForm(formOfInstalled(editing, read));
  }

  // A source's draft, asked by Fill, fills the form as it lands, once.
  const drafted = useQuery(skillDraftQueryOptions(workspace.id, drafting));
  const state = drafting === undefined ? undefined : draftState(draftView(drafted));

  if (state?.kind === DRAFT_STATE.FILLED) {
    setForm(filledFrom(form, state.form));
    setLeftOut(state.leftOut);
    setDrafting(undefined);
  }

  const busy = writing.running;
  // Note that only a draft still being read holds the form back, so one that failed or lists skills to choose leaves it the member's to finish by hand.
  const sendable = formSendable(form) && state?.kind !== DRAFT_STATE.READING;
  const leftOutWords = leftOutLine(leftOut);
  const drops = filled === undefined ? undefined : dropsLine(filled);
  const unread = editing !== undefined && filled === undefined;

  const change = (next: Partial<SkillForm>) => {
    setForm({ ...form, ...next });
    writing.clear();
  };

  const instructions = (next: string) => {
    const asked = instructionsChange(form, form.instructions, next);
    writing.clear();

    if (asked.kind === INSTRUCTIONS_CHANGE.SKILL_FILE) {
      setForm(asked.form);
      setLeftOut(0);
      setDrafting(undefined);

      return;
    }

    setForm({ ...form, instructions: next });
  };

  const fill = () => {
    if (!fillable(source) || busy) return;
    writing.clear();
    setDrafting({ text: source.trim() });
  };

  /**
   * Creates the skill with the card gone at once: it stands in the list as
   * Saving… under a key of its own until the list carries the skill the
   * service made, and a refusal lets it go and says why in a toast whose
   * Edit opens the form again as it was left.
   */
  const createAtOnce = (accountId: string, sent: SkillForm, left: SkillForm) => {
    const key = crypto.randomUUID();
    const { name, description } = skillListFields(sent);
    onClose();
    skillAsked({
      key,
      accountId,
      workspaceId: scope === INSTALLED_SKILL_SCOPE.WORKSPACE ? workspace.id : undefined,
      scope,
      name,
      description,
      at: Date.now(),
    });

    // Note that a refusal is said in the app's own words for it and reported by its reason alone, never the skill's name the service may name.
    const refusedWith = (words: string, cause: unknown) => {
      skillLetGo(key);
      toast({
        words,
        tone: STATUS_TONE.DANGER,
        failure: { surface: FAILURE_SURFACE.SKILL_ADD, cause },
        ...(onEditAgain === undefined
          ? undefined
          : {
              action: {
                label: EDIT_AGAIN,
                onPress: () => onEditAgain({ scope, form: left }),
                replayUnmasked: true,
              },
              persists: true,
            }),
      });
    };

    void sendCreate({ workspaceId: workspace.id, scope, form: sent }).then(
      (answer) => {
        if ("failure" in answer) {
          const reason = { failure: answer.failure };
          refusedWith(failureLine(reason), reason);

          return;
        }

        skillMade(key, answer.skill.id);
        onWritten(answer.skill);
      },
      (cause: unknown) => refusedWith(actFailureWords(cause), cause),
    );
  };

  const send = () => {
    if (!sendable) return;
    const sent = sentForm(form);
    // Note that a draft standing as the write goes is let go, so nothing it lands can change the form under what was sent.
    setDrafting(undefined);

    // Note that under Instant surfaces the host draws a save over its skill at once, so the card goes as Save is pressed, and a refusal, the old fields back, is said in a toast in the app's own words, never the skill's.
    if (instant && editing !== undefined) {
      onClose();
      void sendUpdate({ skillId: editing.id, form: sent })
        .then(
          (answer) => {
            if ("failure" in answer) return rejectedWith(failureLine({ failure: answer.failure }));
            onWritten(answer.skill);

            return DRAWN_AT_ONCE;
          },
          (cause: unknown) => rejectedWith(actFailureWords(cause)),
        )
        .then(refusalToast);

      return;
    }

    // Note that a create's skill stands as Saving… only where its fields pass the service's checks, so words shaped like a credential wait on the service as before.
    const createInstant = scope === INSTALLED_SKILL_SCOPE.PERSONAL ? instantAccount : instant;

    if (
      editing === undefined &&
      readerId !== undefined &&
      createInstant &&
      skillDrawsAtOnce(sent)
    ) {
      createAtOnce(readerId, sent, form);

      return;
    }

    void writing.run(() =>
      (editing === undefined
        ? sendCreate({ workspaceId: workspace.id, scope, form: sent })
        : sendUpdate({ skillId: editing.id, form: sent })
      ).then((answer) => {
        if ("failure" in answer) return failureLine(answer);
        onWritten(answer.skill);
        onClose();

        return undefined;
      }),
    );
  };

  const shownDraft = state === undefined || state.kind === DRAFT_STATE.FILLED ? undefined : state;

  return (
    <Dialog
      open={open}
      title={editing === undefined ? SKILLS_LINE.CREATE_SKILL : SKILLS_LINE.EDIT_SKILL}
      size={DIALOG_SIZE.WIDE}
      // Note that its own words show in a screen recording, but the skill's words, the workspace's name, and a refusal stay masked.
      replayUnmasked
      busy={busy}
      holding={form.name !== "" || form.instructions !== ""}
      initialFocus={nameField}
      onDismiss={onClose}
      onExited={onExited}
      actionsStart={
        editing === undefined && scopes.length > 1 ? (
          <ReplayUnmask>
            <ChoiceBar
              label={SKILLS_LINE.SKILL_FOR}
              items={scopes.map((each) => ({
                value: each.value,
                label: each.label,
                replayMasked: each.value === INSTALLED_SKILL_SCOPE.WORKSPACE,
              }))}
              value={scope}
              look={CHOICE_BAR_LOOK.SEGMENTED}
              disabled={busy}
              onChange={setScope}
            />
          </ReplayUnmask>
        ) : undefined
      }
      actions={
        <DialogActions
          onCancel={onClose}
          act={{
            verb: editing === undefined ? SKILLS_LINE.CREATE : SKILLS_LINE.SAVE,
            tone: DIALOG_TONE.PRIMARY,
            running: editing === undefined ? SKILLS_LINE.CREATING : SKILLS_LINE.SAVING,
            busy,
            disabled: !sendable,
            onPress: send,
          }}
        />
      }
    >
      {unread ? (
        content.isPending || content.isFetching ? (
          <ReplayMask>
            <SpinnerRegion label={`Reading ${editing.name}`} delay />
          </ReplayMask>
        ) : (
          <ErrorState
            failure={unreadShown(FAILURE_SURFACE.SKILL_READ)}
            onRetry={() => void content.refetch()}
          >
            <ReplayMask>
              {content.data !== undefined && "failure" in content.data
                ? failureLine(content.data)
                : SKILLS_LINE.VIEW_FAILED}
            </ReplayMask>
          </ErrorState>
        )
      ) : (
        <Stack gap={GAP.FIELD}>
          <FormField label={SKILLS_LINE.SOURCE} optional>
            {(field) => (
              <Inline gap={GAP.CONTROL} wrap={false} growFirst>
                <TextField
                  field={field}
                  value={source}
                  font={TEXT_FIELD_FONT.MONO}
                  autoCorrect={false}
                  spellCheck={false}
                  disabled={busy}
                  placeholder={SKILLS_LINE.SOURCE_PLACEHOLDER}
                  onEnter={fill}
                  onChange={(next) => {
                    setSource(next);
                    setDrafting(undefined);
                  }}
                />
                <Button
                  variant={BUTTON_VARIANT.OUTLINE}
                  disabled={!fillable(source) || busy}
                  busy={state?.kind === DRAFT_STATE.READING}
                  busyLabel={SKILLS_LINE.READING}
                  onClick={fill}
                >
                  <ReplayUnmask>{SKILLS_LINE.FILL}</ReplayUnmask>
                </Button>
              </Inline>
            )}
          </FormField>
          {shownDraft === undefined || shownDraft.kind === DRAFT_STATE.READING ? null : (
            <DraftShown
              state={shownDraft}
              onRetry={() => void drafted.refetch()}
              onChoose={(skill) => {
                if (!busy) setDrafting({ text: drafting?.text ?? source.trim(), skill });
              }}
            />
          )}
          {leftOutWords === undefined ? null : <FormLine text={leftOutWords} attention={false} />}
          <LabeledRule>
            <ReplayUnmask>{SKILLS_LINE.OR_BY_HAND}</ReplayUnmask>
          </LabeledRule>
          <FormField
            label={SKILLS_LINE.NAME}
            error={replayMaskedError(inputProblem(nameProblem(form)))}
          >
            {(field) => (
              <TextField
                field={field}
                value={form.name}
                autoCorrect={false}
                spellCheck={false}
                disabled={busy}
                ref={nameField}
                onChange={(name) => change({ name })}
              />
            )}
          </FormField>
          <FormField label={SKILLS_LINE.DESCRIPTION} optional>
            {(field) => (
              <TextArea
                field={field}
                value={form.description}
                rows={2}
                grow
                disabled={busy}
                placeholder={SKILLS_LINE.DESCRIPTION_PLACEHOLDER}
                onChange={(description) => change({ description })}
              />
            )}
          </FormField>
          <Checkbox
            checked={form.modelInvocable}
            disabled={busy}
            onChange={(modelInvocable) => change({ modelInvocable })}
          >
            {SKILLS_LINE.AUTOMATIC}
          </Checkbox>
          <FormField
            label={SKILLS_LINE.INSTRUCTIONS}
            error={replayMaskedError(refusedShown(writing.refusal, FAILURE_SURFACE.SKILL_ADD))}
          >
            {(field) => (
              <Instructions
                field={field}
                form={form}
                tab={tab}
                disabled={busy}
                onTab={setTab}
                onChange={instructions}
              />
            )}
          </FormField>
          {drops === undefined ? null : <FormLine text={drops} attention />}
        </Stack>
      )}
    </Dialog>
  );
}
