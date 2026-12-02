import { signedInAccountId } from "@repo/credentials/snapshot";
import { DEVICE_STANDING } from "@repo/features/agent-wire";
import { machineLetsAgents } from "@repo/features/machine-live";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  FOLLOWING_FACES,
  FOLLOWING_WORDS,
  followerMachinesSentence,
  followerRefusedNote,
  followerRoleWords,
  followersView,
} from "@repo/features/task-followers-model";
import type { TaskSummary } from "@repo/features/task-wire";
import { TASK_CALL_FAILURE, type TasksFollowersAnswer } from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import {
  ChipPopover,
  type FootRow,
  HoverCard,
  HoverCardList,
  HoverCardNote,
  HoverCardRow,
  MENU_ROW_WHY,
  type MenuRow,
  POPOVER_WIDTH,
  STATUS_TONE,
  TEXT_ELEMENT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  VisuallyHidden,
} from "@repo/ui";
import { type Actor, actorName, personActor } from "@repo/ui/actor-model";
import { GLYPH } from "@repo/ui/icons";
import { ReplayWords } from "@repo/ui/session-replay-marks";
import type { TaskFollowerWire } from "@repo/wire";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { askAct, type Unreached, unreachedAs } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { ACTOR_SIZE, ActorHead, ActorMark, ActorStack } from "../actor-ref.js";
import { machinesQuery } from "../live-reads.js";
import { useMemberDirectory } from "../member-directory.js";
import { memberRows } from "../member-rows.js";
import { QUERY_ROOT } from "../query-keys.js";
import { useToast } from "../toast.js";
import {
  appStateQuery,
  selectAccount,
  selectFixtureStaged,
  useAppStateSlice,
} from "../use-app-state.js";
import { DeviceStandingGlyph, STANDING_WORDS } from "./runs-on.js";

type FollowerAnswer = TasksFollowersAnswer | Unreached<typeof TASK_CALL_FAILURE.UNANSWERED>;

const followerUnreached = unreachedAs(TASK_CALL_FAILURE.UNANSWERED);

const MACHINES_ON_HEARD = "Agents here may use their machines";

const UNNAMED = "Someone";

export function useFollowerWrites(taskId: string) {
  const staged = useQuery({ ...appStateQuery, select: selectFixtureStaged }).data === true;
  const toast = useToast();
  const { mutateAsync: sendFollow } = useMutation(actMutation(ACT_KIND.TASKS_FOLLOW));
  const { mutateAsync: sendUnfollow } = useMutation(actMutation(ACT_KIND.TASKS_UNFOLLOW));

  const { mutateAsync: sendMachines } = useMutation(
    actMutation(ACT_KIND.TASKS_SET_FOLLOWER_MACHINES),
  );

  const { mutateAsync: sendAdd } = useMutation(actMutation(ACT_KIND.TASKS_ADD_FOLLOWER));
  const { mutateAsync: sendRemove } = useMutation(actMutation(ACT_KIND.TASKS_REMOVE_FOLLOWER));

  const asked = (sent: () => Promise<TasksFollowersAnswer>) => {
    if (staged) return;
    void sent()
      .catch(followerUnreached)
      .then((answer: FollowerAnswer) => {
        if (!("failure" in answer)) return;
        toast({
          replayUnmasked: true,
          words: followerRefusedNote(answer.failure),
          tone: STATUS_TONE.DANGER,
          failure: { surface: FAILURE_SURFACE.TASK_FOLLOW, cause: answer, about: { taskId } },
        });
      });
  };

  return {
    follow: () => asked(() => sendFollow({ taskId })),
    unfollow: () => asked(() => sendUnfollow({ taskId })),
    setMachines: (machines: boolean) => asked(() => sendMachines({ taskId, machines })),
    add: (userId: string) => asked(() => sendAdd({ taskId, userId })),
    remove: (userId: string) => asked(() => sendRemove({ taskId, userId })),
  };
}

function useFollowerActors(
  followers: readonly TaskFollowerWire[],
  assignee: TaskSummary["assignee"],
): readonly Actor[] {
  const { members, readerId, former } = useMemberDirectory();

  return followers.map((follower) => {
    const name =
      members?.find((member) => member.userId === follower.userId)?.name ??
      (assignee?.userId === follower.userId ? assignee.name : UNNAMED);

    return personActor({ userId: follower.userId, name }, members, readerId, former);
  });
}

const MACHINES_FRESH_MS = 15_000;

function useFollowerMachines(taskId: string) {
  const answer = useQuery({
    queryKey: [QUERY_ROOT.FOLLOWER_MACHINES, taskId],
    queryFn: () => askAct(ACT_KIND.TASKS_FOLLOWER_MACHINES, { taskId }),
    staleTime: MACHINES_FRESH_MS,
    retry: false,
  }).data;

  return answer === undefined || "failure" in answer ? undefined : answer.machines;
}

function FollowerCard({
  taskId,
  follower,
  actor,
  you,
}: {
  taskId: string;
  follower: TaskFollowerWire;
  actor: Actor;
  you: boolean;
}): React.JSX.Element {
  const machines = (useFollowerMachines(taskId) ?? []).filter(
    (machine) => machine.owner.userId === follower.userId,
  );

  const whose = you ? "your" : actorName(actor, { possessive: true });

  return (
    <HoverCard data-follower-card="">
      <ActorHead actor={actor} sub={followerRoleWords(follower)} />
      {machines.length === 0 ? null : (
        <HoverCardList label="Machines">
          {machines.map((machine) => {
            const standing = machine.online ? DEVICE_STANDING.ONLINE : DEVICE_STANDING.OFFLINE;

            return (
              <li key={machine.id}>
                <HoverCardRow
                  glyph={
                    <DeviceStandingGlyph device={undefined} standing={standing} hinted={false} />
                  }
                  label={<ReplayWords masked>{machine.name}</ReplayWords>}
                  end={STANDING_WORDS[standing]}
                />
              </li>
            );
          })}
        </HoverCardList>
      )}
      <HoverCardNote>{followerMachinesSentence(follower, whose)}</HoverCardNote>
    </HoverCard>
  );
}

function RowEnd({ follower }: { follower: TaskFollowerWire }): React.JSX.Element {
  return (
    <>
      {follower.assignee ? (
        <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          {FOLLOWING_WORDS.ASSIGNEE}
        </Text>
      ) : null}
      {follower.machines ? (
        <>
          <GLYPH.DESKTOP />
          <VisuallyHidden>{MACHINES_ON_HEARD}</VisuallyHidden>
        </>
      ) : null}
    </>
  );
}

function footRows(
  reader: TaskFollowerWire | undefined,
  writes: ReturnType<typeof useFollowerWrites>,
  noneSetUp: boolean,
): readonly FootRow[] {
  if (reader === undefined) {
    return [
      {
        id: "follow",
        label: FOLLOWING_WORDS.FOLLOW,
        icon: <GLYPH.SHOW aria-hidden="true" />,
        onPress: writes.follow,
      },
    ];
  }

  return [
    {
      id: "machines",
      label: FOLLOWING_WORDS.MACHINES,
      icon: <GLYPH.DESKTOP aria-hidden="true" />,
      ...(noneSetUp ? { detail: FOLLOWING_WORDS.NONE_SET_UP } : undefined),
      toggle: { on: reader.machines, onToggle: () => writes.setMachines(!reader.machines) },
    },
  ];
}

function listedIds(followers: readonly string[], visit: readonly string[] | undefined): string[] {
  if (visit === undefined) return [...followers];

  return [...visit, ...followers.filter((id) => !visit.includes(id))];
}

export function FollowingChip({
  task,
  editable,
}: {
  task: Pick<TaskSummary, "id" | "workspaceId" | "assignee" | "followers">;
  editable: boolean;
}): React.JSX.Element | null {
  if (task.followers === undefined) return null;

  return <FollowingShown task={task} followers={task.followers} editable={editable} />;
}

function FollowingShown({
  task,
  followers,
  editable,
}: {
  task: Pick<TaskSummary, "id" | "workspaceId" | "assignee">;
  followers: readonly TaskFollowerWire[];
  editable: boolean;
}): React.JSX.Element | null {
  const { members, readerId } = useMemberDirectory();
  const view = followersView(followers, readerId);
  const actors = useFollowerActors(view.followers, task.assignee);
  const accountId = signedInAccountId(useAppStateSlice(selectAccount));
  const machines = useQuery(machinesQuery(view.reader !== undefined ? accountId : undefined));
  const noneSetUp = machines.data !== undefined && !machines.data.some(machineLetsAgents);
  const writes = useFollowerWrites(task.id);
  const [visit, setVisit] = useState<readonly string[] | undefined>(undefined);

  const followerRows = new Map<string, MenuRow>(
    view.followers.map((follower, index) => {
      const actor = actors[index] ?? personActor(undefined, undefined, undefined);
      const you = follower === view.reader;

      return [
        follower.userId,
        {
          id: follower.userId,
          label: you ? FOLLOWING_WORDS.YOU : actorName(actor),
          icon: <ActorMark actor={actor} size={ACTOR_SIZE.INLINE} />,
          end: <RowEnd follower={follower} />,
          card: <FollowerCard taskId={task.id} follower={follower} actor={actor} you={you} />,
          ...(follower.assignee && editable
            ? { disabled: FOLLOWING_WORDS.ASSIGNEE_STAYS, why: MENU_ROW_WHY.MARK }
            : undefined),
          replayMasked: !you,
        },
      ];
    }),
  );

  const memberRowsById = new Map<string, MenuRow>(
    memberRows(members, readerId).map((row) => [
      row.member.userId,
      {
        id: row.member.userId,
        label: row.actor.you ? FOLLOWING_WORDS.YOU : row.label,
        icon: row.icon,
        terms: row.terms,
        card: row.card,
        replayMasked: !row.actor.you,
      },
    ]),
  );

  const listed = editable
    ? listedIds(
        view.followers.map((follower) => follower.userId),
        visit,
      )
    : view.followers.map((follower) => follower.userId);

  const rows: readonly MenuRow[] = [
    ...listed.flatMap((id) => {
      const row = followerRows.get(id) ?? memberRowsById.get(id);

      return row === undefined ? [] : [row];
    }),
    ...(editable
      ? [...memberRowsById.values()].flatMap((row) =>
          listed.includes(row.id) ? [] : [{ ...row, searchOnly: true }],
        )
      : []),
  ];

  const following = new Set(view.followers.map((follower) => follower.userId));

  const toggle = (userId: string) => {
    setVisit(listed.includes(userId) ? listed : [...listed, userId]);

    if (userId === readerId) return following.has(userId) ? writes.unfollow() : writes.follow();

    return following.has(userId) ? writes.remove(userId) : writes.add(userId);
  };

  const menu = editable
    ? {
        rows,
        checked: following,
        placeholder: FOLLOWING_WORDS.SEARCH,
        noMatch: FOLLOWING_WORDS.NO_MATCH,
        onPick: toggle,
        onClosed: () => setVisit(undefined),
        foot: footRows(view.reader, writes, noneSetUp),
        ...(noneSetUp ? { width: POPOVER_WIDTH.WIDE } : undefined),
      }
    : { rows, noMatch: FOLLOWING_WORDS.NO_FOLLOWERS };

  return (
    <ChipPopover
      label={FOLLOWING_WORDS.CHIP}
      glyph={
        actors.length === 0 ? (
          <GLYPH.SHOW aria-hidden="true" />
        ) : (
          <ActorStack
            actors={actors}
            drawn={FOLLOWING_FACES}
            faces={actors.map(() => ({}))}
            label={FOLLOWING_WORDS.CHIP}
          />
        )
      }
      words={view.chipWords}
      menu={menu}
    />
  );
}
