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
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { askAct, type Unreached, unreachedAs } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { ACTOR_SIZE, ActorMark, actorMarkWidth, PersonName } from "../actor-ref.js";
import { machinesQuery } from "../live-reads.js";
import { useWorkspaceDirectory } from "../member-directory.js";
import { memberReadNote, memberRows } from "../member-rows.js";
import { QUERY_ROOT } from "../query-keys.js";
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

class FollowersUnread extends Error {
  constructor(answer: Extract<AgentFollowersAnswerView, { readonly failure: unknown }>) {
    super("The Manager's followers could not be read.", { cause: answer.cause });
  }
}

function readFollowers(agentId: string): Promise<AgentFollowersAnswerView> {
  return askAct(ACT_KIND.AGENTS_FOLLOWERS, { agentId }).then((answer) => {
    if ("failure" in answer && answer.failure !== AGENT_FOLLOWER_FAILURE.NOT_FOUND) {
      throw new FollowersUnread(answer);
    }

    return answer;
  });
}

function useManagerFollowers(agentId: string) {
  const queries = useQueryClient();
  const toast = useToast();
  const key = [QUERY_ROOT.MANAGER_FOLLOWERS, agentId];

  const read = useQuery({
    queryKey: key,
    queryFn: () => readFollowers(agentId),
    retry: false,
  });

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
      .then(async (answer: FollowerAnswer) => {
        if (!("failure" in answer)) {
          await queries.cancelQueries({ queryKey: key, exact: true });
          queries.setQueryData(key, answer);

          return true;
        }

        toast({
          replayUnmasked: true,
          words: managerFollowerRefusedNote(answer.failure),
          tone: STATUS_TONE.DANGER,
          failure: { surface: FAILURE_SURFACE.MANAGER_SETTINGS, cause: answer, about: { agentId } },
        });

        return false;
      });

  return {
    read,
    follow: () => asked(() => sendFollow({ agentId })),
    unfollow: () => asked(() => sendUnfollow({ agentId })),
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
  const { members, former } = useWorkspaceDirectory(
    workspaceId === undefined ? undefined : { id: workspaceId },
  );

  const name = members?.find((member) => member.userId === follower.userId)?.name;

  const actor = personActor(
    name === undefined ? undefined : { userId: follower.userId, name },
    members,
    readerId,
    former,
  );

  const you = follower.userId === readerId;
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
        label: <PersonName name={name ?? actorName(actor)} you={you} />,
        description: <ReplayMask>{managerFollowerMachinesSentence(follower, whose)}</ReplayMask>,
        control: follower.owner ? (
          <SettingsRowValue>{managerFollowerRole(follower)}</SettingsRowValue>
        ) : null,
      }}
    />
  );
}

function AddPerson({
  followers,
  workspaceId,
  writes,
}: {
  followers: readonly AgentFollowerWire[];
  workspaceId: string | undefined;
  writes: FollowerWrites;
}): React.JSX.Element {
  const directory = useWorkspaceDirectory(
    workspaceId === undefined ? undefined : { id: workspaceId },
  );

  const following = new Set(followers.map((each) => each.userId));

  const rows: readonly PickedRow[] = memberRows(directory.members, directory.readerId).flatMap(
    (row) =>
      following.has(row.member.userId)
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

  const pick = (userId: string) =>
    void (userId === directory.readerId ? writes.follow() : writes.add(userId));

  return (
    <AddMenuButton
      label={MANAGER_PEOPLE_WORDS.ADD}
      placeholder={MANAGER_PEOPLE_WORDS.SEARCH}
      noMatch={FOLLOWING_WORDS.NO_MATCH}
      rows={rows}
      note={memberReadNote(directory)}
      onOpen={directory.refused ? directory.retry : undefined}
      onPick={pick}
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
      if (on) void writes.follow().then((followed) => followed && writes.setMachines(true));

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

export function ManagerPeopleSection({
  agentId,
  workspaceId,
}: {
  agentId: string;
  workspaceId: string | undefined;
}): React.JSX.Element {
  const writes = useManagerFollowers(agentId);

  const { readerId } = useWorkspaceDirectory(
    workspaceId === undefined ? undefined : { id: workspaceId },
  );

  const answer = writes.read.data;
  const followers = answer === undefined || "failure" in answer ? undefined : answer.followers;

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
    ) : answer === undefined && !writes.read.isError ? (
      <SettingsRowsSkeleton
        label={MANAGER_PEOPLE_WORDS.READING}
        rows={Array.from({ length: FOLLOWERS_SKELETON_ROWS }, followerRowSkeleton)}
      />
    ) : (
      <ReadFailed
        line={MANAGER_PEOPLE_WORDS.UNREAD}
        surface={FAILURE_SURFACE.MANAGER_SETTINGS}
        about={{ agentId }}
        error={writes.read.error ?? answer}
        onRetry={() => void writes.read.refetch()}
      />
    );

  return (
    <>
      <SettingsSection
        title={MANAGER_PEOPLE_WORDS.HEAD}
        caption={MANAGER_PEOPLE_WORDS.CAPTION}
        action={
          followers === undefined ? undefined : (
            <AddPerson followers={followers} workspaceId={workspaceId} writes={writes} />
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
