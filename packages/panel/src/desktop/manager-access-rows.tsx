import {
  MANAGER_MEMBERS_WORDS,
  MANAGER_SHARING_WORDS,
  managerEveryoneCount,
  managerEveryoneWords,
} from "@repo/features/manager-members-view";
import { FOLLOWING_WORDS } from "@repo/features/task-followers-model";
import type { Workspace } from "@repo/features/workspace-wire";
import {
  OneLine,
  type MenuRow as PickedRow,
  SearchPicker,
  SettingsRowValue,
  wholeWordsHint,
} from "@repo/ui";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { ACTOR_SIZE, ActorMark, PersonName } from "../actor-ref.js";
import { memberReadNote } from "../member-rows.js";
import { MenuRow } from "../settings/menu-row.js";
import type { MenuAction } from "./action-menu.js";
import { useAddablePeople, type useWorkspacePerson } from "./manager-people-section.js";
import { TILE_SIZE, WorkspaceTile } from "./workspace-tile.js";

const WORDS = MANAGER_SHARING_WORDS;

const EVERYONE = "everyone";

export function EveryoneRow({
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

export function PersonAccessRow({
  person: { actor, name, email, you },
  owner,
  actions,
}: {
  person: ReturnType<typeof useWorkspacePerson>;
  owner: boolean;
  actions: readonly MenuAction[];
}): React.JSX.Element {
  return (
    <MenuRow
      thing={name}
      actions={actions}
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
        control: owner ? <SettingsRowValue>{MANAGER_MEMBERS_WORDS.OWNER}</SettingsRowValue> : null,
      }}
    />
  );
}

export function AddPeople({
  workspace,
  taken,
  everyoneListed,
  onAdd,
  onAddEveryone,
}: {
  workspace: Workspace;
  taken: readonly { readonly userId: string }[];
  everyoneListed: boolean;
  onAdd: (userId: string) => void;
  onAddEveryone: () => void;
}): React.JSX.Element {
  const { directory, rows } = useAddablePeople(taken, workspace.id);

  const everyone: PickedRow = {
    id: EVERYONE,
    label: managerEveryoneWords(workspace.name),
    icon: <WorkspaceTile workspace={workspace} size={TILE_SIZE.INLINE} />,
    replayMasked: true,
  };

  return (
    <SearchPicker
      label={WORDS.ADD}
      rows={everyoneListed ? rows : [everyone, ...rows]}
      noMatch={FOLLOWING_WORDS.NO_MATCH}
      note={memberReadNote(directory)}
      onOpen={directory.refused ? directory.retry : undefined}
      onPick={(id) => (id === EVERYONE ? onAddEveryone() : onAdd(id))}
      replayUnmasked
    />
  );
}
