import type {
  InstalledSkillContent,
  InstalledSkillDraftChoice,
  InstalledSkillSummary,
} from "@repo/features/installed-skill-route-wire";
import { SKILL_PASTE_KIND } from "@repo/features/installed-skill-route-wire";
import {
  INSTALLED_SKILL_CALL_FAILURE,
  type InstalledSkillDraftView,
  type InstalledSkillInstallParams,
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
import { parseSkillPaste } from "@repo/features/skill-paste";
import { addSkillsVerb, failureLine, SKILLS_LINE } from "@repo/features/skills-settings-words";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import {
  ANNOUNCE,
  BUTTON_VARIANT,
  Button,
  CHOICE_BAR_LOOK,
  CHOICE_LOOK,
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
import { useId, useRef, useState } from "react";
import { actFailureWords, askAct } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { failureShown, refusedShown, unreadShown } from "../failure-report.js";
import { MarkdownMessage } from "../markdown-message.js";
import { QUERY_ROOT } from "../query-keys.js";
import { useToast } from "../toast.js";
import { useAnnounceShown } from "../use-announce-shown.js";
import { DRAWN_AT_ONCE, rejectedWith, useRefusalToast } from "./instant-writes.js";
import { replayMaskedError } from "./marks.js";
import { skillAsked, skillLetGo, skillMade } from "./pending-skills.js";

const EDIT_AGAIN = "Edit";

const INSTRUCTIONS_TAB = {
  WRITE: "write",
  PREVIEW: "preview",
} as const;

type InstructionsTab = (typeof INSTRUCTIONS_TAB)[keyof typeof INSTRUCTIONS_TAB];

const TABS = [
  { value: INSTRUCTIONS_TAB.WRITE, label: SKILLS_LINE.WRITE_TAB },
  { value: INSTRUCTIONS_TAB.PREVIEW, label: SKILLS_LINE.PREVIEW_TAB },
] as const;

const NONE_TICKED: readonly string[] = [];

export type SkillFormSubject =
  | { readonly scope: InstalledSkillScope; readonly left?: SkillForm | undefined }
  | { readonly skill: InstalledSkillSummary };

interface Drafting {
  readonly text: string;
  readonly skill?: string;
}

interface Choices {
  readonly text: string;
  readonly skills: readonly InstalledSkillDraftChoice[];
}

function installedSkillQueryOptions(skillId: string) {
  return queryOptions({
    queryKey: [QUERY_ROOT.INSTALLED_SKILL, skillId],
    queryFn: () => askAct(ACT_KIND.INSTALLED_SKILLS_READ, { skillId }),
    retry: false,
  });
}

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

function draftView(
  drafted: UseQueryResult<InstalledSkillDraftView>,
): InstalledSkillDraftView | undefined {
  if (drafted.isPending || drafted.isFetching) return undefined;

  if (drafted.isError) return { failure: INSTALLED_SKILL_CALL_FAILURE.UNANSWERED };

  return drafted.data;
}

function namedTicks(text: string, skills: readonly InstalledSkillDraftChoice[]): readonly string[] {
  const paste = parseSkillPaste(text);

  if (paste.kind !== SKILL_PASTE_KIND.SOURCE) return NONE_TICKED;

  return skills.flatMap((each) => (paste.skills.includes(each.name) ? [each.name] : []));
}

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

function DraftShown({
  state,
  onRetry,
}: {
  state: Extract<
    DraftState,
    { readonly kind: typeof DRAFT_STATE.READING | typeof DRAFT_STATE.FAILED }
  >;
  onRetry: () => void;
}): React.JSX.Element {
  if (state.kind === DRAFT_STATE.READING) return <FormLine text={state.line} attention={false} />;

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
}

function SkillPicks({
  choices,
  ticked,
  disabled,
  onTick,
}: {
  choices: Choices;
  ticked: readonly string[];
  disabled: boolean;
  onTick: (ticked: readonly string[]) => void;
}): React.JSX.Element {
  const every = choices.skills.map((skill) => skill.name);
  const all = ticked.length === every.length;

  return (
    <FormField label={SKILLS_LINE.PICK_SKILLS} description={SKILLS_LINE.PICK_HINT}>
      {(field) => (
        <Stack gap={GAP.CONTROL}>
          <Checkbox
            checked={all}
            mixed={!all && ticked.length > 0}
            disabled={disabled}
            onChange={(on) => onTick(on ? every : NONE_TICKED)}
          >
            {SKILLS_LINE.SELECT_ALL}
          </Checkbox>
          <ChoiceList
            legend={SKILLS_LINE.PICK_SKILLS}
            describedBy={field["aria-describedby"]}
            select={CHOICE_SELECT.MANY}
            look={CHOICE_LOOK.MARKED}
            disabled={disabled}
            options={choices.skills.map((skill) => ({
              value: skill.name,
              label: skill.name,
              detail: skill.description,
              replayMasked: true,
            }))}
            value={ticked}
            onChange={onTick}
          />
        </Stack>
      )}
    </FormField>
  );
}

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
  const panelId = useId();

  const tabIds = {
    [INSTRUCTIONS_TAB.WRITE]: useId(),
    [INSTRUCTIONS_TAB.PREVIEW]: useId(),
  };

  return (
    <Stack gap={GAP.ITEM}>
      <ReplayUnmask>
        <ChoiceBar
          label={SKILLS_LINE.INSTRUCTIONS_VIEW}
          items={TABS}
          value={tab}
          look={CHOICE_BAR_LOOK.UNDERLINE}
          panels={(each) => ({ tab: tabIds[each], panel: panelId })}
          onChange={onTab}
        />
      </ReplayUnmask>
      <div
        id={panelId}
        role="tabpanel"
        aria-labelledby={tabIds[tab]}
        tabIndex={tab === INSTRUCTIONS_TAB.PREVIEW ? 0 : undefined}
      >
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
      </div>
    </Stack>
  );
}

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
  open: boolean;
  workspace: Workspace;
  readerId?: string | undefined;
  subject: SkillFormSubject;
  onWritten: (skill: InstalledSkillSummary) => void;
  onEditAgain?:
    | ((left: { readonly scope: InstalledSkillScope; readonly form: SkillForm }) => void)
    | undefined;
  onClose: () => void;
  onExited: () => void;
}): React.JSX.Element {
  const editing = "skill" in subject ? subject.skill : undefined;
  const { mutateAsync: sendCreate } = useMutation(actMutation(ACT_KIND.INSTALLED_SKILLS_CREATE));
  const { mutateAsync: sendUpdate } = useMutation(actMutation(ACT_KIND.INSTALLED_SKILLS_UPDATE));
  const { mutateAsync: sendInstall } = useMutation(actMutation(ACT_KIND.INSTALLED_SKILLS_INSTALL));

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
  const [choices, setChoices] = useState<Choices | undefined>(undefined);
  const [ticked, setTicked] = useState<readonly string[]>(NONE_TICKED);

  const writing = useAsyncAction(() =>
    failureLine({ failure: INSTALLED_SKILL_CALL_FAILURE.UNANSWERED }),
  );

  const refusalToast = useRefusalToast(FAILURE_SURFACE.SKILL_ADD);
  const toast = useToast();

  const nameField = useRef<HTMLInputElement | null>(null);
  const scopes = installScopes(workspace);

  const content = useQuery({
    ...installedSkillQueryOptions(editing?.id ?? ""),
    enabled: editing !== undefined,
    refetchOnMount: "always",
  });

  const read =
    content.data !== undefined && !("failure" in content.data) && !content.isFetching
      ? content.data
      : undefined;

  const [filled, setFilled] = useState<InstalledSkillContent | undefined>(undefined);

  if (editing !== undefined && read !== undefined && filled === undefined) {
    setFilled(read);
    setForm(formOfInstalled(editing, read));
  }

  const drafted = useQuery(skillDraftQueryOptions(workspace.id, drafting));
  const state = drafting === undefined ? undefined : draftState(draftView(drafted));

  if (state?.kind === DRAFT_STATE.FILLED) {
    setForm(filledFrom(form, state.form));
    setLeftOut(state.leftOut);
    setDrafting(undefined);
  }

  if (state?.kind === DRAFT_STATE.CHOOSE && drafting !== undefined) {
    setChoices({ text: drafting.text, skills: state.skills });
    setTicked(namedTicks(drafting.text, state.skills));
    setDrafting(undefined);
  }

  const busy = writing.running;
  const adding = choices !== undefined && ticked.length > 1;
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
    setChoices(undefined);
    setTicked(NONE_TICKED);
    setDrafting({ text: source.trim() });
  };

  const tick = (next: readonly string[]) => {
    if (busy || choices === undefined) return;
    const [only] = next;
    writing.clear();
    setTicked(next);
    setDrafting(
      next.length === 1 && only !== undefined ? { text: choices.text, skill: only } : undefined,
    );
  };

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

  const addAtOnce = (
    accountId: string,
    request: InstalledSkillInstallParams,
    picked: readonly InstalledSkillDraftChoice[],
  ) => {
    onClose();

    const keys = new Map(
      picked.map((each) => {
        const key = crypto.randomUUID();
        skillAsked({
          key,
          accountId,
          workspaceId: scope === INSTALLED_SKILL_SCOPE.WORKSPACE ? workspace.id : undefined,
          scope,
          name: each.name,
          description: each.description ?? "",
          at: Date.now(),
        });

        return [each.name, key] as const;
      }),
    );

    const refusedWith = (words: string, cause: unknown) => {
      for (const key of keys.values()) skillLetGo(key);
      toast({
        words,
        tone: STATUS_TONE.DANGER,
        failure: { surface: FAILURE_SURFACE.SKILL_ADD, cause },
      });
    };

    void sendInstall(request).then(
      (answer) => {
        if ("failure" in answer) {
          refusedWith(failureLine(answer), { failure: answer.failure });

          return;
        }

        for (const made of answer.skills) {
          const key = keys.get(made.name);
          keys.delete(made.name);

          if (key !== undefined) skillMade(key, made.id);
          onWritten(made);
        }

        for (const key of keys.values()) skillLetGo(key);
      },
      (cause: unknown) => refusedWith(actFailureWords(cause), cause),
    );
  };

  const addPicked = () => {
    if (choices === undefined) return;
    const picked = choices.skills.filter((each) => ticked.includes(each.name));

    const request = {
      workspaceId: workspace.id,
      scope,
      text: choices.text,
      skills: picked.map((each) => each.name),
    };

    if (readerId !== undefined) {
      addAtOnce(readerId, request, picked);

      return;
    }

    void writing.run(() =>
      sendInstall(request).then((answer) => {
        if ("failure" in answer) return failureLine(answer);

        for (const made of answer.skills) onWritten(made);
        onClose();

        return undefined;
      }),
    );
  };

  const send = () => {
    if (!sendable) return;
    const sent = sentForm(form);
    setDrafting(undefined);

    if (editing !== undefined) {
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

    if (readerId !== undefined && skillDrawsAtOnce(sent)) {
      createAtOnce(readerId, sent, form);

      return;
    }

    void writing.run(() =>
      sendCreate({ workspaceId: workspace.id, scope, form: sent }).then((answer) => {
        if ("failure" in answer) return failureLine(answer);
        onWritten(answer.skill);
        onClose();

        return undefined;
      }),
    );
  };

  const shownDraft =
    state?.kind === DRAFT_STATE.READING || state?.kind === DRAFT_STATE.FAILED ? state : undefined;

  return (
    <Dialog
      open={open}
      title={editing === undefined ? SKILLS_LINE.CREATE_SKILL : SKILLS_LINE.EDIT_SKILL}
      size={DIALOG_SIZE.WIDE}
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
          act={
            adding
              ? {
                  verb: addSkillsVerb(ticked.length),
                  tone: DIALOG_TONE.PRIMARY,
                  running: SKILLS_LINE.ADDING,
                  busy,
                  onPress: addPicked,
                }
              : {
                  verb: editing === undefined ? SKILLS_LINE.CREATE : SKILLS_LINE.SAVE,
                  tone: DIALOG_TONE.PRIMARY,
                  running: editing === undefined ? SKILLS_LINE.CREATING : SKILLS_LINE.SAVING,
                  busy,
                  disabled: !sendable,
                  onPress: send,
                }
          }
        />
      }
    >
      {unread ? (
        content.isPending || content.isFetching ? (
          <ReplayMask>
            <SpinnerRegion label={`Loading ${editing.name}`} delay />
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
                    setChoices(undefined);
                    setTicked(NONE_TICKED);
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
          {choices === undefined ? null : (
            <SkillPicks choices={choices} ticked={ticked} disabled={busy} onTick={tick} />
          )}
          {shownDraft === undefined ||
          (shownDraft.kind === DRAFT_STATE.READING && choices === undefined) ? null : (
            <DraftShown state={shownDraft} onRetry={() => void drafted.refetch()} />
          )}
          {adding ? (
            writing.refusal === undefined ? null : (
              <FormLine text={writing.refusal} attention />
            )
          ) : (
            <>
              {leftOutWords === undefined ? null : (
                <FormLine text={leftOutWords} attention={false} />
              )}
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
            </>
          )}
        </Stack>
      )}
    </Dialog>
  );
}
