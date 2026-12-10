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
import { loadingWords, readFailedWords } from "@repo/features/words";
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
import { useMutation, useQuery } from "@tanstack/react-query";
import { useCallback, useState } from "react";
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
import { useRefusalToast } from "./instant-writes.js";
import { ReadFailed } from "./marks.js";
import { MenuRow } from "./menu-row.js";
import { useWithPendingSkills } from "./pending-skills.js";
import { shownWorkspace } from "./settings-rows.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";
import { SkillFormDialog, type SkillFormSubject } from "./skill-form-dialog.js";
import { removeQuestion } from "./skills-model.js";
import type { WorkspaceSettingsControl } from "./workspace-page.js";

const SKILL_ROW_SKELETON: SettingsRowSkeletonLayout = {
  described: true,
  controls: [],
  end: [SETTINGS_SKELETON_CONTROL.MORE],
  mark: SETTINGS_ROW_MARK_WIDTH,
};

const SKILL_GROUP_SKELETON: SettingsSectionSkeletonLayout = {
  headed: true,
  rows: [SKILL_ROW_SKELETON],
};

const SKILLS_SKELETON: readonly SettingsSectionSkeletonLayout[] = [
  SKILL_GROUP_SKELETON,
  SKILL_GROUP_SKELETON,
];

const LIST = {
  READING: "reading",
  FAILED: "failed",
  READ: "read",
} as const;

const READING = { kind: LIST.READING } as const;

const ACCEPTED: ActionResult = { status: ACTION_RESULT_STATUS.ACCEPTED };

function rejected(reason: string): ActionResult {
  return { status: ACTION_RESULT_STATUS.REJECTED, reason };
}

const SKILL_NAMED_IN_REPLAY = {
  replayUnmasked: true,
  titleReplayMasked: true,
  bodyReplayMasked: true,
} as const;

const UNANSWERED_LINE = failureLine({ failure: INSTALLED_SKILL_CALL_FAILURE.UNANSWERED });

const ACTION_ICON = {
  [SKILL_ACTION.VIEW]: <GLYPH.DESCRIPTION />,
  [SKILL_ACTION.EDIT]: <PencilIcon />,
  [SKILL_ACTION.REMOVE]: <TrashIcon />,
} as const satisfies Record<SkillAction, React.JSX.Element>;

const ACTION_LABEL = {
  [SKILL_ACTION.VIEW]: SKILLS_LINE.VIEW,
  [SKILL_ACTION.EDIT]: SKILLS_LINE.EDIT,
  [SKILL_ACTION.REMOVE]: SKILLS_LINE.REMOVE,
} as const satisfies Record<SkillAction, string>;

type ContentRead =
  | { readonly kind: typeof LIST.READING }
  | { readonly kind: typeof LIST.FAILED; readonly line: string }
  | { readonly kind: typeof LIST.READ; readonly content: InstalledSkillContent };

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

interface SkillContent {
  readonly read: ContentRead;
  readonly retry: () => void;
}

function useSkillContent(workspaceId: string, skillId: string): SkillContent {
  const held = useHeld(installedSkillContentQuery(workspaceId, skillId));
  const { mutate: readAgain } = useMutation(installedSkillContentRetryMutation());

  return { read: heldContentRead(held), retry: () => readAgain({ workspaceId, skillId }) };
}

function SkillFileDialog({
  open,
  workspaceId,
  skill,
  onClose,
  onExited,
}: {
  open: boolean;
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
          <SpinnerRegion label={`Loading ${skill.name}`} delay />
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

  const cardSkill: SkillOption = {
    name: skill.name,
    description: skill.description,
    source: row.source,
  };

  const [viewing, setViewing] = useState(false);
  const viewed = useDrawnThroughExit(viewing);
  const [editing, setEditing] = useState(false);
  const edited = useDrawnThroughExit(editing);

  const removeAnswered = (answer: NonNullable<typeof removing.data>): ActionResult =>
    "failure" in answer ? rejected(failureLine(answer)) : ACCEPTED;

  const removeRefusalToast = useRefusalToast(FAILURE_SURFACE.SKILL_REMOVE);

  const removalAct = useConfirmAct(
    removing,
    {
      send: () => sendInstalledSkillsRemove({ skillId: skill.id }),
      answered: removeAnswered,
      failed: () => rejected(UNANSWERED_LINE),
    },
    {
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

function ShownSkills({
  workspace,
  readerId,
}: {
  workspace: Workspace;
  readerId: string | undefined;
}): React.JSX.Element {
  const held = useQuery(installedSkillsQuery(workspace.id));
  const retry = useMutation(installedSkillsRetryMutation());
  const [adding, setAdding] = useState(false);
  const [opening, setOpening] = useState(0);

  const [addingFor, setAddingFor] = useState<SkillFormSubject>({
    scope: INSTALLED_SKILL_SCOPE.PERSONAL,
  });

  const added = useDrawnThroughExit(adding);
  const [landed, setLanded] = useState<ReadonlySet<string>>(new Set());
  const members = useQuery(workspaceMembersQuery(workspace.id)).data?.members;

  const skills = useWithPendingSkills(readerId, workspace.id, held.data);

  const created = useCallback((made: InstalledSkillSummary) => {
    setLanded(new Set([made.id]));
  }, []);

  const editAgain = useCallback(
    ({ scope, form }: { readonly scope: InstalledSkillScope; readonly form: SkillForm }) => {
      setAddingFor({ scope, left: form });
      setOpening((was) => was + 1);
      setAdding(true);
    },
    [],
  );

  const groups = skills === undefined ? undefined : skillGroups(skills, readerId, members);

  const rows = (shown: readonly SkillRow[] | undefined, none: string = SKILLS_LINE.NONE) =>
    shown === undefined ? (
      <SettingsRowsSkeleton label={loadingWords("your skills")} rows={SKILL_GROUP_SKELETON.rows} />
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

export function SkillsPage({
  control,
  readerId,
}: {
  control: WorkspaceSettingsControl | undefined;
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
      <SettingsSectionsSkeleton label={loadingWords("your skills")} sections={SKILLS_SKELETON} />
    );
  }

  return <ShownSkills key={workspace.id} workspace={workspace} readerId={readerId} />;
}
