import { LINK_HOME } from "@repo/features/link-home";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { dayText } from "@repo/features/time-format";
import { IRREVERSIBLE_WORDS, readFailedWords, readingWords } from "@repo/features/words";
import {
  INVITATION_ROLE,
  type WorkspaceInvitation,
} from "@repo/features/workspace-invitation-wire";
import { managesWorkspace, memberActs } from "@repo/features/workspace-role";
import {
  INVITATION_WORDS,
  LEAVE_WORDS,
  MEMBER_WORDS,
  PHOTO_WORDS,
  TRANSFER_WORDS,
  transferQuestionTitle,
  WORKSPACE_READ_FAILED,
} from "@repo/features/workspace-settings-words";
import { workspaceSharedWords } from "@repo/features/workspace-tile";
import {
  WORKSPACE_BOUNDS,
  WORKSPACE_ROLE,
  type Workspace,
  type WorkspaceMember,
  workspaceSlugProblemOf,
} from "@repo/features/workspace-wire";
import { ACT_KIND, WORKSPACE_SLUG_REFUSAL } from "@repo/host/acts";
import { SETTINGS_SEARCH_ROW, searchAnchorProps } from "@repo/settings/settings-anchors";
import { SETTINGS_SECTION, type SettingsSubPage } from "@repo/settings/settings-views";
import {
  BUTTON_VARIANT,
  Button,
  CHIP_LOOK,
  Chip,
  ChipName,
  CONFIRM_LOSS,
  ConfirmConsequences,
  ConfirmDialog,
  DIALOG_TONE,
  Dialog,
  DialogActions,
  type DialogQuestion,
  FormField,
  GAP,
  type InlineEditEnd,
  MENU_DETAIL,
  OneLine,
  PhotoPick,
  PlusIcon,
  RenamableName,
  SETTINGS_ROW_MARK_WIDTH,
  SETTINGS_SKELETON_CONTROL,
  SettingsRow,
  SettingsRowActSlot,
  type SettingsRowSkeletonLayout,
  SettingsRowsSkeleton,
  SettingsRowValue,
  SettingsSection,
  type SettingsSectionSkeletonLayout,
  SettingsSectionsSkeleton,
  STATUS_TONE,
  Stack,
  TEXT_FIELD_AUTO_COMPLETE,
  TextField,
  useConfirmDialog,
  useFilePicker,
  useMenu,
  usePageScroll,
  wholeWordsHint,
} from "@repo/ui";
import { ACTOR_KIND, memberActor, ROLE_WORDS, SOMEONE_REASON } from "@repo/ui/actor-model";
import { CONFIRM_STAGE, neverBusyAct } from "@repo/ui/confirm-state";
import { CrownIcon, GLYPH, ShieldIcon, UserIcon, UserRoundIcon } from "@repo/ui/icons";
import { inputProblem } from "@repo/ui/reported-failure";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { useInlineRename } from "@repo/ui/use-inline-rename";
import { VIRTUAL_ROWS_ANCHOR, VirtualRows } from "@repo/ui/virtual-rows";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";
import type { ActResult, ActVariables } from "../act.js";
import { actMutation, pressMutation } from "../act-mutations.js";
import { ACTOR_SIZE, ActorMark, actorMarkWidth, PersonName } from "../actor-ref.js";
import { ANSWER_ACCEPTED, refusedWith, useConfirmAct } from "../confirm-act.js";
import { useCopyToast } from "../copy-feedback.js";
import { ActionMenu } from "../desktop/action-menu.js";
import { useFormDialog } from "../desktop/use-form-dialog.js";
import { TILE_SIZE, useWorkspaceTileUrl, WorkspaceTile } from "../desktop/workspace-tile.js";
import { confirmFailure, refusedShown } from "../failure-report.js";
import {
  automationsQuery,
  workspaceInvitationsQuery,
  workspaceInvitationsRetryMutation,
  workspaceMembersQuery,
  workspaceMembersRetryMutation,
} from "../live-reads.js";
import { memberRows } from "../member-rows.js";
import { useOpenPerson } from "../person-door.js";
import { type RenameTerms, renameWrite } from "../rename-write.js";
import { useToast } from "../toast.js";
import { PHOTO_ACCEPT, photoOfFile } from "../workspace-photo.js";
import { useInviteDialog } from "./invite-dialog.js";
import { ReadFailed, replayMaskedError } from "./marks.js";
import { MenuRow } from "./menu-row.js";
import { shownWorkspace } from "./settings-rows.js";
import { SECTION as SECTION_HEAD, settingsSectionHead } from "./settings-sections.js";
import {
  WORKSPACE_SERVICE_COUNT,
  WorkspaceConnectionRows,
  WorkspaceIntegrationPage,
} from "./workspace-integrations.js";

/**
 * workspace-page.tsx -- Settings' Workspace page: the workspace the sidebar lists, its members and invitations, its integrations, and the way out of it.
 *
 * The page shows the workspace the tasks' sidebar lists and no other, so
 * there is one choice of workspace in the window: a Settings link that names
 * another lists it in the sidebar first. Workspace connections holds what
 * the workspace connects for everyone, named apart from the account's own
 * Integrations page; GitHub's row is the one place a workspace's
 * repositories are set.
 *
 * Its rows are the Settings kit's: a row's one constructive act stands at
 * its end, and the rest are its ⋯'s (`menu-row.tsx`), each act that cannot
 * be undone asking first in the confirm dialog, whose refusal is said where
 * it was asked. The page draws whole: while the members or the invitations
 * are being read their loading lines hold the page back (`SettingsLine`),
 * and a read that failed says so with Retry.
 */

const INVITE_LINK_COPIED = "Invite link copied";

/** What the owner's delete says: its press, its running verb, its row's line, and what goes for everyone and what stays installed. */
export const DELETE_WORDS = {
  PRESS: "Delete",
  VERB: "Delete workspace",
  RUNNING: "Deleting",
  /** The toast once the delete has landed, the workspace's name in it, so it stays masked in a recording. */
  DELETED: (name: string) => `${name} was deleted`,
  LINE: `Deletes it and everything in it for every member. ${IRREVERSIBLE_WORDS}`,
  GONE: "Its tasks, agents and their transcripts, automations, memory, and invitations are deleted for everyone.",
  AGENTS: "Agents still working in it stop.",
  INSTALLED:
    "The GitHub App, the Slack bot, and the Sentry integration stay installed on GitHub, Slack, and Sentry. Remove them there if you no longer need them.",
} as const;

type TransferAskResult = { gate: string; question: DialogQuestion };

/**
 * The one question either door to the handover asks, a member row's Make
 * owner and the owner's Transfer ownership: its title names the new owner
 * where the door already knows them, and the act waits on the workspace's
 * name typed, since only the new owner can give it back.
 */
function transferAsk(workspace: Workspace, heir: string | undefined): TransferAskResult {
  return {
    gate: workspace.name,
    question: {
      title: transferQuestionTitle(workspace.name, heir),
      body: TRANSFER_WORDS.BODY,
      verb: TRANSFER_WORDS.VERB,
      running: TRANSFER_WORDS.RUNNING,
      loss: CONFIRM_LOSS.AFFECTS_OTHERS,
      replayUnmasked: true,
      titleReplayMasked: true,
    },
  };
}

/** The outline face an invited address wears until it is a member, so its words stand in the members' column. */
const INVITED_ACTOR = { kind: ACTOR_KIND.SOMEONE, reason: SOMEONE_REASON.UNNAMED } as const;

/** The most rows that stand for the members while they are read, however many the workspace counts. */
const MEMBERS_SKELETON_MOST = 5;

/** How tall a member's row is taken to stand before it is measured, a face beside a name over an email, in pixels. */
const MEMBER_ESTIMATE_PX = 60;

/** A member's row while the members are read: their face at a card's size, the email under the name, the role and the ⋯. */
const MEMBER_ROW_SKELETON: SettingsRowSkeletonLayout = {
  described: true,
  mark: actorMarkWidth(ACTOR_SIZE.CARD),
  controls: [SETTINGS_SKELETON_CONTROL.VALUE],
  end: [SETTINGS_SKELETON_CONTROL.MORE],
};

/** An invitation's row while the invitations are read: the invited face, the role and expiry under the email, Copy link and the ⋯. */
const INVITATION_ROW_SKELETON: SettingsRowSkeletonLayout = {
  described: true,
  mark: actorMarkWidth(ACTOR_SIZE.CARD),
  controls: [SETTINGS_SKELETON_CONTROL.BUTTON],
  end: [SETTINGS_SKELETON_CONTROL.MORE],
};

/**
 * The page's groups before the workspaces are read: the identity, unheaded,
 * its tile at a card's size; the members; and a row to each integration, its
 * mark leading and its › at its end.
 */
const WORKSPACE_SKELETON: readonly SettingsSectionSkeletonLayout[] = [
  {
    headed: false,
    rows: [
      {
        described: true,
        mark: actorMarkWidth(ACTOR_SIZE.CARD),
        controls: [SETTINGS_SKELETON_CONTROL.BUTTON],
      },
    ],
  },
  { headed: true, rows: [MEMBER_ROW_SKELETON] },
  {
    headed: true,
    rows: Array.from({ length: WORKSPACE_SERVICE_COUNT }, () => ({
      described: true,
      mark: SETTINGS_ROW_MARK_WIDTH,
      controls: [],
      end: [SETTINGS_SKELETON_CONTROL.MORE],
    })),
  },
];

/** A list as the page reads it: still reading, read, or refused with a line and the error it failed with. */
type ListRead<Item> =
  | { readonly items: readonly Item[] }
  | { readonly failed: string; readonly error: unknown }
  | undefined;

/**
 * The workspace's members as the host holds them while the page stands
 * (`LIVE_READ.WORKSPACE_MEMBERS`): whatever moves them, here or elsewhere,
 * is drawn there, a write of the page's own from its answer on. Retry reads
 * them again.
 */
function useMembersRead(workspace: Workspace) {
  const members = useQuery(workspaceMembersQuery(workspace.id));
  const { mutate } = useMutation(workspaceMembersRetryMutation());

  const read: ListRead<WorkspaceMember> =
    members.data !== undefined
      ? { items: members.data.members }
      : members.isError
        ? { failed: WORKSPACE_READ_FAILED.MEMBERS, error: members.error }
        : undefined;

  return { read, retry: () => mutate({ workspaceId: workspace.id }) };
}

/**
 * One member's row, its ⋯ holding what the reader may do to them
 * (`memberActs`). Make admin and Make member take hold at once, since either
 * is undone by the other; Make owner and Remove from workspace ask first. A
 * role change refused is said under the row, and a removal refused, its row
 * back, in a toast.
 */
function MemberRow({
  workspace,
  member,
  readerId,
  slotted,
}: {
  workspace: Workspace;
  member: WorkspaceMember;
  /** The reader's account id, whose own row wears You. */
  readerId: string | undefined;
  /** Whether the list's rows may carry a ⋯, so one without keeps its room. */
  slotted: boolean;
}): React.JSX.Element {
  const { mutateAsync: sendWorkspaceTransfer, ...transferring } = useMutation(
    actMutation(ACT_KIND.WORKSPACE_TRANSFER),
  );

  const { mutateAsync: sendWorkspaceMemberRole } = useMutation(
    actMutation(ACT_KIND.WORKSPACE_MEMBER_ROLE),
  );

  const { mutate: sendWorkspaceMemberRemove } = useMutation(
    pressMutation(ACT_KIND.WORKSPACE_MEMBER_REMOVE),
  );

  const workspaceId = workspace.id;
  const { userId } = member;
  const may = memberActs(workspace, member, userId === readerId);
  const [refusal, setRefusal] = useState<string>();
  const answered = () => ANSWER_ACCEPTED;

  // Note that the dialog lets go at once, since the row it stands in goes with the removal the host draws on the press.
  const remove = useConfirmDialog(
    { subject: may.remove, surfaceOpen: true },
    neverBusyAct(() => sendWorkspaceMemberRemove({ workspaceId, userId })),
    confirmFailure(FAILURE_SURFACE.WORKSPACE_MEMBER_REMOVE, { workspaceId }),
  );

  const makeOwnerAct = useConfirmAct(transferring, {
    send: () => sendWorkspaceTransfer({ workspaceId, userId }),
    answered,
    failed: refusedWith,
  });

  const makeOwner = useConfirmDialog(
    { subject: may.transfer, surfaceOpen: true },
    makeOwnerAct,
    confirmFailure(FAILURE_SURFACE.WORKSPACE_TRANSFER, { workspaceId }),
  );

  const giveRole = (role: WorkspaceInvitation["role"]) => {
    setRefusal(undefined);
    sendWorkspaceMemberRole({ workspaceId, userId, role }).catch((refused: Error) =>
      setRefusal(refused.message),
    );
  };

  const openPerson = useOpenPerson();

  // Note that Open profile is the one way to the person, whose page holds their Copy link.
  const profileActs = [
    ...(openPerson === undefined
      ? []
      : [
          {
            label: "Open profile",
            icon: <UserRoundIcon />,
            onSelect: () => openPerson(userId, member.name, workspaceId),
          },
        ]),
  ];

  const roleActs = [
    ...(may.promote
      ? [
          {
            label: MEMBER_WORDS.MAKE_ADMIN,
            icon: <ShieldIcon />,
            onSelect: () => giveRole(INVITATION_ROLE.ADMIN),
          },
        ]
      : []),
    ...(may.demote
      ? [
          {
            label: MEMBER_WORDS.MAKE_MEMBER,
            icon: <UserIcon />,
            onSelect: () => giveRole(INVITATION_ROLE.MEMBER),
          },
        ]
      : []),
    ...(may.transfer
      ? [{ label: MEMBER_WORDS.MAKE_OWNER, icon: <CrownIcon />, onSelect: makeOwner.ask }]
      : []),
  ];

  const removeActs = may.remove
    ? [
        {
          label: MEMBER_WORDS.REMOVE,
          danger: true,
          onSelect: remove.ask,
        },
      ]
    : [];

  const acting = profileActs.length + roleActs.length + removeActs.length > 0;

  return (
    <Stack gap={GAP.NONE}>
      <MenuRow
        thing={member.name}
        actions={[profileActs, roleActs, removeActs]}
        row={{
          leading: (
            <ReplayMask>
              <ActorMark actor={memberActor(member, readerId)} size={ACTOR_SIZE.CARD} />
            </ReplayMask>
          ),
          label: <PersonName name={member.name} you={userId === readerId} />,
          description: (
            <OneLine hint={wholeWordsHint(member.email)}>
              <ReplayMask>{member.email}</ReplayMask>
            </OneLine>
          ),
          error: replayMaskedError(refusedShown(refusal, FAILURE_SURFACE.WORKSPACE_MEMBER)),
          control: <SettingsRowValue>{ROLE_WORDS[member.role]}</SettingsRowValue>,
          end: slotted && !acting ? <SettingsRowActSlot /> : null,
        }}
      />
      <ConfirmDialog
        open
        confirm={remove}
        question={{
          title: MEMBER_WORDS.REMOVE_QUESTION(member.name),
          body: MEMBER_WORDS.REMOVE_BODY,
          verb: MEMBER_WORDS.REMOVE_VERB,
          running: MEMBER_WORDS.REMOVE_RUNNING,
          loss: CONFIRM_LOSS.AFFECTS_OTHERS,
          replayUnmasked: true,
          titleReplayMasked: true,
        }}
      />
      <ConfirmDialog open confirm={makeOwner} {...transferAsk(workspace, member.name)} />
    </Stack>
  );
}

/**
 * The automations the reader made in the workspace, by name, which a leave
 * stops, held while the leave is asked, so one made in another window
 * meanwhile is named too; undefined until the list is read, and where the
 * service does not say whose they are, which the dialog says without names.
 */
function useOwnAutomations(workspaceId: string, asked: boolean): readonly string[] | undefined {
  const rows = useQuery(automationsQuery(asked ? workspaceId : undefined)).data;

  if (rows === undefined || rows.some((each) => each.mine === undefined)) return undefined;

  return rows.filter((each) => each.mine === true).map((each) => each.name);
}

/**
 * The leave for a member or an admin, drawn as Account's Delete account is.
 * A leave the service carried says so in a toast as the window turns to the
 * personal workspace; a refusal, offline among them, is said in the dialog,
 * which stays open to try again.
 */
function MemberLeave({
  workspace,
  ownName,
  onLeft,
}: {
  workspace: Workspace;
  ownName: string | undefined;
  onLeft: () => void;
}): React.JSX.Element {
  const { mutateAsync: sendWorkspaceLeave, ...leaving } = useMutation(
    actMutation(ACT_KIND.WORKSPACE_LEAVE),
  );

  const toast = useToast();
  const workspaceId = workspace.id;

  const leaveAct = useConfirmAct(leaving, {
    send: () =>
      sendWorkspaceLeave({ workspaceId }).then(() => {
        toast({
          words: LEAVE_WORDS.LEFT(workspace.name),
          tone: STATUS_TONE.COMPLETE,
          glyph: GLYPH.WORKSPACE,
        });
        onLeft();
      }),
    answered: () => ANSWER_ACCEPTED,
    failed: refusedWith,
  });

  const leave = useConfirmDialog(
    { subject: true, surfaceOpen: true },
    leaveAct,
    confirmFailure(FAILURE_SURFACE.WORKSPACE_LEAVE),
  );

  const ownAutomations = useOwnAutomations(workspaceId, leave.stage !== CONFIRM_STAGE.RESTING);

  const automationsLine =
    ownAutomations === undefined
      ? LEAVE_WORDS.AUTOMATIONS
      : ownAutomations.length === 0
        ? undefined
        : LEAVE_WORDS.AUTOMATIONS_NAMED(ownAutomations);

  return (
    <>
      <SettingsRow
        label={
          <>
            Leave <ReplayMask>{workspace.name}</ReplayMask>
          </>
        }
        description={LEAVE_WORDS.LINE}
      >
        {() => (
          <Button
            variant={BUTTON_VARIANT.DANGER_OUTLINE}
            busy={leave.busy}
            busyLabel={LEAVE_WORDS.RUNNING}
            onClick={leave.ask}
          >
            Leave
          </Button>
        )}
      </SettingsRow>
      <ConfirmDialog
        open
        confirm={leave}
        question={{
          title: LEAVE_WORDS.QUESTION(workspace.name),
          body: LEAVE_WORDS.LINE,
          verb: LEAVE_WORDS.VERB(workspace.name),
          running: LEAVE_WORDS.RUNNING,
          loss: CONFIRM_LOSS.IRREVERSIBLE,
        }}
      >
        <ConfirmConsequences
          lines={[
            LEAVE_WORDS.TASKS(workspace.name),
            LEAVE_WORDS.AGENTS,
            ...(automationsLine === undefined ? [] : [automationsLine]),
            // An invitation is the workspace's, so one an admin sent outlives their leaving; a member sends none.
            ...(workspace.role === WORKSPACE_ROLE.ADMIN ? [LEAVE_WORDS.INVITATIONS] : []),
            LEAVE_WORDS.OWN(ownName),
          ]}
        />
      </ConfirmDialog>
    </>
  );
}

/**
 * The admins the owner may hand the workspace to, as the transfer dialog's
 * field chip, each in the shared menu as every people menu lists them
 * (`memberRows`): face, name, email beside it, and card.
 */
function HeirChip({
  id,
  admins,
  chosen,
  onChoose,
}: {
  /** The id the dialog's field names the chip by. */
  id: string;
  admins: readonly WorkspaceMember[];
  chosen: WorkspaceMember;
  onChoose: (heir: WorkspaceMember) => void;
}): React.JSX.Element {
  const menu = useMenu(true);
  const door = useRef<HTMLButtonElement | null>(null);

  // Note that a container holds the chip wide enough for a name, because width is its place's.
  return (
    <>
      <div className="grid min-w-heir-least max-w-full self-start">
        <Chip
          look={CHIP_LOOK.FIELD}
          chevron
          ref={door}
          id={id}
          aria-label={`${TRANSFER_WORDS.NEW_OWNER}: ${chosen.name}`}
          {...menu.trigger()}
        >
          <ReplayMask>
            <ActorMark actor={memberActor(chosen, undefined)} size={ACTOR_SIZE.INLINE} />
          </ReplayMask>
          <ChipName>
            <ReplayMask>{chosen.name}</ReplayMask>
          </ChipName>
        </Chip>
      </div>
      {menu.drawn === undefined ? null : (
        <ActionMenu
          label={TRANSFER_WORDS.NEW_OWNER}
          menu={menu.drawn}
          groups={[
            memberRows(admins, undefined).map((row) => ({
              // Note that an admin is keyed by their id, because two may share a name.
              key: row.member.userId,
              label: row.label,
              detail: row.detail,
              detailPlace: MENU_DETAIL.BESIDE,
              icon: row.icon,
              card: row.card,
              checked: row.member.userId === chosen.userId,
              onSelect: () => onChoose(row.member),
            })),
          ]}
          onClose={menu.close}
        />
      )}
    </>
  );
}

/**
 * The owner's leave, which waits on the workspace being handed over to an
 * admin, the first listed unless another is chosen. The reader's own new
 * role arrives with the followed workspaces, which turns this row into a
 * member's leave.
 */
function OwnerLeave({
  workspace,
  members,
}: {
  workspace: Workspace;
  members: ListRead<WorkspaceMember>;
}): React.JSX.Element {
  const { mutateAsync: sendWorkspaceTransfer, ...transferring } = useMutation(
    actMutation(ACT_KIND.WORKSPACE_TRANSFER),
  );

  // Note that the admins stand in the order the menu lists them, so the first offered is the first listed.
  const admins = memberRows(
    members !== undefined && "items" in members
      ? members.items.filter((each) => each.role === WORKSPACE_ROLE.ADMIN)
      : [],
    undefined,
  ).map((row) => row.member);

  const [chosenId, setChosenId] = useState<string>();
  const heir = admins.find((each) => each.userId === chosenId) ?? admins[0];
  // Note that an owner alone in the workspace has no member to promote, so the way out is an invitation or Delete.
  const alone = members !== undefined && "items" in members && members.items.length === 1;
  const stuck = alone ? LEAVE_WORDS.OWNER_ALONE : LEAVE_WORDS.OWNER_NO_ADMIN;

  const transferAct = useConfirmAct(transferring, {
    send: () =>
      heir === undefined
        ? Promise.resolve()
        : sendWorkspaceTransfer({ workspaceId: workspace.id, userId: heir.userId }),
    answered: () => ANSWER_ACCEPTED,
    failed: refusedWith,
  });

  const transfer = useConfirmDialog(
    { subject: heir !== undefined, surfaceOpen: true },
    transferAct,
    confirmFailure(FAILURE_SURFACE.WORKSPACE_TRANSFER),
  );

  return (
    <>
      <SettingsRow
        label={
          <>
            Leave <ReplayMask>{workspace.name}</ReplayMask>
          </>
        }
        description={heir === undefined ? stuck : LEAVE_WORDS.OWNER}
      >
        {() =>
          heir === undefined ? null : (
            <Button
              variant={BUTTON_VARIANT.OUTLINE}
              busy={transfer.busy}
              busyLabel={TRANSFER_WORDS.RUNNING}
              onClick={() => transfer.ask()}
            >
              {TRANSFER_WORDS.VERB}
            </Button>
          )
        }
      </SettingsRow>
      {/* Note that the new owner goes unnamed in the title, because the field below chooses them. */}
      {heir === undefined ? null : (
        <ConfirmDialog open confirm={transfer} {...transferAsk(workspace, undefined)}>
          <FormField label={TRANSFER_WORDS.NEW_OWNER}>
            {(field) => (
              <HeirChip
                id={field.id}
                admins={admins}
                chosen={heir}
                onChoose={(each) => setChosenId(each.userId)}
              />
            )}
          </FormField>
        </ConfirmDialog>
      )}
    </>
  );
}

/**
 * The owner's delete of a team workspace, drawn and answered as Leave is.
 * Its confirm waits on the workspace's name typed, since it is deleted for
 * every member and nobody can bring it back. An agent still starting never
 * refuses it: the service retires its session and deletes all the same.
 */
function WorkspaceDelete({
  workspace,
  onDeleted,
}: {
  workspace: Workspace;
  onDeleted: () => void;
}): React.JSX.Element {
  const { mutateAsync: sendWorkspaceDelete, ...deleting } = useMutation(
    actMutation(ACT_KIND.WORKSPACE_DELETE),
  );

  const toast = useToast();
  const workspaceId = workspace.id;

  const deleteAct = useConfirmAct(deleting, {
    send: () =>
      sendWorkspaceDelete({ workspaceId }).then(() => {
        toast({
          words: DELETE_WORDS.DELETED(workspace.name),
          tone: STATUS_TONE.COMPLETE,
          glyph: GLYPH.DELETE,
        });
        onDeleted();
      }),
    answered: () => ANSWER_ACCEPTED,
    failed: refusedWith,
  });

  const removal = useConfirmDialog(
    { subject: true, surfaceOpen: true },
    deleteAct,
    confirmFailure(FAILURE_SURFACE.WORKSPACE_DELETE),
  );

  return (
    <>
      <SettingsRow
        label={
          <>
            Delete <ReplayMask>{workspace.name}</ReplayMask>
          </>
        }
        description={DELETE_WORDS.LINE}
      >
        {() => (
          <Button
            variant={BUTTON_VARIANT.DANGER_OUTLINE}
            busy={removal.busy}
            busyLabel={DELETE_WORDS.RUNNING}
            onClick={removal.ask}
          >
            {DELETE_WORDS.PRESS}
          </Button>
        )}
      </SettingsRow>
      <ConfirmDialog
        open
        confirm={removal}
        gate={workspace.name}
        question={{
          title: `Delete ${workspace.name}?`,
          body: DELETE_WORDS.LINE,
          verb: DELETE_WORDS.VERB,
          running: DELETE_WORDS.RUNNING,
          loss: CONFIRM_LOSS.IRREVERSIBLE,
          replayUnmasked: true,
          titleReplayMasked: true,
        }}
      >
        <ConfirmConsequences
          lines={[DELETE_WORDS.GONE, DELETE_WORDS.AGENTS, DELETE_WORDS.INSTALLED]}
        />
      </ConfirmDialog>
    </>
  );
}

/**
 * The page's last group, the way out of the workspace: a member's or an
 * admin's leave, or the owner's, which waits on a handover, and under it the
 * owner's delete; none for the owner of the account's own first workspace,
 * which cannot be left, handed over, or deleted.
 */
function LeaveGroup({
  workspace,
  members,
  ownName,
  onLeft,
}: {
  workspace: Workspace;
  members: ListRead<WorkspaceMember>;
  /** The name of the account's own workspace, which a leave leaves alone; absent from a service that names none. */
  ownName: string | undefined;
  onLeft: () => void;
}): React.JSX.Element | null {
  const owner = workspace.role === WORKSPACE_ROLE.OWNER;

  if (owner && workspace.personal === true) return null;

  return (
    <SettingsSection anchor={SETTINGS_SECTION.LEAVE}>
      {owner ? (
        <>
          <OwnerLeave workspace={workspace} members={members} />
          <WorkspaceDelete workspace={workspace} onDeleted={onLeft} />
        </>
      ) : (
        <MemberLeave workspace={workspace} ownName={ownName} onLeft={onLeft} />
      )}
    </SettingsSection>
  );
}

/** The chosen workspace's members, as `useMembersRead` holds them. */
function TeamMembers({
  workspace,
  readerId,
  members,
  onRetry,
}: {
  workspace: Workspace;
  readerId: string | undefined;
  members: ListRead<WorkspaceMember>;
  onRetry: () => void;
}): React.JSX.Element {
  if (members === undefined) {
    return (
      <SettingsRowsSkeleton
        label={readingWords("the members")}
        rows={Array.from(
          { length: Math.min(workspace.memberCount ?? 1, MEMBERS_SKELETON_MOST) },
          () => MEMBER_ROW_SKELETON,
        )}
      />
    );
  }

  if ("failed" in members)
    return (
      <ReadFailed
        line={members.failed}
        surface={FAILURE_SURFACE.WORKSPACE_MEMBERS_READ}
        error={members.error}
        onRetry={onRetry}
      />
    );

  return <MemberRows workspace={workspace} readerId={readerId} members={members.items} />;
}

/**
 * The members' rows, drawing only those near the view (`VirtualRows`) in
 * the page's own scroller, so a large workspace draws as quickly as a small
 * one; the row whose ⋯ holds the keyboard stays drawn wherever the page is
 * scrolled.
 */
function MemberRows({
  workspace,
  readerId,
  members,
}: {
  workspace: Workspace;
  readerId: string | undefined;
  members: readonly WorkspaceMember[];
}): React.JSX.Element {
  const { scroller, shiftedBy } = usePageScroll();
  const keys = useMemo(() => members.map((member) => member.userId), [members]);

  return (
    <VirtualRows
      scroller={scroller}
      shiftedBy={shiftedBy}
      keys={keys}
      estimate={MEMBER_ESTIMATE_PX}
      anchor={VIRTUAL_ROWS_ANCHOR.START}
      holdsFocus
      aria-label="Members"
    >
      {(index) => {
        const member = members[index];

        return member === undefined ? null : (
          <MemberRow
            workspace={workspace}
            member={member}
            readerId={readerId}
            slotted={managesWorkspace(workspace)}
          />
        );
      }}
    </VirtualRows>
  );
}

/**
 * Members' Invite, for an owner or an admin, which opens the card inviting
 * addresses (`useInviteDialog`). A link or a search result naming the
 * invitations lands on it.
 */
function InviteButton({ workspace }: { workspace: Workspace }): React.JSX.Element {
  const invite = useInviteDialog({
    workspaceId: workspace.id,
    workspaceName: workspace.name,
    owner: workspace.role === WORKSPACE_ROLE.OWNER,
  });

  return (
    <div {...searchAnchorProps(SETTINGS_SECTION.INVITATIONS)}>
      <Button variant={BUTTON_VARIANT.OUTLINE} icon={<PlusIcon />} onClick={invite.ask}>
        Invite
      </Button>
      {invite.dialog}
    </div>
  );
}

/**
 * The workspace's invitations still pending, for an owner or an admin.
 * Revoke invitation asks first in the accent rather than red: inviting the
 * address again undoes it, but the link already sent to the invitee stops
 * working. A cancel is drawn by the host on the press, and one refused, its
 * invitation back, is said in a toast.
 */
function Invitations({ workspaceId }: { workspaceId: string }): React.JSX.Element {
  const { mutate: sendWorkspaceInvitationCancel } = useMutation(
    pressMutation(ACT_KIND.WORKSPACE_INVITATION_CANCEL),
  );

  const copy = useCopyToast();
  const invitations = useQuery(workspaceInvitationsQuery(workspaceId));
  const retry = useMutation(workspaceInvitationsRetryMutation());
  const pending = invitations.data;

  const cancel = (invitationId: string) =>
    sendWorkspaceInvitationCancel({ workspaceId, invitationId });

  // Note that the question goes with its invitation, canceled or accepted meanwhile.
  const [canceling, setCanceling] = useState<WorkspaceInvitation>();

  const cancellation = useConfirmDialog(
    {
      subject: canceling !== undefined && (pending ?? []).some((one) => one.id === canceling.id),
      surfaceOpen: true,
    },
    neverBusyAct(() => {
      if (canceling !== undefined) cancel(canceling.id);
    }),
    confirmFailure(FAILURE_SURFACE.WORKSPACE_INVITATION_CANCEL),
  );

  return (
    <>
      {invitations.isError ? (
        <ReadFailed
          line={WORKSPACE_READ_FAILED.INVITATIONS}
          surface={FAILURE_SURFACE.WORKSPACE_INVITATIONS_READ}
          error={invitations.error}
          onRetry={() => retry.mutate({ workspaceId })}
        />
      ) : pending === undefined ? (
        <SettingsRowsSkeleton
          label={readingWords("the invitations")}
          rows={[INVITATION_ROW_SKELETON]}
        />
      ) : null}
      {(pending ?? []).map((one) => (
        <MenuRow
          key={one.id}
          thing={one.email}
          alone
          // Note that an invitation still sending has no link or id of the service's yet, so it offers neither Cancel nor Copy link until it is made.
          actions={
            one.sending === true
              ? []
              : [
                  {
                    label: INVITATION_WORDS.CANCEL,
                    danger: true,
                    onSelect: () => {
                      setCanceling(one);
                      cancellation.ask();
                    },
                  },
                ]
          }
          row={{
            leading: <ActorMark actor={INVITED_ACTOR} size={ACTOR_SIZE.CARD} />,
            label: (
              <OneLine hint={wholeWordsHint(one.email)}>
                <ReplayMask>{one.email}</ReplayMask>
              </OneLine>
            ),
            description: (
              <>
                {INVITATION_WORDS.INVITED_AS(ROLE_WORDS[one.role])}, expires{" "}
                <ReplayMask>{dayText(Date.parse(one.expiresAt))}</ReplayMask>
              </>
            ),
            // The service mails the accept link where the deployment names a sender; Copy link sends it by hand.
            control: (
              <Button
                variant={BUTTON_VARIANT.OUTLINE}
                disabled={one.sending === true}
                onClick={() => copy(one.acceptUrl, INVITE_LINK_COPIED)}
              >
                Copy link
              </Button>
            ),
          }}
        />
      ))}
      <ConfirmDialog
        open
        confirm={cancellation}
        question={{
          title: INVITATION_WORDS.CANCEL_QUESTION,
          body: INVITATION_WORDS.CANCEL_BODY(canceling?.email ?? ""),
          verb: INVITATION_WORDS.CANCEL,
          running: INVITATION_WORDS.CANCEL_RUNNING,
          loss: CONFIRM_LOSS.AFFECTS_OTHERS,
          replayUnmasked: true,
          bodyReplayMasked: true,
        }}
      />
    </>
  );
}

/** What Settings' Workspace page is handed: the workspaces, the one the sidebar lists, and the fall back after a leave. */
export interface WorkspaceSettingsControl {
  /** Every workspace the account is a member of, its first one first. */
  workspaces: readonly Workspace[];
  /** The workspace the sidebar lists, which the page shows; absent before the workspaces are read. */
  workspaceId: string | undefined;
  /** Lands the window on the account's own workspace, at rest with no task open, once a workspace is left or deleted. */
  onLeft: (workspaceId: string) => void;
  /**
   * Whether the read the workspaces arrive with failed, so none will arrive
   * until it is asked again. It fails only on a list of none, the app's own
   * failure with nothing beneath it, so its `ReadFailed` names no error.
   */
  listFailed: boolean;
  onRetryList: () => void;
}

/** What the slug's dialog says: the ⋯ item that opens it, which is its title too, and its act. */
const SLUG_WORDS = {
  CHANGE: "Change URL",
  SAVE: "Save",
  SAVING: "Saving",
} as const;

/** The slug's dialog: the press that opens the card, and the card. */
interface SlugAsk {
  ask: () => void;
  dialog: React.JSX.Element;
}

/**
 * The workspace's slug, which every link to the workspace is written under
 * and its owner alone changes. A shape problem is said in the words the
 * service refuses it with. Save stands the new slug at once, as the host
 * draws it on the press; one the service refuses, as one another workspace
 * holds, goes back, its words in a toast. The slug it leaves stays the
 * workspace's, so no link written under it stops opening.
 */
function useSlugDialog(workspace: Workspace): SlugAsk {
  const { mutate: sendWorkspaceSlugSet } = useMutation(pressMutation(ACT_KIND.WORKSPACE_SLUG_SET));
  const workspaceId = workspace.id;
  const standing = workspace.slug ?? "";
  const [slug, setSlug] = useState(standing);
  const field = useRef<HTMLInputElement | null>(null);
  const problem = workspaceSlugProblemOf(slug);
  const shown = problem === undefined ? undefined : WORKSPACE_SLUG_REFUSAL[problem];

  const confirm = useConfirmDialog(
    { subject: workspace.role === WORKSPACE_ROLE.OWNER, surfaceOpen: true },
    neverBusyAct(() => sendWorkspaceSlugSet({ workspaceId, slug })),
    confirmFailure(FAILURE_SURFACE.WORKSPACE_WRITE, { workspaceId }),
  );

  const form = useFormDialog(confirm, problem === undefined && slug !== standing);

  const dialog = (
    <Dialog
      open={form.open}
      title={SLUG_WORDS.CHANGE}
      replayUnmasked
      busy={form.settling}
      initialFocus={field}
      onDismiss={form.dismiss}
      actions={
        <DialogActions
          onCancel={form.dismiss}
          act={{
            verb: SLUG_WORDS.SAVE,
            tone: DIALOG_TONE.PRIMARY,
            running: SLUG_WORDS.SAVING,
            ...form.act,
          }}
        />
      }
    >
      <FormField
        label="URL path"
        description={
          <>
            {LINK_HOME.HOST}/<ReplayMask>{slug}</ReplayMask>
          </>
        }
        error={inputProblem(shown)}
      >
        {(control) => (
          <TextField
            ref={field}
            field={control}
            autoComplete={TEXT_FIELD_AUTO_COMPLETE.OFF}
            spellCheck={false}
            autoCorrect={false}
            value={slug}
            disabled={form.settling}
            onEnter={form.submit}
            onChange={setSlug}
          />
        )}
      </FormField>
    </Dialog>
  );

  return {
    ask: () => {
      setSlug(standing);
      confirm.ask();
    },
    dialog,
  };
}

/** A workspace's rename as its mutation is asked; refused where the service refuses the call. */
const WORKSPACE_RENAME_TERMS: RenameTerms<
  ActResult<typeof ACT_KIND.WORKSPACE_RENAME>,
  ActVariables<typeof ACT_KIND.WORKSPACE_RENAME>
> = {
  ask: (workspaceId, name) => ({ workspaceId, name }),
  asked: ({ workspaceId, name }) => ({ subjectId: workspaceId, name }),
  refused: () => false,
};

/**
 * The page's first row, drawn as Account's account row is: the workspace's
 * tile, its name, renamed by pressing it (`RenamableName`), and who shares
 * it. An account's first workspace is named by its owner's account name, so
 * its name is drawn plain. The new name stands
 * at once, as the host draws it on the press, and the photo once the
 * service answers it; a refusal, its name back, or a file that cannot be a
 * photo, is said under the row until the next try.
 */
function WorkspaceIdentity({ workspace }: { workspace: Workspace }): React.JSX.Element {
  const { mutateAsync: sendWorkspacePhotoSet } = useMutation(
    actMutation(ACT_KIND.WORKSPACE_PHOTO_SET),
  );

  const workspaceId = workspace.id;
  const manages = managesWorkspace(workspace);
  const renamable = manages && workspace.personal !== true;
  const renaming = useMutation(actMutation(ACT_KIND.WORKSPACE_RENAME));
  const rename = useInlineRename(workspaceId, renameWrite(renaming, WORKSPACE_RENAME_TERMS));
  const [uploading, setUploading] = useState(false);
  const [refusal, setRefusal] = useState<string>();
  const set = workspace.photoVersion !== undefined;
  const photoRemoving = useMutation(actMutation(ACT_KIND.WORKSPACE_PHOTO_SET));

  const removeAct = useConfirmAct(photoRemoving, {
    send: () => photoRemoving.mutateAsync({ workspaceId, photo: null }),
    answered: () => ANSWER_ACCEPTED,
    failed: refusedWith,
  });

  const remove = useConfirmDialog(
    { subject: manages && set, surfaceOpen: true },
    removeAct,
    confirmFailure(FAILURE_SURFACE.WORKSPACE_WRITE),
  );

  const end = ({ value: name }: InlineEditEnd) => {
    // Note that a field reopened over a refused name and typed back to the one drawn changes nothing.
    rename.end(name === workspace.name ? undefined : name);
  };

  const upload = (file: File) => {
    setRefusal(undefined);
    setUploading(true);
    photoOfFile(file)
      .then((read) => {
        if ("refusal" in read) throw new Error(read.refusal);

        return sendWorkspacePhotoSet({ workspaceId, photo: read.photo });
      })
      .then(
        () => undefined,
        (refused: Error) => setRefusal(refused.message),
      )
      .finally(() => setUploading(false));
  };

  const picker = useFilePicker({
    accept: PHOTO_ACCEPT,
    onFiles: ([picked]) => {
      if (picked !== undefined) upload(picked);
    },
  });

  const slugging = useSlugDialog(workspace);

  const slugActs =
    workspace.role === WORKSPACE_ROLE.OWNER
      ? [{ label: SLUG_WORDS.CHANGE, icon: <GLYPH.LINK />, onSelect: slugging.ask }]
      : [];

  // Note that the photo's acts are its tile's own (`PhotoPick`), as setup and New workspace draw it, so the ⋯ holds the slug alone.
  const actions = slugActs.length === 0 ? [] : [slugActs];
  const tileUrl = useWorkspaceTileUrl(workspace);

  return (
    <Stack gap={GAP.NONE} {...searchAnchorProps(SETTINGS_SEARCH_ROW.WORKSPACE_RENAME)}>
      <MenuRow
        thing="Workspace"
        anchor={SETTINGS_SEARCH_ROW.WORKSPACE_SLUG}
        actions={actions}
        row={{
          leading: manages ? (
            <PhotoPick
              name={workspace.name}
              unnamed={workspace.name}
              id={workspace.id}
              photo={tileUrl}
              picker={{
                ...picker,
                open: () => {
                  setRefusal(undefined);
                  picker.open();
                },
              }}
              // An upload still under way would put a photo back after its removal, so none is asked meanwhile.
              onRemove={set && !uploading ? remove.ask : undefined}
              disabled={remove.busy}
              uploading={uploading}
            />
          ) : (
            <ReplayMask>
              <WorkspaceTile workspace={workspace} size={TILE_SIZE.HEAD} />
            </ReplayMask>
          ),
          label: (
            <ReplayMask>
              <RenamableName
                value={rename.asked ?? workspace.name}
                label="Workspace name"
                editing={rename.editing}
                onBegin={renamable ? rename.begin : undefined}
                maxLength={WORKSPACE_BOUNDS.MAX_NAME_CHARS}
                onEnd={end}
              />
            </ReplayMask>
          ),
          description: workspaceSharedWords(workspace.memberCount, workspace.personal === true),
          // Note that a rename's refusal is the rename's own, so a photo picked meanwhile does not erase it.
          error: replayMaskedError(
            refusedShown(
              rename.refused ? renaming.error?.message : refusal,
              FAILURE_SURFACE.WORKSPACE_WRITE,
            ),
          ),
        }}
      />
      <ConfirmDialog
        open
        confirm={remove}
        question={{
          title: PHOTO_WORDS.DELETE_QUESTION(workspace.name),
          replayUnmasked: true,
          titleReplayMasked: true,
          body: PHOTO_WORDS.DELETE_BODY,
          verb: PHOTO_WORDS.DELETE,
          running: PHOTO_WORDS.DELETE_RUNNING,
          loss: CONFIRM_LOSS.IRREVERSIBLE,
        }}
      />
      {slugging.dialog}
    </Stack>
  );
}

/**
 * The page for the listed workspace, the members and Workspace connections
 * under the anchors their links have always named, or in its place the page
 * of its own one of Workspace connections' rows opened (`sub`); placeholder
 * sections in the page's shape before the workspaces are read, and Retry
 * where that read failed.
 */
export function WorkspacePage({
  control,
  readerId,
  sub,
  onSubChange,
}: {
  control: WorkspaceSettingsControl;
  /** The signed-in account's id, whose own member row wears You. */
  readerId: string | undefined;
  /** The page of its own that stands in its place, GitHub's, Slack's, or Sentry's; none for the page itself. */
  sub?: SettingsSubPage | undefined;
  /** Opens a page of its own, as a row of Workspace connections does. */
  onSubChange?: ((sub: SettingsSubPage | undefined) => void) | undefined;
}): React.JSX.Element {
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
      <SettingsSectionsSkeleton
        label={readingWords("your workspaces")}
        sections={WORKSPACE_SKELETON}
      />
    );
  }

  if (sub !== undefined)
    return <WorkspaceIntegrationPage key={workspace.id} workspace={workspace} service={sub} />;

  // Keyed to the workspace, so another one listed reads its own members and asks nothing left over.
  return (
    <ShownWorkspace
      key={workspace.id}
      control={control}
      workspace={workspace}
      readerId={readerId}
      onOpen={(service) => onSubChange?.(service)}
    />
  );
}

/** The page over one workspace, its members read once for the groups that read them. */
function ShownWorkspace({
  control,
  workspace,
  readerId,
  onOpen,
}: {
  control: WorkspaceSettingsControl;
  workspace: Workspace;
  readerId: string | undefined;
  /** Opens the page of a row of Workspace connections. */
  onOpen: (service: SettingsSubPage) => void;
}): React.JSX.Element {
  const members = useMembersRead(workspace);
  const ownName = control.workspaces.find((each) => each.personal === true)?.name;

  return (
    <>
      <SettingsSection>
        <WorkspaceIdentity workspace={workspace} />
      </SettingsSection>
      <SettingsSection
        {...settingsSectionHead(SECTION_HEAD.MEMBERS)}
        action={managesWorkspace(workspace) ? <InviteButton workspace={workspace} /> : undefined}
      >
        <TeamMembers
          workspace={workspace}
          readerId={readerId}
          members={members.read}
          onRetry={members.retry}
        />
        {managesWorkspace(workspace) ? <Invitations workspaceId={workspace.id} /> : null}
      </SettingsSection>
      <SettingsSection {...settingsSectionHead(SECTION_HEAD.WORKSPACE_CONNECTIONS)}>
        <WorkspaceConnectionRows workspace={workspace} onOpen={onOpen} />
      </SettingsSection>
      <LeaveGroup
        workspace={workspace}
        members={members.read}
        ownName={ownName}
        onLeft={() => control.onLeft(workspace.id)}
      />
    </>
  );
}
