// skill-edit.tsx -- Settings' Create skill and Edit skill, the panel's form drawn natively: a box for an npx skills command or GitHub link and its Fill, then a skill's name, its description, whether agents use it on their own, and its instructions, which a pasted SKILL.md fills in, then whom it is for and Create, or Save.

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
import { readingWords } from "@repo/features/words";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import {
  selectAccount,
  selectExperimentInAnyWorkspace,
  selectWorkspaceExperiment,
  selectWorkspaces,
} from "@repo/host/app-state-reads";
import { HELD_STANDING, heldRead } from "@repo/host/held-read";
import { EXPERIMENT } from "@repo/settings";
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
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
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

/** The root of a draft's query key, beside the workspace, the words it reads, and the skill chosen of them. */
const SKILL_DRAFT_QUERY = "skill-draft";

/** The root of an installed skill's read, beside its id. */
const SKILL_READ_QUERY = "skill-read";

/** The names a flow finds the fields by. */
const TEST_IDS = {
  SOURCE: "skill-source",
  NAME: "skill-name",
  DESCRIPTION: "skill-description",
  INSTRUCTIONS: "skill-instructions",
  AUTOMATIC: "skill-automatic",
} as const;

/** Whether Instant surfaces is on in any of the account's workspaces, which a personal skill's create asks, as it belongs to none. */
const SELECT_INSTANT_ANYWHERE = selectExperimentInAnyWorkspace(EXPERIMENT.INSTANT_SURFACES);

/** What a call that never answered reads as, so a draft's line stops reading. */
const UNANSWERED = { failure: INSTALLED_SKILL_CALL_FAILURE.UNANSWERED } as const;

/** A pasted source asked of the service, and the skill of it chosen, where one was. */
interface Drafting {
  readonly text: string;
  readonly skill?: string;
}

/** A draft as the form reads it: none while it is out, a read asked again among them, and a call with no answer as a failed draft. */
function draftView(
  drafted: UseQueryResult<InstalledSkillDraftView>,
): InstalledSkillDraftView | undefined {
  if (drafted.isPending || drafted.isFetching) return undefined;

  if (drafted.isError) return UNANSWERED;

  return drafted.data;
}

/**
 * The skill the host holds of the workspace's, by id, as a `select`; none
 * until read live or where it is gone. Note that skills the phone kept from
 * an earlier launch fill no form, since a save sends the skill whole and
 * would write over a change made meanwhile.
 */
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

  // Note that the page is drawn anew for each workspace and skill, so a draft never carries into another.
  return skill === undefined ? (
    <SkillForms key={chosen.id} workspace={chosen} editing={undefined} />
  ) : (
    <EditSkill key={`${chosen.id}:${skill}`} workspace={chosen} skillId={skill} />
  );
}

/** Edit skill: the skill as the host holds it and its SKILL.md read once, then the form filled from them. */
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

  // Where the workspace's skills stand: kept from an earlier launch, answered by the service, or neither yet.
  const { data: skillsStanding } = useQuery({
    ...appStateQuery,
    select: useCallback(
      (state: AppStateSnapshot) =>
        heldRead(state[LIVE_READ.INSTALLED_SKILLS][workspace.id]).standing,
      [workspace.id],
    ),
  });

  // Note that the skill is read afresh each time Edit opens, once its live summary stands, and kept for no later page, since a read held from before a save, or one paired with a newer summary, would write the old words back.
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

  // Note that the form is filled from the first fresh read and kept through later ones, such as the app coming back to the front, which would otherwise wipe what was typed.
  const [held, setHeld] = useState<
    { readonly summary: InstalledSkillSummary; readonly content: InstalledSkillContent } | undefined
  >(undefined);

  if (held === undefined && summary !== undefined && content !== undefined) {
    setHeld({ summary, content });
  }

  if (held !== undefined) return <SkillForms workspace={workspace} editing={held} />;

  const failed = read.isError || (read.data !== undefined && "failure" in read.data);

  // Note that an edit waiting on the skills' live read over those the phone kept offers to read them again, since a refresh that fails leaves the kept skills standing and says nothing, and the edit would otherwise wait on it for good.
  // Note that a skill the live list does not hold, deleted meanwhile or no longer the reader's, says so rather than reading on for good.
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
          title={readingWords("the skill")}
          symbol={GLYPH.SKILL}
          action={{
            label: TRY_AGAIN_WORDS,
            onPress: () =>
              void acts[ACT_KIND.INSTALLED_SKILLS_RETRY]({ workspaceId: workspace.id }).catch(
                (cause: unknown) => console.error("Reading the skills again did not go.", cause),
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
          title={readingWords(summary?.name ?? "the skill")}
          symbol={GLYPH.SKILL}
          loading
        />
      )}
    </Screen>
  );
}

/**
 * Create skill, or Edit skill filled from the skill, as the panel's form
 * draws them: Name, Description, Allow agents to use this skill
 * automatically, and Instructions, under a box for an npx skills command
 * or GitHub link whose Fill asks the service to draft it, a source of
 * several skills listing them under it to pick one, and a draft that left
 * a skill's scripts out saying so. Instructions going from empty to a
 * pasted SKILL.md fill every field. Preview in the bar draws the
 * instructions as Markdown. Whom it is for stands at the head where the
 * workspace is shared; Create, or Save, in the bar sends the form, buzzing
 * and going back to Skills, a refusal said under the instructions. Back
 * asks first while the form holds words. Under Instant surfaces Create goes
 * back at once, the skill standing in Skills as Saving… until the service
 * answers (`pending-skills.ts`), and a refusal is said in the failure
 * notice, its fields kept for the next Create skill.
 */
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

  // A refused create's fields, which the next Create skill of the same account in its workspace opens on, once.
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

  const instantSelect = useMemo(
    () => selectWorkspaceExperiment(workspace.id, EXPERIMENT.INSTANT_SURFACES),
    [workspace.id],
  );

  const { data: instantHere = false } = useQuery({ ...appStateQuery, select: instantSelect });

  // Note that a personal skill belongs to no workspace, so its create stands at once where Instant surfaces is on in any of the account's.
  const { data: instantAnywhere = false } = useQuery({
    ...appStateQuery,
    select: SELECT_INSTANT_ANYWHERE,
  });

  const [source, setSource] = useState("");
  const [drafting, setDrafting] = useState<Drafting | undefined>(undefined);
  const [leftOut, setLeftOut] = useState(0);
  const [previewing, setPreviewing] = useState(false);
  const [note, setNote] = useState<string | undefined>(undefined);
  const [sending, setSending] = useState(false);
  // Whether a write is out, read at the press itself.
  const out = useRef(false);
  // Whether the page still stands, since a write that lands after it was left must not go back from the screen in front.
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
    // Note that a draft is kept for no later page, since the app's cache outlives a sign-out and a source reads by the account asking.
    gcTime: 0,
  });

  const state = drafting === undefined ? undefined : draftState(draftView(drafted));

  // A draft that lands fills the form once, as React's guide adjusts state to a prop that changed.
  if (state?.kind === DRAFT_STATE.FILLED) {
    setForm(filledFrom(form, state.form));
    setLeftOut(state.leftOut);
    setDrafting(undefined);
  }

  const scopes = installScopes(workspace);
  // Note that only a draft still being read holds the form back, so one that failed or lists skills to choose leaves it the reader's to finish by hand.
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

  /**
   * Creates the skill with the sheet gone at once: it stands in Skills as
   * Saving… under a key of its own until the list carries the skill the
   * service made, and a refusal lets it go, keeps the fields for the next
   * Create skill, and says why in the failure notice.
   */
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
        // Note that the notice says the refusal in the app's own words for it, never the skill's name the service may name.
        refused: (answer) =>
          "failure" in answer ? failureLine({ failure: answer.failure }) : undefined,
        unanswered: failureLine(UNANSWERED),
        went: BUZZ.SUCCESS,
      },
    );
  };

  const send = () => {
    // Note that a second press before the first one's render is turned away by the ref, which state would not yet say.
    if (out.current || !sendable) return;
    out.current = true;
    setSending(true);
    setNote(undefined);
    const sent = sentForm(form);
    // Note that a draft standing as the write goes is let go, so nothing it lands can change the form under what was sent.
    setDrafting(undefined);

    // Note that a create stands as Saving… only where its fields pass the service's checks, so words shaped like a credential wait on the service as before.
    const instant = scope === INSTALLED_SKILL_SCOPE.PERSONAL ? instantAnywhere : instantHere;

    if (editing === undefined && readerId !== undefined && instant && skillDrawsAtOnce(sent)) {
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
        // Note that a refusal says why under the instructions, as the panel's form says it, so Preview gives way to the form that says it.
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

  // The words under the source box: a draft's wait or failure, else the scripts a draft left out, then that the fields may be filled by hand.
  const sourceNote =
    state !== undefined && state.kind !== DRAFT_STATE.CHOOSE && state.kind !== DRAFT_STATE.FILLED
      ? state.line
      : leftOutLine(leftOut);

  // Note that the footer between the paste and the fields says they may be filled by hand, as the panel's rule parts them.
  const sourceFooter =
    sourceNote === undefined
      ? SKILLS_LINE.OR_BY_HAND
      : `${sourceNote}\n\n${SKILLS_LINE.OR_BY_HAND}`;

  // The words under Instructions: a refusal, else what saving drops, which stands whatever a draft filled in.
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

  // Note that whom it is for stands at the head only where there is a choice, a shared workspace's new skill.
  const body: ReactNode = previewing ? (
    <MarkdownPage
      title={form.name}
      words={form.instructions.trim() === "" ? SKILLS_LINE.NOTHING_TO_PREVIEW : form.instructions}
      onOpenLink={openLink}
    />
  ) : editing === undefined && scopes.length > 1 ? (
    <ScopePicker
      label={SKILLS_LINE.SKILL_FOR}
      scopes={scopes.map((each) => ({
        label: each.label,
        selected: each.value === scope,
        onPress: () => {
          if (!sending) setScope(each.value);
        },
      }))}
    >
      {fields}
    </ScopePicker>
  ) : (
    fields
  );

  return (
    <>
      <Stack.Screen
        options={{
          title: editing === undefined ? SKILLS_LINE.CREATE_SKILL : SKILLS_LINE.EDIT_SKILL,
        }}
      />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button tintColor={colors.TEXT} onPress={() => setPreviewing(!previewing)}>
          {previewing ? SKILLS_LINE.WRITE_TAB : SKILLS_LINE.PREVIEW_TAB}
        </Stack.Toolbar.Button>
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
          // Note that the page stands no longer from the discard itself, since it stays mounted through its exit.
          standing.current = false;
          kept.discard();
        }}
        onDismiss={kept.stay}
      />
      <Screen ground={SCREEN_GROUND.GROUPED}>{body}</Screen>
    </>
  );
}
