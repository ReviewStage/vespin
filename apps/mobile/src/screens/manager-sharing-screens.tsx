import { MANAGER_PEOPLE_WORDS } from "@repo/features/agent-followers-view";
import { AGENT_MACHINE, type ListedAgent } from "@repo/features/agent-wire";
import { IOS_AGENTS_ROUTE } from "@repo/features/ios-app-links";
import {
  MANAGER_MEMBERS_WORDS,
  MANAGER_SHARING_WORDS,
  type ManagerMemberWire,
  managerEveryoneCount,
  managerEveryoneWords,
  managerHandedOverLines,
  managerHeir,
  managerLeaveLine,
  managerMemberRemovable,
} from "@repo/features/manager-members-view";
import { readerFirst } from "@repo/features/member-order";
import { agentName } from "@repo/features/model-label";
import { matchesTokens, searchTokens } from "@repo/features/search-tokens";
import { FOLLOWING_WORDS } from "@repo/features/task-followers-model";
import type { Workspace, WorkspaceMember } from "@repo/features/workspace-wire";
import { selectWorkspaces } from "@repo/host/app-state-reads";
import {
  ActionRow,
  ConfirmAsk,
  EmptyState,
  FailedReadRow,
  FOOTER_TONE,
  GLYPH,
  ListSection,
  LoadingRow,
  MenuRow,
  PersonPickRows,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
  ToggleRow,
  TRY_AGAIN_WORDS,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { Stack, useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { useState } from "react";
import { useManagerMachines } from "../agents/use-manager-machines.js";
import { type ManagerMembers, useManagerMembers } from "../agents/use-manager-members.js";
import { appStateQuery } from "../host/app-state-query.js";
import { useMemberPictures } from "../member-pictures.js";
import { useWorkspaceMark } from "../workspace-switcher.js";
import { PushedBar } from "./manager-sheets.js";

const WORDS = MANAGER_SHARING_WORDS;

const ADD_PEOPLE_ROUTE = "/manager-settings/add-people";

const EVERYONE = "everyone";

const MACHINES_TOGGLE_ID = "manager-machines";

interface Sharing {
  readonly agent: ListedAgent;
  readonly isPrivate: boolean;
  readonly members: readonly ManagerMemberWire[];
  readonly people: readonly WorkspaceMember[];
  readonly addable: readonly WorkspaceMember[];
  readonly workspace: Workspace;
}

function sharingOf(
  read: ManagerMembers,
  workspaces: readonly Workspace[] | undefined,
): Sharing | undefined {
  const { agent, members, people, readerId } = read;
  const workspace = workspaces?.find((each) => each.id === agent?.workspaceId);

  if (
    read.failed ||
    agent === undefined ||
    members === undefined ||
    people === undefined ||
    workspace === undefined
  )
    return undefined;

  const taken = new Set(members.map(({ userId }) => userId));

  return {
    agent,
    isPrivate: agent.isPrivate === true,
    members,
    people,
    addable: readerFirst(people, readerId).filter(({ userId }) => !taken.has(userId)),
    workspace,
  };
}

function useSharing(agentId: string) {
  const read = useManagerMembers(agentId);
  const { data: workspaces } = useQuery({ ...appStateQuery, select: selectWorkspaces });

  return { read, sharing: sharingOf(read, workspaces) };
}

function SharingUnread({ read }: { readonly read: ManagerMembers }) {
  return (
    <ListSection>
      {read.failed ? (
        <FailedReadRow label={WORDS.UNREAD} act={TRY_AGAIN_WORDS} onPress={read.retry} />
      ) : (
        <LoadingRow words={WORDS.READING} />
      )}
    </ListSection>
  );
}

function MachinesSection({ agent }: { readonly agent: ListedAgent }) {
  const machines = useManagerMachines(agent.id, agent.workspaceId);

  if (machines.failed) {
    return (
      <ListSection
        footer={MANAGER_PEOPLE_WORDS.MACHINES_UNREAD}
        footerTone={FOOTER_TONE.READ_FAILED}
      >
        <ActionRow label={TRY_AGAIN_WORDS} onPress={machines.retry} />
      </ListSection>
    );
  }

  if (machines.shared === undefined) return null;

  return (
    <ListSection footer={machines.owner ? MANAGER_PEOPLE_WORDS.OWNER_MACHINES : undefined}>
      <ToggleRow
        label={FOLLOWING_WORDS.MACHINES}
        detail={machines.noneSetUp ? FOLLOWING_WORDS.NONE_SET_UP : undefined}
        on={machines.shared}
        disabled={machines.owner}
        onChange={machines.share}
        testId={MACHINES_TOGGLE_ID}
      />
    </ListSection>
  );
}

function SharedWith({
  read,
  sharing,
}: {
  readonly read: ManagerMembers;
  readonly sharing: Sharing;
}) {
  const router = useRouter();
  const navigation = useNavigation();
  const [leaving, setLeaving] = useState(false);
  const [handing, setHanding] = useState(false);
  const [heirId, setHeirId] = useState<string | undefined>(undefined);
  const { agent, isPrivate, members, people, addable, workspace } = sharing;
  const { readerId } = read;
  const pictureOf = useMemberPictures(workspace.id);
  const markOf = useWorkspaceMark();
  const title = agentName(agent);
  const ownsManager = members.some(({ owner, userId }) => owner && userId === readerId);
  const nextOwner = readerId === undefined ? undefined : managerHeir(members, readerId);

  const nameOf = (userId: string) =>
    [...people, ...(read.former ?? [])].find((person) => person.userId === userId)?.name ??
    MANAGER_MEMBERS_WORDS.MEMBER;

  const actsOn = (member: ManagerMemberWire) => {
    const { userId, owner } = member;
    const leaves = isPrivate && userId === readerId;

    return [
      ...(ownsManager && !owner
        ? [
            {
              label: WORDS.HAND_OVER,
              onPress: () => {
                setHeirId(userId);
                setHanding(true);
              },
            },
          ]
        : []),
      ...(managerMemberRemovable(sharing, member, readerId)
        ? [
            {
              label: WORDS.REMOVE,
              destructive: true,
              onPress: () => (leaves ? setLeaving(true) : read.remove(userId)),
            },
          ]
        : []),
    ];
  };

  const heir = heirId === undefined ? "" : nameOf(heirId);

  return (
    <>
      <SettingsForm privateContent>
        <ListSection>
          {isPrivate ? null : (
            <MenuRow
              label={managerEveryoneWords(workspace.name)}
              symbol={GLYPH.PEOPLE}
              workspace={markOf(workspace)}
              detail={managerEveryoneCount(people.length)}
              acts={[{ label: WORDS.REMOVE, destructive: true, onPress: read.makePrivate }]}
            />
          )}
          {members.map((member) => {
            const person = people.find(({ userId }) => userId === member.userId);

            return (
              <MenuRow
                key={member.userId}
                label={nameOf(member.userId)}
                symbol={GLYPH.PERSON}
                person={{ id: member.userId, picture: pictureOf(member.userId) }}
                detail={member.userId === readerId ? FOLLOWING_WORDS.YOU : person?.email}
                value={member.owner ? MANAGER_MEMBERS_WORDS.OWNER : undefined}
                acts={actsOn(member)}
              />
            );
          })}
          {!isPrivate && addable.length === 0 ? null : (
            <ActionRow
              label={WORDS.ADD}
              symbol={GLYPH.ADD}
              onPress={() =>
                router.push({ pathname: ADD_PEOPLE_ROUTE, params: { agent: agent.id } })
              }
            />
          )}
        </ListSection>
        <MachinesSection agent={agent} />
      </SettingsForm>
      <ConfirmAsk
        title={`Leave ${title}?`}
        message={managerLeaveLine(nextOwner === undefined ? undefined : nameOf(nextOwner.userId))}
        act={MANAGER_MEMBERS_WORDS.LEAVE}
        destructive
        presented={leaving}
        onDismiss={() => setLeaving(false)}
        onAct={() =>
          read.leave(() => {
            if (navigation.isFocused()) router.dismissTo(IOS_AGENTS_ROUTE);
          })
        }
      />
      <ConfirmAsk
        title={`Hand over ${title} to ${heir}?`}
        message={managerHandedOverLines(heir, agent.machine === AGENT_MACHINE.DEVICE).join("\n")}
        act={WORDS.HAND_OVER}
        presented={handing}
        onDismiss={() => setHanding(false)}
        onAct={() => {
          if (heirId !== undefined) read.handOver(heirId);
        }}
      />
    </>
  );
}

export function ManagerSharingScreen() {
  const { agent: agentId = "" } = useLocalSearchParams<{ agent: string }>();
  const { read, sharing } = useSharing(agentId);

  return (
    <>
      <PushedBar title={WORDS.HEAD} />
      <Screen ground={SCREEN_GROUND.GROUPED}>
        {sharing === undefined ? (
          <SettingsForm privateContent>
            <SharingUnread read={read} />
          </SettingsForm>
        ) : (
          <SharedWith read={read} sharing={sharing} />
        )}
      </Screen>
    </>
  );
}

function AddablePeople({
  read,
  sharing,
  query,
}: {
  readonly read: ManagerMembers;
  readonly sharing: Sharing;
  readonly query: string;
}) {
  const router = useRouter();
  const { isPrivate, people, addable, workspace } = sharing;
  const pictureOf = useMemberPictures(workspace.id);
  const markOf = useWorkspaceMark();

  const everyone = {
    id: EVERYONE,
    name: managerEveryoneWords(workspace.name),
    workspace: markOf(workspace),
    line: managerEveryoneCount(people.length),
    disabled: false,
  };

  const tokens = searchTokens(query);

  const found = [
    ...(isPrivate && matchesTokens([everyone.name], tokens) ? [everyone] : []),
    ...addable
      .filter(({ name, email }) => matchesTokens([name, email], tokens))
      .map(({ userId, name, email }) => ({
        id: userId,
        name,
        picture: pictureOf(userId),
        line: userId === read.readerId ? FOLLOWING_WORDS.YOU : email,
        disabled: false,
      })),
  ];

  if (found.length === 0) {
    return <EmptyState title={FOLLOWING_WORDS.NO_MATCH} symbol={GLYPH.SEARCH} />;
  }

  return (
    <SettingsForm privateContent>
      <ListSection>
        <PersonPickRows
          options={found}
          onPick={(id) => {
            if (id === EVERYONE) read.makePublic();
            else read.add(id);
            router.back();
          }}
        />
      </ListSection>
    </SettingsForm>
  );
}

export function AddManagerPeopleScreen() {
  const { agent: agentId = "" } = useLocalSearchParams<{ agent: string }>();
  const { read, sharing } = useSharing(agentId);
  const [query, setQuery] = useState("");

  return (
    <>
      <Stack.Screen options={{ title: WORDS.ADD }}>
        <Stack.SearchBar
          placeholder={WORDS.SEARCH}
          hideWhenScrolling={false}
          onChangeText={(event) => setQuery(event.nativeEvent.text)}
          onCancelButtonPress={() => setQuery("")}
        />
      </Stack.Screen>
      <Screen ground={SCREEN_GROUND.GROUPED}>
        {sharing === undefined ? (
          <SettingsForm privateContent>
            <SharingUnread read={read} />
          </SettingsForm>
        ) : (
          <AddablePeople read={read} sharing={sharing} query={query} />
        )}
      </Screen>
    </>
  );
}
