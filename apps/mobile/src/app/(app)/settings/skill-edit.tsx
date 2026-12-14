import { signedInAccountId } from "@repo/credentials/snapshot";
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
import { LIVE_READ } from "@repo/features/live-wire";
import { skillDrawsAtOnce, skillListFields } from "@repo/features/pending-skills-model";
import { EMPTY_SKILL_FORM, type SkillForm } from "@repo/features/skill-form";
import {
  DRAFT_STATE,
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
import { loadingWords } from "@repo/features/words";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectAccount, selectWorkspaces } from "@repo/host/app-state-reads";
import { HELD_STANDING, heldRead } from "@repo/host/held-read";
import {
  ActionRow,
  BUZZ,
  ConfirmAsk,
  EmptyState,
  GLYPH,
  ListSection,
  MarkdownPage,
  PickRows,
  SCREEN_GROUND,
  ScopePicker,
  Screen,
  SettingsForm,
  ToggleRow,
  TRY_AGAIN_WORDS,
  useColors,
  WORDS_LOOK,
  WordsField,
} from "@repo/ui-native";
import { type UseQueryResult, useQuery } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { Stack, useLocalSearchParams } from "expo-router";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { useChosenWorkspace } from "../../../chosen-workspace.js";
import { useCloseSheet } from "../../../close-sheet.js";
import { appStateQuery } from "../../../host/app-state-query.js";
import { useHostActs } from "../../../host/host-provider.js";
import { LINK_OPENS, useOpenLink } from "../../../open-link.js";
import {
  skillAsked,
  skillLeftIn,
  skillLeftTaken,
  skillLetGo,
  skillMade,
} from "../../../pending-skills.js";
import { DISCARD_WORDS, useKeptWords } from "../../../use-kept-words.js";
import { useWrite } from "../../../use-write.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

const SKILL_DRAFT_QUERY = "skill-draft";

const SKILL_READ_QUERY = "skill-read";

const TEST_IDS = {
  SOURCE: "skill-source",
  NAME: "skill-name",
  DESCRIPTION: "skill-description",
  INSTRUCTIONS: "skill-instructions",
  AUTOMATIC: "skill-automatic",
} as const;

const UNANSWERED = { failure: INSTALLED_SKILL_CALL_FAILURE.UNANSWERED } as const;

interface Drafting {
  readonly text: string;
  readonly skill?: string;
}

function draftView(
  drafted: UseQueryResult<InstalledSkillDraftView>,
): InstalledSkillDraftView | undefined {
  if (drafted.isPending || drafted.isFetching) return undefined;

  if (drafted.isError) return UNANSWERED;

  return drafted.data;
}

function heldSkill(workspaceId: string, skillId: string) {
  return (state: AppStateSnapshot) => {
    const read = state[LIVE_READ.INSTALLED_SKILLS][workspaceId];

    return read?.kept === true ? undefined : read?.rows?.find((each) => each.id === skillId);
  };
}

export default function SkillEditScreen() {
  const { skill } = useLocalSearchParams<{ skill?: string }>();
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const { chosen } = useChosenWorkspace(workspaces);

  if (chosen === undefined) return null;

  return skill === undefined ? (
    <SkillForms key={chosen.id} workspace={chosen} editing={undefined} />
  ) : (
    <EditSkill key={`${chosen.id}:${skill}`} workspace={chosen} skillId={skill} />
  );
}

function EditSkill({
  workspace,
  skillId,
}: {
  readonly workspace: Workspace;
  readonly skillId: string;
}) {
  const acts = useHostActs();

  const { data: summary } = useQuery({
    ...appStateQuery,
    select: useCallback(heldSkill(workspace.id, skillId), [workspace.id, skillId]),
  });

  const { data: skillsStanding } = useQuery({
    ...appStateQuery,
    select: useCallback(
      (state: AppStateSnapshot) =>
        heldRead(state[LIVE_READ.INSTALLED_SKILLS][workspace.id]).standing,
      [workspace.id],
    ),
  });

  const read = useQuery({
    queryKey: [SKILL_READ_QUERY, skillId],
    queryFn: () => acts[ACT_KIND.INSTALLED_SKILLS_READ]({ skillId }),
    retry: false,
    gcTime: 0,
    refetchOnMount: "always",
    enabled: summary !== undefined,
  });

  const content =
    read.data !== undefined && !("failure" in read.data) && !read.isFetching
      ? read.data
      : undefined;

  const [held, setHeld] = useState<
    { readonly summary: InstalledSkillSummary; readonly content: InstalledSkillContent } | undefined
  >(undefined);

  if (held === undefined && summary !== undefined && content !== undefined) {
    setHeld({ summary, content });
  }

  if (held !== undefined) return <SkillForms workspace={workspace} editing={held} />;

  const failed = read.isError || (read.data !== undefined && "failure" in read.data);

  if (summary === undefined && skillsStanding === HELD_STANDING.LIVE) {
    return (
      <Screen ground={SCREEN_GROUND.GROUPED}>
        <EmptyState title={SKILLS_LINE.GONE} symbol={GLYPH.SKILL} />
      </Screen>
    );
  }

  if (!failed && summary === undefined && skillsStanding === HELD_STANDING.KEPT) {
    return (
      <Screen ground={SCREEN_GROUND.GROUPED}>
        <EmptyState
          title={loadingWords("the skill")}
          symbol={GLYPH.SKILL}
          action={{
            label: TRY_AGAIN_WORDS,
            onPress: () =>
              void acts[ACT_KIND.INSTALLED_SKILLS_RETRY]({ workspaceId: workspace.id }).catch(
                (cause: unknown) => console.error("Failed to refetch skills.", cause),
              ),
          }}
        />
      </Screen>
    );
  }

  return (
    <Screen ground={SCREEN_GROUND.GROUPED}>
      {failed ? (
        <EmptyState
          title={SKILLS_LINE.VIEW_FAILED}
          symbol={GLYPH.FAILED}
          readFailed
          retry={() => void read.refetch()}
        />
      ) : (
        <EmptyState
          title={loadingWords(summary?.name ?? "the skill")}
          symbol={GLYPH.SKILL}
          loading
        />
      )}
    </Screen>
  );
}

function SkillForms({
  workspace,
  editing,
}: {
  readonly workspace: Workspace;
  readonly editing:
    | { readonly summary: InstalledSkillSummary; readonly content: InstalledSkillContent }
    | undefined;
}) {
  const colors = useColors();
  const close = useCloseSheet();
  const acts = useHostActs();
  const write = useWrite();
  const openLink = useOpenLink(undefined, LINK_OPENS.OUT_OF_SHEET);

  const { data: account } = useQuery({ ...appStateQuery, select: selectAccount });
  const readerId = account === undefined ? undefined : signedInAccountId(account);

  const [leftOver] = useState(() =>
    editing === undefined && readerId !== undefined
      ? skillLeftIn(readerId, workspace.id)
      : undefined,
  );

  useEffect(() => {
    if (leftOver !== undefined) skillLeftTaken(leftOver);
  }, [leftOver]);

  const [form, setForm] = useState<SkillForm>(() =>
    editing === undefined
      ? (leftOver?.form ?? EMPTY_SKILL_FORM)
      : formOfInstalled(editing.summary, editing.content),
  );

  const [scope, setScope] = useState<InstalledSkillScope>(
    leftOver?.scope ?? INSTALLED_SKILL_SCOPE.PERSONAL,
  );

  const [source, setSource] = useState("");
  const [drafting, setDrafting] = useState<Drafting | undefined>(undefined);
  const [leftOut, setLeftOut] = useState(0);
  const [previewing, setPreviewing] = useState(false);
  const [note, setNote] = useState<string | undefined>(undefined);
  const [sending, setSending] = useState(false);
  const out = useRef(false);
  const standing = useRef(true);

  useEffect(() => {
    standing.current = true;

    return () => {
      standing.current = false;
    };
  }, []);

  const drafted = useQuery({
    queryKey: [SKILL_DRAFT_QUERY, workspace.id, drafting?.text, drafting?.skill],
    queryFn: () =>
      acts[ACT_KIND.INSTALLED_SKILLS_DRAFT]({
        workspaceId: workspace.id,
        text: drafting?.text ?? "",
        ...(drafting?.skill === undefined ? undefined : { skill: drafting.skill }),
      }),
    enabled: drafting !== undefined,
    retry: false,
    gcTime: 0,
  });

  const state = drafting === undefined ? undefined : draftState(draftView(drafted));

  if (state?.kind === DRAFT_STATE.FILLED) {
    setForm(filledFrom(form, state.form));
    setLeftOut(state.leftOut);
    setDrafting(undefined);
  }

  const scopes = installScopes(workspace);
  const sendable = formSendable(form) && state?.kind !== DRAFT_STATE.READING && !sending;
  const kept = useKeptWords(form.name !== "" || form.instructions !== "");
  const verb = editing === undefined ? SKILLS_LINE.CREATE : SKILLS_LINE.SAVE;
  const sendingVerb = editing === undefined ? SKILLS_LINE.CREATING : SKILLS_LINE.SAVING;

  const instructions = (next: string) => {
    const asked = instructionsChange(form, form.instructions, next);
    setNote(undefined);

    if (asked.kind === INSTRUCTIONS_CHANGE.SKILL_FILE) {
      setForm(asked.form);
      setLeftOut(0);
      setDrafting(undefined);

      return;
    }

    setForm({ ...form, instructions: next });
  };

  const fill = () => {
    if (!fillable(source) || sending) return;
    setNote(undefined);
    setDrafting({ text: source.trim() });
  };

  const createAtOnce = (accountId: string, sent: SkillForm) => {
    const key = randomUUID();
    const { name, description } = skillListFields(sent);
    const refused = { accountId, workspaceId: workspace.id, scope, form };
    skillAsked({
      key,
      accountId,
      workspaceId: scope === INSTALLED_SKILL_SCOPE.WORKSPACE ? workspace.id : undefined,
      scope,
      name,
      description,
      at: Date.now(),
    });
    kept.release();
    close();

    void write(
      () =>
        acts[ACT_KIND.INSTALLED_SKILLS_CREATE]({
          workspaceId: workspace.id,
          scope,
          form: sent,
        }).then(
          (answer) => {
            if ("failure" in answer) skillLetGo(key, refused);
            else skillMade(key, answer.skill.id);

            return answer;
          },
          (cause: unknown) => {
            skillLetGo(key, refused);

            throw cause;
          },
        ),
      {
        refused: (answer) =>
          "failure" in answer ? failureLine({ failure: answer.failure }) : undefined,
        unanswered: failureLine(UNANSWERED),
        went: BUZZ.SUCCESS,
      },
    );
  };

  const send = () => {
    if (out.current || !sendable) return;
    out.current = true;
    setSending(true);
    setNote(undefined);
    const sent = sentForm(form);
    setDrafting(undefined);

    if (editing === undefined && readerId !== undefined && skillDrawsAtOnce(sent)) {
      createAtOnce(readerId, sent);

      return;
    }

    void write(
      () =>
        editing === undefined
          ? acts[ACT_KIND.INSTALLED_SKILLS_CREATE]({ workspaceId: workspace.id, scope, form: sent })
          : acts[ACT_KIND.INSTALLED_SKILLS_UPDATE]({ skillId: editing.summary.id, form: sent }),
      {
        refused: (answer) => ("failure" in answer ? failureLine(answer) : undefined),
        unanswered: failureLine(UNANSWERED),
        inPlace: (refusal) => {
          setNote(refusal);
          setPreviewing(false);
        },
        went: BUZZ.SUCCESS,
      },
    ).then((went) => {
      out.current = false;

      if (!standing.current) return;

      if (!went) {
        setSending(false);

        return;
      }

      kept.release();
      close();
    });
  };

  const sourceNote =
    state !== undefined && state.kind !== DRAFT_STATE.CHOOSE && state.kind !== DRAFT_STATE.FILLED
      ? state.line
      : leftOutLine(leftOut);

  const sourceFooter =
    sourceNote === undefined
      ? SKILLS_LINE.OR_BY_HAND
      : `${sourceNote}\n\n${SKILLS_LINE.OR_BY_HAND}`;

  const instructionsFooter =
    note ?? (editing === undefined ? undefined : dropsLine(editing.content));

  const choosing =
    state?.kind === DRAFT_STATE.CHOOSE ? (
      <ListSection title={SKILLS_LINE.CHOOSE} count={state.skills.length}>
        <PickRows
          options={state.skills.map((skill) => ({
            id: skill.name,
            label: skill.name,
            hint: skill.description,
          }))}
          picked={undefined}
          onPick={(skill) => {
            if (!sending) setDrafting({ text: drafting?.text ?? source.trim(), skill });
          }}
        />
      </ListSection>
    ) : null;

  const fields = (
    <SettingsForm>
      {editing === undefined && scopes.length > 1 ? (
        <ListSection title={SKILLS_LINE.SKILL_FOR}>
          <PickRows
            options={scopes.map((each) => ({ id: each.value, label: each.label }))}
            picked={scope}
            onPick={(picked) => {
              if (sending) return;
              const matched = scopes.find((each) => each.value === picked);

              if (matched !== undefined) setScope(matched.value);
            }}
          />
        </ListSection>
      ) : null}
      <ListSection title={SKILLS_LINE.SOURCE} footer={sourceFooter}>
        <WordsField
          placeholder={SKILLS_LINE.SOURCE_PLACEHOLDER}
          label={SKILLS_LINE.SOURCE}
          words={source}
          onWords={(next) => {
            setSource(next);
            setDrafting(undefined);
          }}
          testId={TEST_IDS.SOURCE}
          disabled={sending}
          look={WORDS_LOOK.LINE}
          verbatim
        />
        <ActionRow
          label={state?.kind === DRAFT_STATE.READING ? SKILLS_LINE.READING : SKILLS_LINE.FILL}
          disabled={!fillable(source) || sending || state?.kind === DRAFT_STATE.READING}
          onPress={fill}
        />
        {state?.kind === DRAFT_STATE.FAILED && state.retries ? (
          <ActionRow label={TRY_AGAIN_WORDS} onPress={() => void drafted.refetch()} />
        ) : null}
      </ListSection>
      {choosing}
      <ListSection title={SKILLS_LINE.NAME} footer={nameProblem(form)}>
        <WordsField
          placeholder={SKILLS_LINE.NAME}
          label={SKILLS_LINE.NAME}
          words={form.name}
          onWords={(name) => setForm((held) => ({ ...held, name }))}
          testId={TEST_IDS.NAME}
          disabled={sending}
          verbatim
        />
      </ListSection>
      <ListSection title={SKILLS_LINE.DESCRIPTION}>
        <WordsField
          placeholder={SKILLS_LINE.DESCRIPTION_PLACEHOLDER}
          label={SKILLS_LINE.DESCRIPTION}
          words={form.description}
          onWords={(description) => setForm((held) => ({ ...held, description }))}
          testId={TEST_IDS.DESCRIPTION}
          disabled={sending}
        />
        <ToggleRow
          label={SKILLS_LINE.AUTOMATIC}
          on={form.modelInvocable}
          disabled={sending}
          onChange={(modelInvocable) => setForm((held) => ({ ...held, modelInvocable }))}
          testId={TEST_IDS.AUTOMATIC}
        />
      </ListSection>
      <ListSection title={SKILLS_LINE.INSTRUCTIONS} footer={instructionsFooter}>
        <WordsField
          placeholder={SKILLS_LINE.INSTRUCTIONS_PLACEHOLDER}
          label={SKILLS_LINE.INSTRUCTIONS}
          words={form.instructions}
          onWords={instructions}
          testId={TEST_IDS.INSTRUCTIONS}
          disabled={sending}
          verbatim
        />
      </ListSection>
    </SettingsForm>
  );

  const body: ReactNode = (
    <ScopePicker
      label={SKILLS_LINE.INSTRUCTIONS_VIEW}
      scopes={[
        {
          label: SKILLS_LINE.WRITE_TAB,
          selected: !previewing,
          onPress: () => setPreviewing(false),
        },
        {
          label: SKILLS_LINE.PREVIEW_TAB,
          selected: previewing,
          onPress: () => setPreviewing(true),
        },
      ]}
    >
      {previewing ? (
        <MarkdownPage
          title={form.name}
          words={
            form.instructions.trim() === "" ? SKILLS_LINE.NOTHING_TO_PREVIEW : form.instructions
          }
          onOpenLink={openLink}
        />
      ) : (
        fields
      )}
    </ScopePicker>
  );

  return (
    <>
      <Stack.Screen
        options={{
          title: editing === undefined ? SKILLS_LINE.CREATE_SKILL : SKILLS_LINE.EDIT_SKILL,
        }}
      />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          variant="prominent"
          tintColor={colors.ACCENT}
          accessibilityLabel={sending ? sendingVerb : verb}
          disabled={!sendable}
          onPress={send}
        >
          {sending ? sendingVerb : verb}
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      <ConfirmAsk
        title={DISCARD_WORDS.QUESTION}
        act={DISCARD_WORDS.DISCARD}
        destructive
        presented={kept.asking}
        onAct={() => {
          standing.current = false;
          kept.discard();
        }}
        onDismiss={kept.stay}
      />
      <Screen ground={SCREEN_GROUND.GROUPED}>{body}</Screen>
    </>
  );
}
