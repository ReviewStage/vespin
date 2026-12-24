import { signedInAccountId } from "@repo/credentials/snapshot";
import {
  type AgentFollowerFailure,
  MANAGER_PEOPLE_WORDS,
  managerFollowerRefusedNote,
} from "@repo/features/agent-followers-view";
import type { AgentFollowerWire } from "@repo/features/agent-followers-wire";
import { machineLetsAgents } from "@repo/features/machine-live";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { FOLLOWING_WORDS } from "@repo/features/task-followers-model";
import { ACT_KIND } from "@repo/host/acts";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { type MenuRow as PickedRow, SettingsSection } from "@repo/ui";
import { actorName, personActor } from "@repo/ui/actor-model";
import { useMutation, useQuery } from "@tanstack/react-query";
import { pressMutation } from "../act-mutations.js";
import { agentFollowersQuery, machinesQuery, useLiveRead } from "../live-reads.js";
import { useWorkspaceDirectory } from "../member-directory.js";
import { memberReadNote, memberRows } from "../member-rows.js";
import { AddMenuButton } from "../settings/add-menu-button.js";
import { ReadFailed } from "../settings/marks.js";
import { SwitchRow } from "../settings/switch-row.js";
import { selectAccount, useAppStateSlice } from "../use-app-state.js";

const FOLLOWERS_REFUSED = {
  words: ({ failure }: { readonly failure: AgentFollowerFailure }) =>
    managerFollowerRefusedNote(failure),
  surface: FAILURE_SURFACE.MANAGER_SETTINGS,
};

function useManagerFollowers(agentId: string, workspaceId: string | undefined) {
  const { held, retry: retryHeld } = useLiveRead(agentFollowersQuery(workspaceId, agentId));

  const { mutateAsync: sendFollow } = useMutation(
    pressMutation(ACT_KIND.AGENTS_FOLLOW, FOLLOWERS_REFUSED),
  );

  const { mutate: sendMachines } = useMutation(
    pressMutation(ACT_KIND.AGENTS_SET_FOLLOWER_MACHINES, FOLLOWERS_REFUSED),
  );

  const follow = (): Promise<boolean> =>
    sendFollow({ agentId }).then(
      (answer) => !("failure" in answer),
      () => false,
    );

  return {
    held,
    retryHeld,
    followWithMachines: () =>
      void follow().then((followed) => {
        if (followed) sendMachines({ agentId, machines: true });
      }),
    setMachines: (machines: boolean) => sendMachines({ agentId, machines }),
  };
}

type FollowerWrites = ReturnType<typeof useManagerFollowers>;

export function useWorkspacePerson(
  userId: string,
  workspaceId: string | undefined,
  readerId: string | undefined,
) {
  const { members, former } = useWorkspaceDirectory(
    workspaceId === undefined ? undefined : { id: workspaceId },
  );

  const found = members?.find((member) => member.userId === userId);
  const name = found?.name;

  const actor = personActor(
    name === undefined ? undefined : { userId, name },
    members,
    readerId,
    former,
  );

  return {
    actor,
    name: name ?? actorName(actor),
    email: found?.email,
    you: userId === readerId,
  };
}

export function useAddablePeople(
  taken: readonly { readonly userId: string }[],
  workspaceId: string | undefined,
) {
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
              detail: row.member.email,
              card: row.card,
              replayMasked: !row.actor.you,
            },
          ],
  );

  return { directory, rows };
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
  const { directory, rows } = useAddablePeople(taken, workspaceId);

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
      if (on) writes.followWithMachines();

      return;
    }

    writes.setMachines(on);
  };

  return (
    <SwitchRow
      label={FOLLOWING_WORDS.MACHINES}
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
