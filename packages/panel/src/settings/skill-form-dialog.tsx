import type {
  InstalledSkillCandidate,
  InstalledSkillContent,
  InstalledSkillSummary,
} from "@repo/features/installed-skill-route-wire";
import { SKILL_PASTE_KIND } from "@repo/features/installed-skill-route-wire";
import {
  INSTALLED_SKILL_CALL_FAILURE,
  type InstalledSkillInstallParams,
  type InstalledSkillPreviewView,
} from "@repo/features/installed-skill-view";
import {
  INSTALLED_SKILL_SCOPE,
  type InstalledSkillScope,
} from "@repo/features/installed-skill-wire";
import { skillDrawsAtOnce, skillListFields } from "@repo/features/pending-skills-model";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { EMPTY_SKILL_FORM, type SkillForm } from "@repo/features/skill-form";
import {
  dropsLine,
  fillable,
  formOfInstalled,
  formSendable,
  INSTRUCTIONS_CHANGE,
  installScopes,
  instructionsChange,
  nameProblem,
  sentForm,
} from "@repo/features/skill-form-model";
import { parseSkillPaste } from "@repo/features/skill-paste";
import {
  addSkillsVerb,
  failureLine,
  noSkillsIn,
  SKILLS_LINE,
} from "@repo/features/skills-settings-words";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import {
  ANNOUNCE,
  BUTTON_VARIANT,
  Button,
  CHIP_LOOK,
  CHOICE_BAR_LOOK,
  CHOICE_LOOK,
  CHOICE_SELECT,
  Checkbox,
  Chip,
  ChipName,
  ChoiceBar,
  ChoiceList,
  DIALOG_SIZE,
  DIALOG_TONE,
  Dialog,
  DialogActions,
  dropBelowStart,
  ErrorState,
  FormField,
  GAP,
  Inline,
  Menu,
  SETTINGS_ROW_STATE,
  SettingsRowStateLine,
  SpinnerRegion,
  STATUS_TONE,
  Stack,
  TEXT_FIELD_FONT,
  TextArea,
  TextField,
  useMenu,
} from "@repo/ui";
import { inputProblem } from "@repo/ui/reported-failure";
import { ReplayMask, ReplayUnmask } from "@repo/ui/session-replay-marks";
import { useAsyncAction } from "@repo/ui/use-async-action";
import { queryOptions, type UseQueryResult, useMutation, useQuery } from "@tanstack/react-query";
import { useId, useRef, useState } from "react";
import { actFailureWords, askAct } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { OWNER_MARK_SIZE, OwnerMark } from "../desktop/automation-owner.js";
import { refusedShown, unreadShown } from "../failure-report.js";
import { PromptEditor } from "../prompt-editor.js";
import { QUERY_ROOT } from "../query-keys.js";
import { useToast } from "../toast.js";
import { useAnnounceShown } from "../use-announce-shown.js";
import { DRAWN_AT_ONCE, rejectedWith, useRefusalToast } from "./instant-writes.js";
import { replayMaskedError } from "./marks.js";
import { skillAsked, skillLetGo, skillMade } from "./pending-skills.js";

const EDIT_AGAIN = "Edit";

const WORKSPACE_FALLBACK = "Workspace";

const CREATE_MODE = {
  LINK: "link",
  BY_HAND: "by-hand",
} as const;

type CreateMode = (typeof CREATE_MODE)[keyof typeof CREATE_MODE];

const MODES = [
  { value: CREATE_MODE.LINK, label: SKILLS_LINE.FROM_LINK },
  { value: CREATE_MODE.BY_HAND, label: SKILLS_LINE.BY_HAND },
] as const;

const OFFERED = {
  READING: "reading",
  LINE: "line",
  SOURCE: "source",
} as const;

type Offered =
  | { readonly kind: typeof OFFERED.READING }
  | { readonly kind: typeof OFFERED.LINE; readonly line: string }
  | {
      readonly kind: typeof OFFERED.SOURCE;
      readonly text: string;
      readonly sha: string;
      readonly skills: readonly InstalledSkillCandidate[];
    };

const NONE_TICKED: readonly string[] = [];

export type SkillFormSubject =
  | { readonly scope: InstalledSkillScope; readonly left?: SkillForm | undefined }
  | { readonly skill: InstalledSkillSummary };

function installedSkillQueryOptions(skillId: string) {
  return queryOptions({
    queryKey: [QUERY_ROOT.INSTALLED_SKILL, skillId],
    queryFn: () => askAct(ACT_KIND.INSTALLED_SKILLS_READ, { skillId }),
    retry: false,
  });
}

function skillPreviewQueryOptions(workspaceId: string, text: string | undefined) {
  return queryOptions({
    queryKey: [QUERY_ROOT.INSTALLED_SKILL_PREVIEW, workspaceId, text],
    queryFn: () => askAct(ACT_KIND.INSTALLED_SKILLS_PREVIEW, { workspaceId, text: text ?? "" }),
    retry: false,
    enabled: text !== undefined,
  });
}

function offeredOf(text: string, view: InstalledSkillPreviewView): Offered {
  if ("failure" in view) return { kind: OFFERED.LINE, line: failureLine(view) };

  if (view.kind !== SKILL_PASTE_KIND.SOURCE) {
    return { kind: OFFERED.LINE, line: SKILLS_LINE.LINK_ONLY };
  }

  if (view.skills.length === 0) {
    return { kind: OFFERED.LINE, line: noSkillsIn(view.owner, view.repo) };
  }

  const paste = parseSkillPaste(text);
  const asked = paste.kind === SKILL_PASTE_KIND.SOURCE ? paste.skills : [];
  const named = view.skills.filter((each) => asked.includes(each.name));

  return {
    kind: OFFERED.SOURCE,
    text,
    sha: view.sha,
    skills: named.length === 0 ? view.skills : named,
  };
}

function offeredNow(
  text: string | undefined,
  previewed: UseQueryResult<InstalledSkillPreviewView>,
): Offered | undefined {
  if (text === undefined) return undefined;

  if (previewed.isPending || previewed.isFetching) return { kind: OFFERED.READING };

  if (previewed.isError) {
    return {
      kind: OFFERED.LINE,
      line: failureLine({ failure: INSTALLED_SKILL_CALL_FAILURE.UNANSWERED }),
    };
  }

  return offeredOf(text, previewed.data);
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

function SkillPicks({
  skills,
  ticked,
  disabled,
  onTick,
}: {
  skills: readonly InstalledSkillCandidate[];
  ticked: readonly string[];
  disabled: boolean;
  onTick: (ticked: readonly string[]) => void;
}): React.JSX.Element {
  const every = skills.map((skill) => skill.name);
  const all = ticked.length === every.length;

  return (
    <Stack gap={GAP.CONTROL}>
      {skills.length > 1 ? (
        <Checkbox
          checked={all}
          mixed={!all && ticked.length > 0}
          disabled={disabled}
          onChange={(on) => onTick(on ? every : NONE_TICKED)}
        >
          {SKILLS_LINE.SELECT_ALL}
        </Checkbox>
      ) : null}
      <ChoiceList
        legend={SKILLS_LINE.PICK_SKILLS}
        select={CHOICE_SELECT.MANY}
        look={CHOICE_LOOK.MARKED}
        disabled={disabled}
        options={skills.map((skill) => ({
          value: skill.name,
          label: skill.name,
          detail: skill.description,
          replayMasked: true,
        }))}
        value={ticked}
        onChange={onTick}
      />
    </Stack>
  );
}

function FromLink({
  source,
  offered,
  ticked,
  busy,
  refusal,
  sourceField,
  onSource,
  onFill,
  onTick,
}: {
  source: string;
  offered: Offered | undefined;
  ticked: readonly string[];
  busy: boolean;
  refusal: string | undefined;
  sourceField: React.RefObject<HTMLInputElement | null>;
  onSource: (source: string) => void;
  onFill: () => void;
  onTick: (ticked: readonly string[]) => void;
}): React.JSX.Element {
  return (
    <Stack gap={GAP.FIELD}>
      <FormField label={SKILLS_LINE.LINK}>
        {(field) => (
          <Inline gap={GAP.CONTROL} wrap={false} growFirst>
            <TextField
              field={field}
              value={source}
              font={TEXT_FIELD_FONT.MONO}
              autoCorrect={false}
              spellCheck={false}
              disabled={busy}
              ref={sourceField}
              placeholder={SKILLS_LINE.SOURCE_PLACEHOLDER}
              onEnter={onFill}
              onChange={onSource}
            />
            <Button
              variant={BUTTON_VARIANT.OUTLINE}
              disabled={!fillable(source) || busy}
              busy={offered?.kind === OFFERED.READING}
              busyLabel={SKILLS_LINE.READING}
              onClick={onFill}
            >
              <ReplayUnmask>{SKILLS_LINE.FILL}</ReplayUnmask>
            </Button>
          </Inline>
        )}
      </FormField>
      {offered?.kind === OFFERED.LINE ? <FormLine text={offered.line} attention /> : null}
      {offered?.kind === OFFERED.SOURCE ? (
        <SkillPicks skills={offered.skills} ticked={ticked} disabled={busy} onTick={onTick} />
      ) : null}
      {refusal === undefined ? null : <FormLine text={refusal} attention />}
    </Stack>
  );
}

function ByHand({
  form,
  busy,
  refusal,
  drops,
  nameField,
  onChange,
  onInstructions,
  onPasteText,
  onSave,
}: {
  form: SkillForm;
  busy: boolean;
  refusal: string | undefined;
  drops: string | undefined;
  nameField: React.RefObject<HTMLInputElement | null>;
  onChange: (next: Partial<SkillForm>) => void;
  onInstructions: (instructions: string) => void;
  onPasteText: (plain: string) => boolean;
  onSave: () => void;
}): React.JSX.Element {
  return (
    <Stack gap={GAP.FIELD}>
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
            onChange={(name) => onChange({ name })}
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
            onChange={(description) => onChange({ description })}
          />
        )}
      </FormField>
      <Checkbox
        checked={form.modelInvocable}
        disabled={busy}
        onChange={(modelInvocable) => onChange({ modelInvocable })}
      >
        {SKILLS_LINE.AUTOMATIC}
      </Checkbox>
      <FormField
        label={SKILLS_LINE.INSTRUCTIONS}
        error={replayMaskedError(refusedShown(refusal, FAILURE_SURFACE.SKILL_ADD))}
      >
        {(field) => (
          <PromptEditor
            field={field}
            value={form.instructions}
            rows={8}
            disabled={busy}
            placeholder={SKILLS_LINE.INSTRUCTIONS_PLACEHOLDER}
            onChange={onInstructions}
            onPasteText={onPasteText}
            onSave={onSave}
          />
        )}
      </FormField>
      {drops === undefined ? null : <FormLine text={drops} attention />}
    </Stack>
  );
}

function useFromLink({
  workspace,
  scope,
  readerId,
  running,
  onWritten,
  onClose,
  run,
}: {
  workspace: Workspace;
  scope: InstalledSkillScope;
  readerId: string | undefined;
  running: boolean;
  onWritten: (skill: InstalledSkillSummary) => void;
  onClose: () => void;
  run: (act: () => Promise<string | undefined>) => void;
}) {
  const { mutateAsync: sendInstall } = useMutation(actMutation(ACT_KIND.INSTALLED_SKILLS_INSTALL));
  const toast = useToast();
  const [source, setSource] = useState("");
  const [asked, setAsked] = useState<string | undefined>(undefined);
  const [ticked, setTicked] = useState<readonly string[]>(NONE_TICKED);
  const [tickedFor, setTickedFor] = useState<string | undefined>(undefined);
  const offered = offeredNow(asked, useQuery(skillPreviewQueryOptions(workspace.id, asked)));

  if (offered?.kind === OFFERED.SOURCE && tickedFor !== offered.text) {
    setTickedFor(offered.text);
    setTicked(offered.skills.map((each) => each.name));
  }

  const picked =
    offered?.kind === OFFERED.SOURCE
      ? offered.skills.filter((each) => ticked.includes(each.name))
      : [];

  const addAtOnce = (accountId: string, request: InstalledSkillInstallParams) => {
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

  const add = () => {
    if (offered?.kind !== OFFERED.SOURCE || picked.length === 0 || running) return;

    const request = {
      workspaceId: workspace.id,
      scope,
      text: offered.text,
      sha: offered.sha,
      skills: picked.map((each) => each.name),
    };

    if (readerId !== undefined) {
      addAtOnce(readerId, request);

      return;
    }

    run(() =>
      sendInstall(request).then((answer) => {
        if ("failure" in answer) return failureLine(answer);

        for (const made of answer.skills) onWritten(made);
        onClose();

        return undefined;
      }),
    );
  };

  return {
    source,
    offered,
    ticked,
    count: picked.length,
    add,
    fill: () => {
      if (fillable(source) && !running) setAsked(source.trim());
    },
    tick: (next: readonly string[]) => {
      if (!running) setTicked(next);
    },
    changeSource: (next: string) => {
      setSource(next);
      setAsked(undefined);
    },
  };
}

function ScopePicker({
  workspace,
  scope,
  disabled,
  onScope,
}: {
  workspace: Workspace;
  scope: InstalledSkillScope;
  disabled: boolean;
  onScope: (scope: InstalledSkillScope) => void;
}): React.JSX.Element {
  const menu = useMenu(true);
  const workspaceLabel = workspace.name.trim() === "" ? WORKSPACE_FALLBACK : workspace.name;

  const options = [
    { value: INSTALLED_SKILL_SCOPE.PERSONAL, label: SKILLS_LINE.ONLY_YOU, masked: false },
    { value: INSTALLED_SKILL_SCOPE.WORKSPACE, label: workspaceLabel, masked: true },
  ] as const;

  const chosen = options.find((each) => each.value === scope) ?? options[0];

  return (
    <>
      <ReplayUnmask>
        <Chip
          look={CHIP_LOOK.FIELD}
          chevron
          disabled={disabled}
          aria-label={`${SKILLS_LINE.SKILL_FOR}: ${chosen.label}`}
          {...menu.trigger(dropBelowStart)}
        >
          <ReplayMask>
            <OwnerMark
              owner={chosen.value}
              workspace={workspace}
              mine
              size={OWNER_MARK_SIZE.INLINE}
            />
          </ReplayMask>
          <ChipName>
            {chosen.masked ? <ReplayMask>{chosen.label}</ReplayMask> : chosen.label}
          </ChipName>
        </Chip>
      </ReplayUnmask>
      {menu.drawn === undefined ? null : (
        <Menu
          label={SKILLS_LINE.SKILL_FOR}
          menu={menu.drawn}
          replayUnmasked
          groups={[
            options.map((each) => ({
              label: each.label,
              replayMasked: each.masked,
              icon: (
                <ReplayMask>
                  <OwnerMark
                    owner={each.value}
                    workspace={workspace}
                    mine
                    size={OWNER_MARK_SIZE.ROW}
                  />
                </ReplayMask>
              ),
              checked: each.value === scope,
              onSelect: () => onScope(each.value),
            })),
          ]}
          onClose={menu.close}
        />
      )}
    </>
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
  const left = "scope" in subject ? subject.left : undefined;
  const { mutateAsync: sendCreate } = useMutation(actMutation(ACT_KIND.INSTALLED_SKILLS_CREATE));
  const { mutateAsync: sendUpdate } = useMutation(actMutation(ACT_KIND.INSTALLED_SKILLS_UPDATE));
  const [form, setForm] = useState<SkillForm>(left ?? EMPTY_SKILL_FORM);

  const [scope, setScope] = useState<InstalledSkillScope>(
    "scope" in subject ? subject.scope : INSTALLED_SKILL_SCOPE.PERSONAL,
  );

  const [mode, setMode] = useState<CreateMode>(
    editing === undefined && left === undefined ? CREATE_MODE.LINK : CREATE_MODE.BY_HAND,
  );

  const writing = useAsyncAction(() =>
    failureLine({ failure: INSTALLED_SKILL_CALL_FAILURE.UNANSWERED }),
  );

  const refusalToast = useRefusalToast(FAILURE_SURFACE.SKILL_ADD);
  const toast = useToast();
  const nameField = useRef<HTMLInputElement | null>(null);
  const sourceField = useRef<HTMLInputElement | null>(null);
  const [firstMode] = useState(mode);
  const scopes = installScopes(workspace);
  const modePanelId = useId();

  const modeTabIds = {
    [CREATE_MODE.LINK]: useId(),
    [CREATE_MODE.BY_HAND]: useId(),
  };

  const link = useFromLink({
    workspace,
    scope,
    readerId,
    running: writing.running,
    onWritten,
    onClose,
    run: (act) => void writing.run(act),
  });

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

  const busy = writing.running;
  const linking = editing === undefined && mode === CREATE_MODE.LINK;
  const drops = filled === undefined ? undefined : dropsLine(filled);
  const unread = editing !== undefined && filled === undefined;

  const change = (next: Partial<SkillForm>) => {
    setForm({ ...form, ...next });
    writing.clear();
  };

  const instructions = (next: string) => {
    const asked = instructionsChange(form, form.instructions, next);
    writing.clear();
    setForm(
      asked.kind === INSTRUCTIONS_CHANGE.SKILL_FILE ? asked.form : { ...form, instructions: next },
    );
  };

  const pasteSkillFile = (plain: string): boolean => {
    const asked = instructionsChange(form, form.instructions, plain);

    if (asked.kind !== INSTRUCTIONS_CHANGE.SKILL_FILE) return false;
    writing.clear();
    setForm(asked.form);

    return true;
  };

  const createAtOnce = (accountId: string, sent: SkillForm, kept: SkillForm) => {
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
                onPress: () => onEditAgain({ scope, form: kept }),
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
    if (!formSendable(form)) return;
    const sent = sentForm(form);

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

  return (
    <Dialog
      open={open}
      title={editing === undefined ? SKILLS_LINE.CREATE_SKILL : SKILLS_LINE.EDIT_SKILL}
      size={DIALOG_SIZE.WIDE}
      replayUnmasked
      busy={busy}
      holding={form.name !== "" || form.instructions !== ""}
      initialFocus={firstMode === CREATE_MODE.LINK ? sourceField : nameField}
      onDismiss={onClose}
      onExited={onExited}
      actionsStart={
        editing === undefined && scopes.length > 1 ? (
          <ScopePicker workspace={workspace} scope={scope} disabled={busy} onScope={setScope} />
        ) : undefined
      }
      actions={
        <DialogActions
          onCancel={onClose}
          act={
            linking
              ? {
                  verb: addSkillsVerb(Math.max(link.count, 1)),
                  tone: DIALOG_TONE.PRIMARY,
                  running: SKILLS_LINE.ADDING,
                  busy,
                  disabled: link.count === 0,
                  onPress: link.add,
                }
              : {
                  verb: editing === undefined ? SKILLS_LINE.CREATE : SKILLS_LINE.SAVE,
                  tone: DIALOG_TONE.PRIMARY,
                  running: editing === undefined ? SKILLS_LINE.CREATING : SKILLS_LINE.SAVING,
                  busy,
                  disabled: !formSendable(form),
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
      ) : editing === undefined ? (
        <Stack gap={GAP.FIELD}>
          <div className="border-b border-border">
            <ReplayUnmask>
              <ChoiceBar
                label={SKILLS_LINE.HOW}
                items={MODES}
                value={mode}
                look={CHOICE_BAR_LOOK.UNDERLINE}
                panels={(each) => ({ tab: modeTabIds[each], panel: modePanelId })}
                disabled={busy}
                onChange={(next) => {
                  writing.clear();
                  setMode(next);
                }}
              />
            </ReplayUnmask>
          </div>
          <div id={modePanelId} role="tabpanel" aria-labelledby={modeTabIds[mode]}>
            {linking ? (
              <FromLink
                source={link.source}
                offered={link.offered}
                ticked={link.ticked}
                busy={busy}
                refusal={writing.refusal}
                sourceField={sourceField}
                onSource={(next) => {
                  writing.clear();
                  link.changeSource(next);
                }}
                onFill={link.fill}
                onTick={link.tick}
              />
            ) : (
              <ByHand
                form={form}
                busy={busy}
                refusal={writing.refusal}
                drops={drops}
                nameField={nameField}
                onChange={change}
                onInstructions={instructions}
                onPasteText={pasteSkillFile}
                onSave={send}
              />
            )}
          </div>
        </Stack>
      ) : (
        <ByHand
          form={form}
          busy={busy}
          refusal={writing.refusal}
          drops={drops}
          nameField={nameField}
          onChange={change}
          onInstructions={instructions}
          onPasteText={pasteSkillFile}
          onSave={send}
        />
      )}
    </Dialog>
  );
}
