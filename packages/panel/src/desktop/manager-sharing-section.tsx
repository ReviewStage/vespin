import { AGENT_MACHINE, type AgentSummary } from "@repo/features/agent-wire";
import {
  MANAGER_MEMBERS_WORDS,
  MANAGER_SHARING_WORDS,
  type ManagerMemberFailure,
  type ManagerMembersAnswerView,
  type ManagerMemberWire,
  managerEveryoneCount,
  managerEveryoneWords,
  managerHandedOverLines,
  managerHeir,
  managerLeaveLine,
  managerMemberRefusedNote,
  managerMemberRemovable,
  managerNotHandedOverNote,
} from "@repo/features/manager-members-view";
import { ROW_SEARCH } from "@repo/features/search-score";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { FOLLOWING_WORDS } from "@repo/features/task-followers-model";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import {
  CONFIRM_LOSS,
  ConfirmConsequences,
  ConfirmDialog,
  type DialogQuestion,
  OneLine,
  type MenuRow as PickedRow,
  SETTINGS_SECTION_FRAME,
  SETTINGS_SKELETON_CONTROL,
  SearchPicker,
  type SettingsRowSkeletonLayout,
  SettingsRowsSkeleton,
  SettingsRowValue,
  SettingsSection,
  TEXT_TONE,
  Text,
  useConfirmDialog,
  wholeWordsHint,
} from "@repo/ui";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { useMutation, useQuery } from "@tanstack/react-query";
import { actMutation } from "../act-mutations.js";
import { ACTOR_SIZE, ActorMark, actorMarkWidth, PersonName } from "../actor-ref.js";
import { ANSWER_ACCEPTED, refusedWith, useConfirmAct } from "../confirm-act.js";
import { confirmFailure } from "../failure-report.js";
import { memberReadNote } from "../member-rows.js";
import { ReadFailed } from "../settings/marks.js";
import { MenuRow } from "../settings/menu-row.js";
import { selectWorkspaces, useAppStateSlice } from "../use-app-state.js";
import {
  managerMembersQuery,
  membersOf,
  memberUnreached,
  useMemberWrites,
} from "./manager-members.js";
import {
  ManagerMachinesSection,
  useAddablePeople,
  useWorkspacePerson,
} from "./manager-people-section.js";
import { TILE_SIZE, WorkspaceTile } from "./workspace-tile.js";

const WORDS = MANAGER_SHARING_WORDS;

const EVERYONE = "everyone";

function useSharingAsk({
  question,
  lines,
  send,
  refused,
  onDone,
}: {
  question: DialogQuestion;
  lines: readonly string[];
  send: () => Promise<ManagerMembersAnswerView>;
  refused: (failure: ManagerMemberFailure) => string;
  onDone: () => void;
}) {
  const sending = useMutation({
    mutationFn: async (): Promise<ActionResult> => {
      const answer = await send().catch(memberUnreached);

      return "failure" in answer
        ? { status: ACTION_RESULT_STATUS.REJECTED, reason: refused(answer.failure) }
        : ANSWER_ACCEPTED;
    },
    onSuccess: (answer) => {
      if (answer.status === ACTION_RESULT_STATUS.ACCEPTED) onDone();
    },
  });

  const act = useConfirmAct(sending, { send: () => sending.mutateAsync(), failed: refusedWith });
  const confirm = useConfirmDialog(act, confirmFailure(FAILURE_SURFACE.MANAGER_SETTINGS));

  const dialog = (
    <ConfirmDialog open confirm={confirm} question={{ ...question, titleReplayMasked: true }}>
      {lines.length === 0 ? undefined : (
        <ReplayPrivate>
          {lines.length === 1 ? (
            <Text tone={TEXT_TONE.MUTED}>{lines[0]}</Text>
          ) : (
            <ConfirmConsequences lines={lines} />
          )}
        </ReplayPrivate>
      )}
    </ConfirmDialog>
  );

  return { ask: confirm.ask, dialog };
}

interface Sharing {
  readonly agent: Pick<AgentSummary, "id" | "machine">;
  readonly title: string;
  readonly isPrivate: boolean;
  readonly workspace: Workspace;
  readonly members: readonly ManagerMemberWire[];
  readonly readerId: string | undefined;
  readonly onChanged: () => void;
  readonly onLeft: () => void;
  readonly remove: (userId: string) => void;
}

function EveryoneRow({
  workspace,
  people,
  onRemove,
}: {
  workspace: Workspace;
  people: number | undefined;
  onRemove: () => void;
}): React.JSX.Element {
  const words = managerEveryoneWords(workspace.name);

  return (
    <MenuRow
      thing={words}
      actions={[{ label: WORDS.REMOVE, danger: true, onSelect: onRemove }]}
      row={{
        leading: <WorkspaceTile workspace={workspace} size={TILE_SIZE.HEAD} />,
        label: <ReplayPrivate>{words}</ReplayPrivate>,
        description: people === undefined ? undefined : managerEveryoneCount(people),
      }}
    />
  );
}

function PersonRow({
  sharing,
  member,
  ownsManager,
}: {
  sharing: Sharing;
  member: ManagerMemberWire;
  ownsManager: boolean;
}): React.JSX.Element {
  const { agent, title, isPrivate, workspace, members, readerId, onChanged, onLeft } = sharing;
  const { actor, name, email, you } = useWorkspacePerson(member.userId, workspace.id, readerId);
  const heir = managerHeir(members, member.userId);
  const heirPerson = useWorkspacePerson(heir?.userId ?? member.userId, workspace.id, readerId);
  const { mutateAsync: sendRemove } = useMutation(actMutation(ACT_KIND.AGENTS_REMOVE_MEMBER));
  const { mutateAsync: sendHandOver } = useMutation(actMutation(ACT_KIND.AGENTS_HAND_OVER));
  const leaveLine = managerLeaveLine(heir === undefined ? undefined : heirPerson.name);

  const leaving = useSharingAsk({
    question: {
      title: `Leave ${title}?`,
      verb: MANAGER_MEMBERS_WORDS.LEAVE,
      running: MANAGER_MEMBERS_WORDS.LEAVING,
      loss: CONFIRM_LOSS.IRREVERSIBLE,
    },
    lines: leaveLine === undefined ? [] : [leaveLine],
    send: () => sendRemove({ agentId: agent.id, userId: member.userId }),
    refused: managerMemberRefusedNote,
    onDone: onLeft,
  });

  const handing = useSharingAsk({
    question: {
      title: `Hand over ${title} to ${name}?`,
      verb: WORDS.HAND_OVER,
      running: WORDS.HANDING_OVER,
      loss: CONFIRM_LOSS.AFFECTS_OTHERS,
    },
    lines: managerHandedOverLines(name, agent.machine === AGENT_MACHINE.DEVICE),
    send: () => sendHandOver({ agentId: agent.id, userId: member.userId }),
    refused: managerNotHandedOverNote,
    onDone: onChanged,
  });

  const removable = managerMemberRemovable(sharing, member, readerId);

  return (
    <>
      <MenuRow
        thing={name}
        actions={[
          ...(ownsManager && !member.owner
            ? [{ label: WORDS.HAND_OVER, onSelect: handing.ask }]
            : []),
          ...(removable
            ? [
                {
                  label: WORDS.REMOVE,
                  danger: true,
                  onSelect: isPrivate && you ? leaving.ask : () => sharing.remove(member.userId),
                },
              ]
            : []),
        ]}
        row={{
          leading: (
            <ReplayPrivate>
              <ActorMark actor={actor} size={ACTOR_SIZE.CARD} />
            </ReplayPrivate>
          ),
          label: <PersonName name={name} you={you} />,
          description:
            email === undefined ? undefined : (
              <OneLine hint={wholeWordsHint(email)}>
                <ReplayPrivate>{email}</ReplayPrivate>
              </OneLine>
            ),
          control: member.owner ? (
            <SettingsRowValue>{MANAGER_MEMBERS_WORDS.OWNER}</SettingsRowValue>
          ) : null,
        }}
      />
      {leaving.dialog}
      {handing.dialog}
    </>
  );
}

function AddPeople({
  sharing,
  onAdd,
  onAddEveryone,
}: {
  sharing: Sharing;
  onAdd: (userId: string) => void;
  onAddEveryone: () => void;
}): React.JSX.Element {
  const { isPrivate, workspace, members } = sharing;
  const { directory, rows } = useAddablePeople(members, workspace.id);

  const everyone: PickedRow = {
    id: EVERYONE,
    label: managerEveryoneWords(workspace.name),
    icon: <WorkspaceTile workspace={workspace} size={TILE_SIZE.INLINE} />,
    replayMasked: true,
  };

  return (
    <SearchPicker
      search={ROW_SEARCH}
      label={WORDS.ADD}
      rows={isPrivate ? [everyone, ...rows] : rows}
      noMatch={FOLLOWING_WORDS.NO_MATCH}
      note={memberReadNote(directory)}
      onOpen={directory.refused ? directory.retry : undefined}
      onPick={(id) => (id === EVERYONE ? onAddEveryone() : onAdd(id))}
      replayUnmasked
    />
  );
}

const PERSON_ROW_SKELETON: SettingsRowSkeletonLayout = {
  described: true,
  mark: actorMarkWidth(ACTOR_SIZE.CARD),
  controls: [],
  end: [SETTINGS_SKELETON_CONTROL.MORE],
};

function SharingSkeleton(): React.JSX.Element {
  return (
    <SettingsSection>
      <SettingsRowsSkeleton
        label={WORDS.READING}
        rows={[PERSON_ROW_SKELETON, PERSON_ROW_SKELETON]}
      />
    </SettingsSection>
  );
}

export function ManagerSharingSection({
  agent,
  title,
  onReread,
  onLeft,
}: {
  agent: Pick<AgentSummary, "id" | "machine"> & {
    readonly workspaceId: string | undefined;
    readonly readPrivate: boolean | undefined;
  };
  title: string;
  onReread: () => void;
  onLeft: () => void;
}): React.JSX.Element {
  const { data, error, refetch } = useQuery(managerMembersQuery(agent.id));
  const writes = useMemberWrites(agent.id);
  const workspaces = useAppStateSlice(selectWorkspaces);
  const workspace = workspaces?.find((each) => each.id === agent.workspaceId);
  const { directory } = useAddablePeople([], agent.workspaceId);
  const { readerId } = directory;
  const members = membersOf(data);

  if (members === undefined && (data !== undefined || error !== null)) {
    return (
      <ReadFailed
        line={WORDS.UNREAD}
        surface={FAILURE_SURFACE.MANAGER_SETTINGS}
        about={{ agentId: agent.id }}
        error={data ?? error}
        onRetry={() => void refetch()}
      />
    );
  }

  if (members === undefined || workspace === undefined || agent.readPrivate === undefined) {
    return <SharingSkeleton />;
  }

  const ownsManager = members.some((member) => member.owner && member.userId === readerId);

  const sharing: Sharing = {
    agent,
    title,
    isPrivate: agent.readPrivate,
    workspace,
    members,
    readerId,
    onChanged: () => {
      void writes.reread();
      onReread();
    },
    onLeft,
    remove: writes.remove,
  };

  return (
    <>
      <SettingsSection frame={SETTINGS_SECTION_FRAME.NONE}>
        <AddPeople
          sharing={sharing}
          onAdd={writes.add}
          onAddEveryone={() => void writes.makePublic().then(onReread)}
        />
        <SettingsSection>
          {sharing.isPrivate ? null : (
            <EveryoneRow
              workspace={workspace}
              people={directory.members?.length}
              onRemove={() => void writes.makePrivate().then(onReread)}
            />
          )}
          {members.map((member) => (
            <PersonRow
              key={member.userId}
              sharing={sharing}
              member={member}
              ownsManager={ownsManager}
            />
          ))}
        </SettingsSection>
      </SettingsSection>
      <ManagerMachinesSection
        agentId={agent.id}
        workspaceId={agent.workspaceId}
        readerId={readerId}
      />
    </>
  );
}
