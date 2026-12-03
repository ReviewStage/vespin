import type {
  InstalledSkillContent,
  InstalledSkillSummary,
} from "@repo/features/installed-skill-route-wire";
import {
  INSTALLED_SKILL_CALL_FAILURE,
  type InstalledSkillContentView,
} from "@repo/features/installed-skill-view";
import {
  INSTALLED_SKILL_SCOPE,
  type InstalledSkillScope,
} from "@repo/features/installed-skill-wire";
import { formatBytes } from "@repo/features/number-format";
import { isPendingSkill, PENDING_SKILL_LINE } from "@repo/features/pending-skills-model";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import type { SkillForm } from "@repo/features/skill-form";
import type { SkillOption } from "@repo/features/skill-mention";
import {
  failureLine,
  fencedSkillFile,
  SKILL_ACTION,
  SKILLS_LINE,
  type SkillAction,
  type SkillRow,
  skillActions,
  skillGroups,
} from "@repo/features/skills-settings-words";
import { readFailedWords, readingWords } from "@repo/features/words";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { HELD_STANDING, type HeldRead, heldValue } from "@repo/host/held-read";
import {
  BUTTON_VARIANT,
  Button,
  ConfirmDialog,
  DIALOG_SIZE,
  Dialog,
  DialogActions,
  ErrorState,
  Fact,
  Facts,
  GAP,
  PencilIcon,
  PlusIcon,
  SETTINGS_ROW_MARK_WIDTH,
  SETTINGS_SKELETON_CONTROL,
  SettingsLine,
  SettingsRowMark,
  type SettingsRowSkeletonLayout,
  SettingsRowStateLine,
  SettingsRowsSkeleton,
  SettingsSection,
  type SettingsSectionSkeletonLayout,
  SettingsSectionsSkeleton,
  SpinnerRegion,
  Stack,
  TEXT_ELEMENT,
  TEXT_FONT,
  TEXT_VARIANT,
  Text,
  Tooltip,
  TrashIcon,
  useConfirmDialog,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { type UseQueryResult, useMutation, useQuery } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import type { ActResult } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { useConfirmAct } from "../confirm-act.js";
import { confirmFailure, unreadShown } from "../failure-report.js";
import {
  installedSkillContentQuery,
  installedSkillContentRetryMutation,
  installedSkillsQuery,
  installedSkillsRetryMutation,
  useHeld,
  workspaceMembersQuery,
} from "../live-reads.js";
import { MarkdownMessage } from "../markdown-message.js";
import { SkillCard, SkillMark } from "../tasks/skill-ref.js";
import { useDrawnThroughExit } from "../use-held-through-exit.js";
import { useInstantWorkspaceWrites, useRefusalToast } from "./instant-writes.js";
import { ReadFailed } from "./marks.js";
import { MenuRow } from "./menu-row.js";
import { useWithPendingSkills } from "./pending-skills.js";
import { shownWorkspace } from "./settings-rows.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";
import {
  installedSkillQueryOptions,
  SkillFormDialog,
  type SkillFormSubject,
} from "./skill-form-dialog.js";
import { removeQuestion } from "./skills-model.js";
import type { WorkspaceSettingsControl } from "./workspace-page.js";

/**
 * skills-page.tsx -- Settings › Skills: the skills the account installs into the app for its agents, the listed workspace's and its own, and New skill, which opens the form a skill is made and edited in.
 *
 * The page lists the workspace the sidebar lists, its skills first under
 * its name, then the account's own under Personal, as the Automations list
 * groups (`skills-model.ts`). Each row leads with the book every skill leads
 * with (`skill-ref.tsx`) and is the skill's name and under it its
 * description, where its files came from, and who installed it, and it
 * hangs the skill's card beside it; at its end its scope's badge and a ⋯
 * (`skillActions`): Edit, which opens the skill in the form it was made in
 * (`skill-form-dialog.tsx`), and Remove, which asks first. A row the
 * account may not change, a teammate's workspace skill to a member who is
 * not an owner or admin, as the service says by `manageable`, holds View
 * alone in its ⋯, which opens its `SKILL.md` and its files over the window.
 * Each group's heading holds its New skill, which opens the form creating
 * for that group's people, whose skill lands in the list as it answers,
 * its row lit once; under Instant surfaces the form goes as Create is
 * pressed, and the skill stands as Saving…, its name and description alone,
 * with nothing to open, until the skill the service made takes its slot
 * (`pending-skills.ts`). The page draws the skills as the host holds them,
 * followed live on the service (`LIVE_READ.INSTALLED_SKILLS`), so one a
 * teammate installs or removes draws while the page is open, and the host
 * draws each removal the moment it is asked.
 */

/** An installed skill's row while the skills are read: its book, its words over its source, and its ⋯. */
const SKILL_ROW_SKELETON: SettingsRowSkeletonLayout = {
  described: true,
  controls: [],
  end: [SETTINGS_SKELETON_CONTROL.MORE],
  mark: SETTINGS_ROW_MARK_WIDTH,
};

/** A group of skills while it is read, one row standing for however many land. */
const SKILL_GROUP_SKELETON: SettingsSectionSkeletonLayout = {
  headed: true,
  rows: [SKILL_ROW_SKELETON],
};

/**
 * The page before the workspaces are read: the workspace's group and the
 * reader's own, since whether the workspace is a personal one, which draws
 * no group of its own, is not yet known.
 */
const SKILLS_SKELETON: readonly SettingsSectionSkeletonLayout[] = [
  SKILL_GROUP_SKELETON,
  SKILL_GROUP_SKELETON,
];

/** A skill's files as View reads them: being read, refused, or read. */
const LIST = {
  READING: "reading",
  FAILED: "failed",
  READ: "read",
} as const;

const READING = { kind: LIST.READING } as const;

const ACCEPTED: ActionResult = { status: ACTION_RESULT_STATUS.ACCEPTED };

/** A failed write as the confirm dialog or the row says it. */
function rejected(reason: string): ActionResult {
  return { status: ACTION_RESULT_STATUS.REJECTED, reason };
}

/** How a skill's questions read in a screen recording: their verbs show, and their titles and bodies, which name the skill or the workspace, stay masked. */
const SKILL_NAMED_IN_REPLAY = {
  replayUnmasked: true,
  titleReplayMasked: true,
  bodyReplayMasked: true,
} as const;

/** The line for a write that never reached the service. */
const UNANSWERED_LINE = failureLine({ failure: INSTALLED_SKILL_CALL_FAILURE.UNANSWERED });

/** The glyph each of a row's acts leads with. */
const ACTION_ICON = {
  [SKILL_ACTION.VIEW]: <GLYPH.DESCRIPTION />,
  [SKILL_ACTION.EDIT]: <PencilIcon />,
  [SKILL_ACTION.REMOVE]: <TrashIcon />,
} as const satisfies Record<SkillAction, React.JSX.Element>;

/** The words each of a row's acts says. */
const ACTION_LABEL = {
  [SKILL_ACTION.VIEW]: SKILLS_LINE.VIEW,
  [SKILL_ACTION.EDIT]: SKILLS_LINE.EDIT,
  [SKILL_ACTION.REMOVE]: SKILLS_LINE.REMOVE,
} as const satisfies Record<SkillAction, string>;

/** One skill read whole for View: being read, refused, or read. */
type ContentRead =
  | { readonly kind: typeof LIST.READING }
  | { readonly kind: typeof LIST.FAILED; readonly line: string }
  | { readonly kind: typeof LIST.READ; readonly content: InstalledSkillContent };

/** Where View's read stands, a failed read being read again shown as reading. */
function contentRead(
  content: UseQueryResult<ActResult<typeof ACT_KIND.INSTALLED_SKILLS_READ>>,
): ContentRead {
  if (content.isPending || (content.isFetching && (content.isError || "failure" in content.data))) {
    return READING;
  }

  if (content.isError) return { kind: LIST.FAILED, line: SKILLS_LINE.VIEW_FAILED };

  if ("failure" in content.data) return { kind: LIST.FAILED, line: failureLine(content.data) };

  return { kind: LIST.READ, content: content.data };
}

/** Where View's read stands as the host holds it: its answer or failure, kept or live, drawn at once; reading while it holds none; failed where it never answered. */
function heldContentRead(held: HeldRead<InstalledSkillContentView>): ContentRead {
  const view = heldValue(held);

  if (view === undefined) {
    return held.standing === HELD_STANDING.NEVER_FAILED
      ? { kind: LIST.FAILED, line: SKILLS_LINE.VIEW_FAILED }
      : READING;
  }

  if ("failure" in view) return { kind: LIST.FAILED, line: failureLine(view) };

  return { kind: LIST.READ, content: view };
}

/** View's read of one skill whole, and its Try again. */
interface SkillContent {
  readonly read: ContentRead;
  readonly retry: () => void;
}

/**
 * View's read of one skill whole: under Instant surfaces in the workspace
 * the host holds it (`LIVE_READ.INSTALLED_SKILL_CONTENT`) for the session,
 * never on the device's disk, so View opened again draws it at once while
 * it is read again; otherwise read here as before.
 */
function useSkillContent(workspaceId: string, skillId: string): SkillContent {
  const instant = useInstantWorkspaceWrites(workspaceId);
  const held = useHeld(installedSkillContentQuery(instant ? workspaceId : undefined, skillId));
  const { mutate: readAgain } = useMutation(installedSkillContentRetryMutation());
  const content = useQuery({ ...installedSkillQueryOptions(skillId), enabled: !instant });

  return instant
    ? { read: heldContentRead(held), retry: () => readAgain({ workspaceId, skillId }) }
    : { read: contentRead(content), retry: () => void content.refetch() };
}

/** View: a skill's `SKILL.md` drawn as written, and every file it carries with its size. */
function SkillFileDialog({
  open,
  workspaceId,
  skill,
  onClose,
  onExited,
}: {
  /** Whether the card stands; falling, it fades out, then tells its owner it is gone. */
  open: boolean;
  /** The workspace the skill is listed in, whose Instant surfaces gates holding it. */
  workspaceId: string;
  skill: InstalledSkillSummary;
  onClose: () => void;
  onExited: () => void;
}): React.JSX.Element {
  const { read, retry } = useSkillContent(workspaceId, skill.id);

  return (
    <Dialog
      open={open}
      title={skill.name}
      size={DIALOG_SIZE.WIDE}
      replayUnmasked
      titleReplayMasked
      onDismiss={onClose}
      onExited={onExited}
      actions={<DialogActions onDone={onClose} />}
    >
      {read.kind === LIST.READING ? (
        <ReplayMask>
          <SpinnerRegion label={`Reading ${skill.name}`} delay />
        </ReplayMask>
      ) : read.kind === LIST.FAILED ? (
        <ErrorState failure={unreadShown(FAILURE_SURFACE.SKILL_READ)} onRetry={retry}>
          <ReplayMask>{read.line}</ReplayMask>
        </ErrorState>
      ) : (
        <Stack gap={GAP.FIELD}>
          <ReplayMask>
            <MarkdownMessage words={fencedSkillFile(read.content.skillFile)} link={null} />
          </ReplayMask>
          <Stack gap={GAP.ITEM}>
            <Text variant={TEXT_VARIANT.SECTION} as={TEXT_ELEMENT.H3}>
              {SKILLS_LINE.FILES}
            </Text>
            <Facts>
              {read.content.files.map((file) => (
                <Fact
                  key={file.path}
                  label={
                    <Text
                      as={TEXT_ELEMENT.SPAN}
                      variant={TEXT_VARIANT.INHERIT}
                      font={TEXT_FONT.MONO}
                    >
                      <ReplayMask>{file.path}</ReplayMask>
                    </Text>
                  }
                >
                  {formatBytes(file.bytes)}
                </Fact>
              ))}
            </Facts>
          </Stack>
        </Stack>
      )}
    </Dialog>
  );
}

/** One installed skill's row: its words, and its ⋯ with View and Remove. */
function SkillRowView({
  row,
  workspace,
  landed,
}: {
  row: SkillRow;
  workspace: Workspace;
  landed: boolean;
}): React.JSX.Element {
  const { mutateAsync: sendInstalledSkillsRemove, ...removing } = useMutation(
    actMutation(ACT_KIND.INSTALLED_SKILLS_REMOVE),
  );

  const { skill } = row;

  // Note that an installed skill names no file of a repository's, so its card says where it comes from and what it is for alone.
  const cardSkill: SkillOption = {
    name: skill.name,
    description: skill.description,
    source: row.source,
  };

  const [viewing, setViewing] = useState(false);
  // Note that the card reads the skill while it is drawn, from its opening until its fade has run, so each View reads afresh.
  const viewed = useDrawnThroughExit(viewing);
  const [editing, setEditing] = useState(false);
  // Note that the form keeps what is typed while it is drawn, from its opening until its fade has run, so each Edit starts from the skill.
  const edited = useDrawnThroughExit(editing);

  const removeAnswered = (answer: NonNullable<typeof removing.data>): ActionResult =>
    "failure" in answer ? rejected(failureLine(answer)) : ACCEPTED;

  // Note that under Instant surfaces the host draws the skill gone the moment Remove is pressed, so the question goes with it, and a refusal, the skill back, is said in a toast.
  const removeAtOnce = useInstantWorkspaceWrites(workspace.id);
  const removeRefusalToast = useRefusalToast(FAILURE_SURFACE.SKILL_REMOVE);

  const removalAct = useConfirmAct(
    removing,
    {
      send: () => sendInstalledSkillsRemove({ skillId: skill.id }),
      answered: removeAnswered,
      failed: () => rejected(UNANSWERED_LINE),
    },
    {
      on: removeAtOnce,
      answered: (sent) => (sent === undefined ? ACCEPTED : removeAnswered(sent)),
      said: removeRefusalToast,
    },
  );

  const removal = useConfirmDialog(
    { subject: true, surfaceOpen: true },
    removalAct,
    confirmFailure(FAILURE_SURFACE.SKILL_REMOVE),
  );

  const press = {
    [SKILL_ACTION.VIEW]: () => setViewing(true),
    [SKILL_ACTION.EDIT]: () => setEditing(true),
    [SKILL_ACTION.REMOVE]: removal.ask,
  } as const satisfies Record<SkillAction, () => void>;

  const actions = skillActions(row).map((group) =>
    group.map((each) => ({
      label: ACTION_LABEL[each],
      icon: ACTION_ICON[each],
      ...(each === SKILL_ACTION.REMOVE ? { danger: true } : undefined),
      onSelect: press[each],
    })),
  );

  return (
    <>
      {/* Note that the card hangs from the row's own box, which the settings row draws no hint of, as the chip's card hangs from its pill. */}
      <Tooltip
        label={skill.name}
        card={<SkillCard subject={{ skill: cardSkill, onOpen: () => undefined }} />}
        cardBeside
      >
        <div>
          <MenuRow
            thing={skill.name}
            actions={actions}
            row={{
              leading: (
                <SettingsRowMark>
                  <SkillMark />
                </SettingsRowMark>
              ),
              label: <ReplayMask>{skill.name}</ReplayMask>,
              // Note that the source line stands under the description as the row's detail, never run onto its end.
              description: (
                <>
                  <ReplayMask>{skill.description}</ReplayMask>
                  {row.line === undefined ? null : (
                    <SettingsRowStateLine block>
                      <ReplayMask>{row.line}</ReplayMask>
                    </SettingsRowStateLine>
                  )}
                </>
              ),
              landed,
            }}
          />
        </div>
      </Tooltip>
      <ConfirmDialog
        open
        confirm={removal}
        question={{ ...removeQuestion(skill, workspace), ...SKILL_NAMED_IN_REPLAY }}
      />
      {viewed.drawn ? (
        <SkillFileDialog
          open={viewing}
          workspaceId={workspace.id}
          skill={skill}
          onClose={() => setViewing(false)}
          onExited={viewed.onExited}
        />
      ) : null}
      {edited.drawn ? (
        <SkillFormDialog
          open={editing}
          workspace={workspace}
          subject={{ skill }}
          onWritten={() => undefined}
          onClose={() => setEditing(false)}
          onExited={edited.onExited}
        />
      ) : null}
    </>
  );
}

/** A skill still on its way: its name and description, Saving…, with no ⋯ and nothing to open, until the skill it becomes lands in its slot. */
function PendingSkillRowView({ row }: { row: SkillRow }): React.JSX.Element {
  const { skill } = row;

  return (
    <MenuRow
      thing={skill.name}
      actions={[]}
      row={{
        leading: (
          <SettingsRowMark>
            <SkillMark />
          </SettingsRowMark>
        ),
        label: <ReplayMask>{skill.name}</ReplayMask>,
        description: (
          <>
            <ReplayMask>{skill.description}</ReplayMask>
            <SettingsRowStateLine block>{PENDING_SKILL_LINE}</SettingsRowStateLine>
          </>
        ),
      }}
    />
  );
}

/** The page over one workspace: its skills as the host holds them. */
function ShownSkills({
  workspace,
  readerId,
}: {
  workspace: Workspace;
  readerId: string | undefined;
}): React.JSX.Element {
  // The skills as the host holds them, followed live while the page shows them, so one a teammate installs meanwhile draws as it lands.
  const held = useQuery(installedSkillsQuery(workspace.id));
  const retry = useMutation(installedSkillsRetryMutation());
  const [adding, setAdding] = useState(false);
  // Each opening of the form, which keys it, so one opened while the last still fades out starts afresh rather than on the last one's fields and scope.
  const [opening, setOpening] = useState(0);

  // Note that whom the form creates for outlives its closing, so its fade shows the choice it was opened on.
  const [addingFor, setAddingFor] = useState<SkillFormSubject>({
    scope: INSTALLED_SKILL_SCOPE.PERSONAL,
  });

  // Note that the card keeps what is typed and drafted while it is drawn, from its opening until its fade has run, so each opening starts afresh.
  const added = useDrawnThroughExit(adding);
  const [landed, setLanded] = useState<ReadonlySet<string>>(new Set());
  const members = useQuery(workspaceMembersQuery(workspace.id)).data?.members;

  // Note that a skill created under Instant surfaces stands as Saving… among them until the list carries it.
  const skills = useWithPendingSkills(readerId, workspace.id, held.data);

  // Note that a skill made lights its own row, once; the host draws it.
  const created = useCallback((made: InstalledSkillSummary) => {
    setLanded(new Set([made.id]));
  }, []);

  // A create refused after its form went opens the form again, its fields as they were left.
  const editAgain = useCallback(
    ({ scope, form }: { readonly scope: InstalledSkillScope; readonly form: SkillForm }) => {
      setAddingFor({ scope, left: form });
      setOpening((was) => was + 1);
      setAdding(true);
    },
    [],
  );

  const groups = skills === undefined ? undefined : skillGroups(skills, readerId, members);

  // A group still being read stands its placeholder row in the card the rows will.
  const rows = (shown: readonly SkillRow[] | undefined, none: string = SKILLS_LINE.NONE) =>
    shown === undefined ? (
      <SettingsRowsSkeleton label={readingWords("your skills")} rows={SKILL_GROUP_SKELETON.rows} />
    ) : shown.length === 0 ? (
      <SettingsLine>{none}</SettingsLine>
    ) : (
      shown.map((row) =>
        isPendingSkill(row.skill) ? (
          <PendingSkillRowView key={row.skill.id} row={row} />
        ) : (
          <SkillRowView
            key={row.skill.id}
            row={row}
            workspace={workspace}
            landed={landed.has(row.skill.id)}
          />
        ),
      )
    );

  // A group's New skill, on its heading, opening the form to create for that group's people.
  const addTo = (scope: InstalledSkillScope) => (
    <Button
      variant={BUTTON_VARIANT.OUTLINE}
      icon={<PlusIcon />}
      onClick={() => {
        setAddingFor({ scope });
        setOpening((was) => was + 1);
        setAdding(true);
      }}
    >
      {SKILLS_LINE.NEW_SKILL}
    </Button>
  );

  // Note that the first group's heading is where a search for New skill lands, and where a failed read stands under its Add.
  const first =
    workspace.personal === true ? INSTALLED_SKILL_SCOPE.PERSONAL : INSTALLED_SKILL_SCOPE.WORKSPACE;

  return (
    <>
      {skills === undefined && held.isError ? (
        <SettingsSection
          {...settingsSectionHead(SECTION.SKILLS_FIRST, { workspace })}
          action={addTo(first)}
        >
          <ReadFailed
            line={SKILLS_LINE.READ_FAILED}
            surface={FAILURE_SURFACE.SKILLS_READ}
            error={held.error}
            onRetry={() => retry.mutate({ workspaceId: workspace.id })}
          />
        </SettingsSection>
      ) : (
        <>
          {workspace.personal === true ? null : (
            <SettingsSection
              {...settingsSectionHead(SECTION.SKILLS_FIRST, { workspace })}
              action={addTo(INSTALLED_SKILL_SCOPE.WORKSPACE)}
            >
              {rows(groups?.workspace)}
            </SettingsSection>
          )}
          <SettingsSection
            {...(workspace.personal === true
              ? settingsSectionHead(SECTION.SKILLS_FIRST, { workspace })
              : settingsSectionHead(SECTION.SKILLS_PERSONAL))}
            action={addTo(INSTALLED_SKILL_SCOPE.PERSONAL)}
          >
            {rows(groups?.personal)}
          </SettingsSection>
        </>
      )}
      {added.drawn ? (
        <SkillFormDialog
          key={opening}
          open={adding}
          workspace={workspace}
          readerId={readerId}
          subject={addingFor}
          onWritten={created}
          onEditAgain={editAgain}
          onClose={() => setAdding(false)}
          onExited={added.onExited}
        />
      ) : null}
    </>
  );
}

/** Settings › Skills over the workspace the sidebar lists, or why there is none to show; signed in, as Settings draws it. */
export function SkillsPage({
  control,
  readerId,
}: {
  /** The account's workspaces, drawn while it is signed in. */
  control: WorkspaceSettingsControl | undefined;
  /** The signed-in account's id, whose own installs say you. */
  readerId: string | undefined;
}): React.JSX.Element | null {
  if (control === undefined) return null;
  const workspace = shownWorkspace(control);

  if (workspace === undefined) {
    return control.listFailed ? (
      <SettingsSection>
        <ReadFailed
          line={readFailedWords("your workspaces")}
          surface={FAILURE_SURFACE.WORKSPACES_READ}
          error={undefined}
          onRetry={control.onRetryList}
        />
      </SettingsSection>
    ) : (
      <SettingsSectionsSkeleton label={readingWords("your skills")} sections={SKILLS_SKELETON} />
    );
  }

  // Keyed to the workspace, so another one listed reads its own skills and asks nothing left over.
  return <ShownSkills key={workspace.id} workspace={workspace} readerId={readerId} />;
}
