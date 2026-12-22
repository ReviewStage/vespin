import {
  MANAGER_MEMBER_FAILURE,
  MANAGER_MEMBERS_WORDS,
  type ManagerMembersAnswerView,
  type ManagerMemberWire,
  managerHeir,
  managerMemberRefusedNote,
} from "@repo/features/manager-members-view";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import {
  CONFIRM_LOSS,
  ConfirmDialog,
  SETTINGS_SKELETON_CONTROL,
  SettingsRow,
  SettingsRowsSkeleton,
  SettingsRowValue,
  SettingsSection,
  STATUS_TONE,
  useConfirmDialog,
} from "@repo/ui";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { askAct, unreachedAs } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { ACTOR_SIZE, ActorMark, actorMarkWidth, PersonName } from "../actor-ref.js";
import { ANSWER_ACCEPTED, refusedWith, sameAnswer, useConfirmAct } from "../confirm-act.js";
import { confirmFailure } from "../failure-report.js";
import { useWorkspaceDirectory } from "../member-directory.js";
import { QUERY_ROOT } from "../query-keys.js";
import { ReadFailed } from "../settings/marks.js";
import { MenuRow } from "../settings/menu-row.js";
import { useToast } from "../toast.js";
import { AddPerson, ManagerMachinesSection, useWorkspacePerson } from "./manager-people-section.js";

const WORDS = MANAGER_MEMBERS_WORDS;

const memberUnreached = unreachedAs(MANAGER_MEMBER_FAILURE.UNANSWERED);

function managerMembersQuery(agentId: string) {
  return queryOptions({
    queryKey: [QUERY_ROOT.AGENT_MEMBERS, agentId],
    queryFn: () => askAct(ACT_KIND.AGENTS_MEMBERS, { agentId }),
    refetchOnWindowFocus: true,
  });
}

function membersOf(
  answer: ManagerMembersAnswerView | undefined,
): readonly ManagerMemberWire[] | undefined {
  return answer === undefined || "failure" in answer ? undefined : answer.members;
}

function useMemberWrites(agentId: string) {
  const client = useQueryClient();
  const toast = useToast();
  const { mutateAsync: sendAdd } = useMutation(actMutation(ACT_KIND.AGENTS_ADD_MEMBER));
  const { mutateAsync: sendRemove } = useMutation(actMutation(ACT_KIND.AGENTS_REMOVE_MEMBER));

  const reread = () => client.invalidateQueries({ queryKey: [QUERY_ROOT.AGENT_MEMBERS, agentId] });

  const changed = async (sent: Promise<ManagerMembersAnswerView>): Promise<void> => {
    const answer = await sent.catch(memberUnreached);

    if ("failure" in answer) {
      toast({
        replayUnmasked: true,
        words: managerMemberRefusedNote(answer.failure),
        tone: STATUS_TONE.DANGER,
        failure: { surface: FAILURE_SURFACE.MANAGER_SETTINGS, cause: answer, about: { agentId } },
      });
    }

    await reread();
  };

  return {
    add: (userId: string) => void changed(sendAdd({ agentId, userId })),
    remove: (userId: string) => void changed(sendRemove({ agentId, userId })),
    leave: async (userId: string): Promise<ActionResult> => {
      const answer = await sendRemove({ agentId, userId }).catch(memberUnreached);

      return "failure" in answer
        ? {
            status: ACTION_RESULT_STATUS.REJECTED,
            reason: managerMemberRefusedNote(answer.failure),
          }
        : ANSWER_ACCEPTED;
    },
  };
}

type MemberWrites = ReturnType<typeof useMemberWrites>;

function useLeave({
  members,
  readerId,
  workspaceId,
  title,
  writes,
  onLeft,
}: {
  members: readonly ManagerMemberWire[];
  readerId: string;
  workspaceId: string | undefined;
  title: string;
  writes: MemberWrites;
  onLeft: () => void;
}) {
  const heir = managerHeir(members, readerId);
  const heirPerson = useWorkspacePerson(heir?.userId ?? readerId, workspaceId, readerId);

  const leaving = useMutation({
    mutationFn: () => writes.leave(readerId),
    onSuccess: (answer) => {
      if (answer.status === ACTION_RESULT_STATUS.ACCEPTED) onLeft();
    },
  });

  const act = useConfirmAct(leaving, {
    send: () => leaving.mutateAsync(),
    answered: sameAnswer,
    failed: refusedWith,
  });

  const confirm = useConfirmDialog(
    { subject: true, surfaceOpen: true },
    act,
    confirmFailure(FAILURE_SURFACE.MANAGER_SETTINGS),
  );

  const body =
    members.length === 1
      ? WORDS.LAST_MEMBER
      : heir === undefined
        ? undefined
        : `${heirPerson.name} becomes the owner and pays for it.`;

  const dialog = (
    <ConfirmDialog
      open
      confirm={confirm}
      question={{
        title: `Leave ${title}?`,
        ...(body === undefined ? undefined : { body }),
        verb: WORDS.LEAVE,
        running: WORDS.LEAVING,
        loss: CONFIRM_LOSS.IRREVERSIBLE,
        titleReplayMasked: true,
        bodyReplayMasked: true,
      }}
    />
  );

  return { ask: confirm.ask, dialog };
}

function LeaveRow(props: {
  members: readonly ManagerMemberWire[];
  member: ManagerMemberWire;
  workspaceId: string | undefined;
  title: string;
  writes: MemberWrites;
  onLeft: () => void;
}): React.JSX.Element {
  const { member, workspaceId } = props;
  const leave = useLeave({ ...props, readerId: member.userId });

  return (
    <>
      <MemberRow
        member={member}
        workspaceId={workspaceId}
        readerId={member.userId}
        act={{ label: WORDS.LEAVE, onSelect: leave.ask }}
      />
      {leave.dialog}
    </>
  );
}

function MemberRow({
  member,
  workspaceId,
  readerId,
  act,
}: {
  member: ManagerMemberWire;
  workspaceId: string | undefined;
  readerId: string | undefined;
  act: { readonly label: string; readonly onSelect: () => void } | undefined;
}): React.JSX.Element {
  const { actor, name, you } = useWorkspacePerson(member.userId, workspaceId, readerId);

  return (
    <MenuRow
      thing={name}
      actions={act === undefined ? [] : [{ ...act, danger: true }]}
      row={{
        leading: (
          <ReplayMask>
            <ActorMark actor={actor} size={ACTOR_SIZE.CARD} />
          </ReplayMask>
        ),
        label: <PersonName name={name} you={you} />,
        control: <SettingsRowValue>{member.owner ? WORDS.OWNER : WORDS.MEMBER}</SettingsRowValue>,
      }}
    />
  );
}

function PaidBy({
  owner,
  workspaceId,
  readerId,
}: {
  owner: ManagerMemberWire;
  workspaceId: string | undefined;
  readerId: string | undefined;
}): React.JSX.Element {
  const { name } = useWorkspacePerson(owner.userId, workspaceId, readerId);

  return (
    <SettingsSection>
      <SettingsRow label={WORDS.PAID_BY}>
        {() => (
          <SettingsRowValue>
            <ReplayMask>{name}</ReplayMask>
          </SettingsRowValue>
        )}
      </SettingsRow>
    </SettingsSection>
  );
}

export function ManagerMembersSection({
  agentId,
  title,
  workspaceId,
  onLeft,
}: {
  agentId: string;
  title: string;
  workspaceId: string | undefined;
  onLeft: () => void;
}): React.JSX.Element {
  const { data, error, refetch } = useQuery(managerMembersQuery(agentId));
  const writes = useMemberWrites(agentId);

  const { readerId } = useWorkspaceDirectory(
    workspaceId === undefined ? undefined : { id: workspaceId },
  );

  const members = membersOf(data);
  const owner = members?.find((member) => member.owner);

  const list =
    members !== undefined ? (
      members.map((member) =>
        member.userId === readerId ? (
          <LeaveRow
            key={member.userId}
            members={members}
            member={member}
            workspaceId={workspaceId}
            title={title}
            writes={writes}
            onLeft={onLeft}
          />
        ) : (
          <MemberRow
            key={member.userId}
            member={member}
            workspaceId={workspaceId}
            readerId={readerId}
            act={
              member.owner
                ? undefined
                : { label: WORDS.REMOVE, onSelect: () => writes.remove(member.userId) }
            }
          />
        ),
      )
    ) : data !== undefined || error !== null ? (
      <ReadFailed
        line={WORDS.UNREAD}
        surface={FAILURE_SURFACE.MANAGER_SETTINGS}
        about={{ agentId }}
        error={data ?? error}
        onRetry={() => void refetch()}
      />
    ) : (
      <SettingsRowsSkeleton
        label={WORDS.READING}
        rows={[
          {
            described: false,
            mark: actorMarkWidth(ACTOR_SIZE.CARD),
            controls: [SETTINGS_SKELETON_CONTROL.VALUE],
            end: [SETTINGS_SKELETON_CONTROL.MORE],
          },
        ]}
      />
    );

  return (
    <>
      <SettingsSection
        title={WORDS.HEAD}
        action={
          members === undefined ? undefined : (
            <AddPerson taken={members} workspaceId={workspaceId} onPick={writes.add} />
          )
        }
      >
        {list}
      </SettingsSection>
      {owner === undefined ? null : (
        <PaidBy owner={owner} workspaceId={workspaceId} readerId={readerId} />
      )}
      <ManagerMachinesSection agentId={agentId} workspaceId={workspaceId} readerId={readerId} />
    </>
  );
}
