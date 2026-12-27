import { MANAGER_PEOPLE_WORDS } from "@repo/features/agent-followers-view";
import { IOS_AGENTS_ROUTE } from "@repo/features/ios-app-links";
import {
  MANAGER_MEMBERS_WORDS,
  type ManagerMemberWire,
  managerHeir,
  managerLeaveLine,
} from "@repo/features/manager-members-view";
import { agentName } from "@repo/features/model-label";
import { FOLLOWING_WORDS } from "@repo/features/task-followers-model";
import type { WorkspaceMember } from "@repo/features/workspace-wire";
import {
  ActionRow,
  ConfirmAsk,
  FailedReadRow,
  GLYPH,
  ListSection,
  LoadingRow,
  MenuRow,
  PersonPickRows,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
  TRY_AGAIN_WORDS,
} from "@repo/ui-native";
import { useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { useState } from "react";
import { type ManagerMembers, useManagerMembers } from "../agents/use-manager-members.js";
import { PushedBar } from "./manager-sheets.js";

const WORDS = MANAGER_MEMBERS_WORDS;

const ADD_MEMBER_ROUTE = "/manager-settings/add-member";

function standingWord({ owner }: ManagerMemberWire): string {
  return owner ? WORDS.OWNER : WORDS.MEMBER;
}

function MembersUnread({ read }: { readonly read: ManagerMembers }) {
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

function ManagerMemberRow({
  member,
  person,
  you,
  onLeave,
  onRemove,
}: {
  readonly member: ManagerMemberWire;
  readonly person: WorkspaceMember | undefined;
  readonly you: boolean;
  readonly onLeave: () => void;
  readonly onRemove: () => void;
}) {
  const name = person?.name ?? WORDS.MEMBER;

  const act = you
    ? { label: WORDS.LEAVE, onPress: onLeave }
    : member.owner
      ? undefined
      : { label: WORDS.REMOVE, onPress: onRemove };

  return (
    <MenuRow
      label={name}
      symbol={GLYPH.PERSON}
      person={{ id: member.userId, picture: person?.pictureUrl }}
      detail={you ? `${standingWord(member)} · ${FOLLOWING_WORDS.YOU}` : standingWord(member)}
      acts={act === undefined ? [] : [{ ...act, destructive: true }]}
    />
  );
}

export function ManagerMembersScreen() {
  const { agent: agentId = "" } = useLocalSearchParams<{ agent: string }>();
  const router = useRouter();
  const navigation = useNavigation();
  const read = useManagerMembers(agentId);
  const [leaving, setLeaving] = useState(false);
  const { agent, members, people, readerId } = read;

  const personOf = (userId: string) => people?.find((person) => person.userId === userId);

  if (read.failed || agent === undefined || members === undefined || people === undefined) {
    return (
      <>
        <PushedBar title={WORDS.HEAD} />
        <Screen ground={SCREEN_GROUND.GROUPED}>
          <SettingsForm privateContent>
            <MembersUnread read={read} />
          </SettingsForm>
        </Screen>
      </>
    );
  }

  const heir = readerId === undefined ? undefined : managerHeir(members, readerId);
  const taken = new Set(members.map((member) => member.userId));

  return (
    <>
      <PushedBar title={WORDS.HEAD} />
      <Screen ground={SCREEN_GROUND.GROUPED}>
        <SettingsForm privateContent>
          <ListSection title={agentName(agent)} glyph={GLYPH.PRIVATE} count={members.length}>
            {members.map((member) => (
              <ManagerMemberRow
                key={member.userId}
                member={member}
                person={personOf(member.userId)}
                you={member.userId === readerId}
                onLeave={() => setLeaving(true)}
                onRemove={() => read.remove(member.userId)}
              />
            ))}
            {people.every((person) => taken.has(person.userId)) ? null : (
              <ActionRow
                label={MANAGER_PEOPLE_WORDS.ADD}
                symbol={GLYPH.ADD}
                onPress={() =>
                  router.push({ pathname: ADD_MEMBER_ROUTE, params: { agent: agentId } })
                }
              />
            )}
          </ListSection>
        </SettingsForm>
      </Screen>
      <ConfirmAsk
        title={`Leave ${agentName(agent)}?`}
        message={managerLeaveLine(
          members,
          heir === undefined ? undefined : (personOf(heir.userId)?.name ?? WORDS.MEMBER),
        )}
        act={WORDS.LEAVE}
        destructive
        presented={leaving}
        onDismiss={() => setLeaving(false)}
        onAct={() =>
          read.leave(() => {
            if (navigation.isFocused()) router.dismissTo(IOS_AGENTS_ROUTE);
          })
        }
      />
    </>
  );
}

export function AddManagerMemberScreen() {
  const { agent: agentId = "" } = useLocalSearchParams<{ agent: string }>();
  const router = useRouter();
  const read = useManagerMembers(agentId);
  const { members, people } = read;

  return (
    <>
      <PushedBar title={MANAGER_PEOPLE_WORDS.ADD} />
      <Screen ground={SCREEN_GROUND.GROUPED}>
        <SettingsForm privateContent>
          {read.failed || members === undefined || people === undefined ? (
            <MembersUnread read={read} />
          ) : (
            <ListSection>
              <PersonPickRows
                options={people.map((person) => {
                  const member = members.find(({ userId }) => userId === person.userId);

                  return {
                    id: person.userId,
                    name: person.name,
                    picture: person.pictureUrl,
                    line: member === undefined ? person.email : standingWord(member),
                    disabled: member !== undefined,
                  };
                })}
                onPick={(userId) => {
                  read.add(userId);
                  router.back();
                }}
              />
            </ListSection>
          )}
        </SettingsForm>
      </Screen>
    </>
  );
}
