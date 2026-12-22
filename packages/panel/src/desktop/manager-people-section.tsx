import { signedInAccountId } from "@repo/credentials/snapshot";
import {
  AGENT_FOLLOWER_FAILURE,
  type AgentFollowersAnswerView,
  MANAGER_PEOPLE_WORDS,
  managerFollowerMachinesSentence,
  managerFollowerRefusedNote,
  managerFollowerRole,
} from "@repo/features/agent-followers-view";
import type { AgentFollowerWire } from "@repo/features/agent-followers-wire";
import { machineLetsAgents } from "@repo/features/machine-live";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { FOLLOWING_WORDS } from "@repo/features/task-followers-model";
import { ACT_KIND } from "@repo/host/acts";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import {
  type MenuRow as PickedRow,
  SETTINGS_SKELETON_CONTROL,
  type SettingsRowSkeletonLayout,
  SettingsRowsSkeleton,
  SettingsRowValue,
  SettingsSection,
  STATUS_TONE,
} from "@repo/ui";
import { actorName, personActor } from "@repo/ui/actor-model";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useRef } from "react";
import { type Unreached, unreachedAs } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { ACTOR_SIZE, ActorMark, actorMarkWidth, PersonName } from "../actor-ref.js";
import {
  agentFollowersQuery,
  agentFollowersRetryMutation,
  machinesQuery,
  useHeld,
} from "../live-reads.js";
import { useWorkspaceDirectory } from "../member-directory.js";
import { memberReadNote, memberRows } from "../member-rows.js";
import { AddMenuButton } from "../settings/add-menu-button.js";
import { ReadFailed } from "../settings/marks.js";
import { MenuRow } from "../settings/menu-row.js";
import { SwitchRow } from "../settings/switch-row.js";
import { useToast } from "../toast.js";
import { selectAccount, useAppStateSlice } from "../use-app-state.js";

function followerRowSkeleton(): SettingsRowSkeletonLayout {
  return {
    described: true,
    mark: actorMarkWidth(ACTOR_SIZE.CARD),
    controls: [SETTINGS_SKELETON_CONTROL.VALUE],
    end: [SETTINGS_SKELETON_CONTROL.MORE],
  };
}

const FOLLOWERS_SKELETON_ROWS = 2;

type FollowerAnswer =
  | AgentFollowersAnswerView
  | Unreached<typeof AGENT_FOLLOWER_FAILURE.UNANSWERED>;

const followerUnreached = unreachedAs(AGENT_FOLLOWER_FAILURE.UNANSWERED);

function useManagerFollowers(agentId: string, workspaceId: string | undefined) {
  const toast = useToast();
  const held = useHeld(agentFollowersQuery(workspaceId, agentId));
  const { mutate: retryHeld } = useMutation(agentFollowersRetryMutation());

  const chained = useRef<{ canceled: boolean } | undefined>(undefined);

  const { mutateAsync: sendFollow } = useMutation(actMutation(ACT_KIND.AGENTS_FOLLOW));
  const { mutateAsync: sendUnfollow } = useMutation(actMutation(ACT_KIND.AGENTS_UNFOLLOW));

  const { mutateAsync: sendMachines } = useMutation(
    actMutation(ACT_KIND.AGENTS_SET_FOLLOWER_MACHINES),
  );

  const { mutateAsync: sendAdd } = useMutation(actMutation(ACT_KIND.AGENTS_ADD_FOLLOWER));
  const { mutateAsync: sendRemove } = useMutation(actMutation(ACT_KIND.AGENTS_REMOVE_FOLLOWER));

  const asked = (sent: () => Promise<AgentFollowersAnswerView>): Promise<boolean> =>
    sent()
      .catch(followerUnreached)
      .then((answer: FollowerAnswer) => {
        if (!("failure" in answer)) return true;

        toast({
          replayUnmasked: true,
          words: managerFollowerRefusedNote(answer.failure),
          tone: STATUS_TONE.DANGER,
          failure: { surface: FAILURE_SURFACE.MANAGER_SETTINGS, cause: answer, about: { agentId } },
        });

        return false;
      });

  return {
    held,
    retryHeld: () => {
      if (workspaceId !== undefined) retryHeld({ workspaceId, agentId });
    },
    follow: () => asked(() => sendFollow({ agentId })),
    followWithMachines: () => {
      const request = { canceled: false };
      chained.current = request;

      return asked(() => sendFollow({ agentId })).then(
        (followed) =>
          followed && !request.canceled && asked(() => sendMachines({ agentId, machines: true })),
      );
    },
    unfollow: () => {
      if (chained.current !== undefined) chained.current.canceled = true;

      return asked(() => sendUnfollow({ agentId }));
    },
    setMachines: (machines: boolean) => asked(() => sendMachines({ agentId, machines })),
    add: (userId: string) => asked(() => sendAdd({ agentId, userId })),
    remove: (userId: string) => asked(() => sendRemove({ agentId, userId })),
  };
}

type FollowerWrites = ReturnType<typeof useManagerFollowers>;

function readerFirst(
  followers: readonly AgentFollowerWire[],
  readerId: string | undefined,
): readonly AgentFollowerWire[] {
  const reader = followers.filter((each) => each.userId === readerId);

  return [...reader, ...followers.filter((each) => each.userId !== readerId)];
}

export function useWorkspacePerson(
  userId: string,
  workspaceId: string | undefined,
  readerId: string | undefined,
) {
  const { members, former } = useWorkspaceDirectory(
    workspaceId === undefined ? undefined : { id: workspaceId },
  );

  const name = members?.find((member) => member.userId === userId)?.name;

  const actor = personActor(
    name === undefined ? undefined : { userId, name },
    members,
    readerId,
    former,
  );

  return { actor, name: name ?? actorName(actor), you: userId === readerId };
}

function FollowerRow({
  follower,
  workspaceId,
  readerId,
  writes,
}: {
  follower: AgentFollowerWire;
  workspaceId: string | undefined;
  readerId: string | undefined;
  writes: FollowerWrites;
}): React.JSX.Element {
  const { actor, name, you } = useWorkspacePerson(follower.userId, workspaceId, readerId);
  const shown = you ? FOLLOWING_WORDS.YOU : actorName(actor);
  const whose = you ? "your" : actorName(actor, { possessive: true });

  const acts = follower.owner
    ? []
    : [
        you
          ? { label: FOLLOWING_WORDS.UNFOLLOW, onSelect: () => void writes.unfollow() }
          : {
              label: MANAGER_PEOPLE_WORDS.REMOVE,
              danger: true,
              onSelect: () => void writes.remove(follower.userId),
            },
      ];

  return (
    <MenuRow
      thing={shown}
      actions={acts}
      row={{
        leading: (
          <ReplayMask>
            <ActorMark actor={actor} size={ACTOR_SIZE.CARD} />
          </ReplayMask>
        ),
        label: <PersonName name={name} you={you} />,
        description: <ReplayMask>{managerFollowerMachinesSentence(follower, whose)}</ReplayMask>,
        control: follower.owner ? (
          <SettingsRowValue>{managerFollowerRole(follower)}</SettingsRowValue>
        ) : null,
      }}
    />
  );
}

export function AddPerson({
  taken,
  workspaceId,
  onPick,
}: {
  taken: readonly { readonly userId: string }[];
  workspaceId: string | undefined;
  onPick: (userId: string) => void;
}): React.JSX.Element {
  const directory = useWorkspaceDirectory(
    workspaceId === undefined ? undefined : { id: workspaceId },
  );

  const present = new Set(taken.map((each) => each.userId));

  const rows: readonly PickedRow[] = memberRows(directory.members, directory.readerId).flatMap(
    (row) =>
      present.has(row.member.userId)
        ? []
        : [
            {
              id: row.member.userId,
              label: row.actor.you ? FOLLOWING_WORDS.YOU : row.label,
              icon: row.icon,
              terms: row.terms,
              card: row.card,
              replayMasked: !row.actor.you,
            },
          ],
  );

  return (
    <AddMenuButton
      label={MANAGER_PEOPLE_WORDS.ADD}
      placeholder={MANAGER_PEOPLE_WORDS.SEARCH}
      noMatch={FOLLOWING_WORDS.NO_MATCH}
      rows={rows}
      note={memberReadNote(directory)}
      onOpen={directory.refused ? directory.retry : undefined}
      onPick={onPick}
      replayUnmasked
    />
  );
}

function OwnMachines({
  reader,
  writes,
}: {
  reader: AgentFollowerWire | undefined;
  writes: FollowerWrites;
}): React.JSX.Element {
  const accountId = signedInAccountId(useAppStateSlice(selectAccount));
  const machines = useQuery(machinesQuery(accountId));
  const noneSetUp = machines.data !== undefined && !machines.data.some(machineLetsAgents);

  const turn = (on: boolean) => {
    if (reader === undefined) {
      if (on) void writes.followWithMachines();

      return;
    }

    void writes.setMachines(on);
  };

  return (
    <SwitchRow
      label={FOLLOWING_WORDS.MACHINES}
      labelReplayUnmasked
      detail={noneSetUp ? FOLLOWING_WORDS.NONE_SET_UP : undefined}
      checked={reader?.machines ?? false}
      locked={reader?.owner === true ? MANAGER_PEOPLE_WORDS.OWNER_MACHINES : undefined}
      onChange={turn}
    />
  );
}

function FollowersUnread({
  line,
  agentId,
  writes,
}: {
  line: string;
  agentId: string;
  writes: FollowerWrites;
}): React.JSX.Element {
  return (
    <ReadFailed
      line={line}
      surface={FAILURE_SURFACE.MANAGER_SETTINGS}
      about={{ agentId }}
      error={writes.held}
      onRetry={writes.retryHeld}
    />
  );
}

export function ManagerMachinesSection({
  agentId,
  workspaceId,
  readerId,
}: {
  agentId: string;
  workspaceId: string | undefined;
  readerId: string | undefined;
}): React.JSX.Element | null {
  const writes = useManagerFollowers(agentId, workspaceId);
  const followers = heldValue(writes.held);

  if (followers === undefined && writes.held.standing !== HELD_STANDING.NEVER_FAILED) return null;

  return (
    <SettingsSection>
      {followers === undefined ? (
        <FollowersUnread
          line={MANAGER_PEOPLE_WORDS.MACHINES_UNREAD}
          agentId={agentId}
          writes={writes}
        />
      ) : (
        <OwnMachines reader={followers.find((each) => each.userId === readerId)} writes={writes} />
      )}
    </SettingsSection>
  );
}

export function ManagerPeopleSection({
  agentId,
  workspaceId,
}: {
  agentId: string;
  workspaceId: string | undefined;
}): React.JSX.Element {
  const writes = useManagerFollowers(agentId, workspaceId);

  const { readerId } = useWorkspaceDirectory(
    workspaceId === undefined ? undefined : { id: workspaceId },
  );

  const followers = heldValue(writes.held);

  const list =
    followers !== undefined ? (
      readerFirst(followers, readerId).map((follower) => (
        <FollowerRow
          key={follower.userId}
          follower={follower}
          workspaceId={workspaceId}
          readerId={readerId}
          writes={writes}
        />
      ))
    ) : writes.held.standing === HELD_STANDING.NEVER_FAILED ? (
      <FollowersUnread line={MANAGER_PEOPLE_WORDS.UNREAD} agentId={agentId} writes={writes} />
    ) : (
      <SettingsRowsSkeleton
        label={MANAGER_PEOPLE_WORDS.READING}
        rows={Array.from({ length: FOLLOWERS_SKELETON_ROWS }, followerRowSkeleton)}
      />
    );

  return (
    <>
      <SettingsSection
        title={MANAGER_PEOPLE_WORDS.HEAD}
        caption={MANAGER_PEOPLE_WORDS.CAPTION}
        action={
          followers === undefined ? undefined : (
            <AddPerson
              taken={followers}
              workspaceId={workspaceId}
              onPick={(userId) => void (userId === readerId ? writes.follow() : writes.add(userId))}
            />
          )
        }
      >
        {list}
      </SettingsSection>
      {followers === undefined ? null : (
        <SettingsSection>
          <OwnMachines
            reader={followers.find((each) => each.userId === readerId)}
            writes={writes}
          />
        </SettingsSection>
      )}
    </>
  );
}
