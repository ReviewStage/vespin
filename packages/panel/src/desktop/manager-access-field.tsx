import {
  MANAGER_SHARING_WORDS,
  managerEveryoneWords,
  managerSharedToggled,
} from "@repo/features/manager-members-view";
import { ROW_SEARCH } from "@repo/features/search-score";
import { FOLLOWING_WORDS } from "@repo/features/task-followers-model";
import type { Workspace } from "@repo/features/workspace-wire";
import { type FieldChip, FormField, PickChipsField } from "@repo/ui";
import { ACTOR_SIZE, ActorMark } from "../actor-ref.js";
import { memberReadNote } from "../member-rows.js";
import { directoryPerson, useAddablePeople } from "./manager-people-section.js";
import { TILE_SIZE, WorkspaceTile } from "./workspace-tile.js";

const WORDS = MANAGER_SHARING_WORDS;

const EVERYONE = "everyone";

export function ManagerAccessField({
  value,
  onChange,
  workspace,
  disabled,
}: {
  value: readonly string[] | undefined;
  onChange: (next: readonly string[] | undefined) => void;
  workspace: Workspace;
  disabled: boolean;
}): React.JSX.Element {
  const { directory, rows } = useAddablePeople(
    (value ?? []).map((userId) => ({ userId })),
    workspace.id,
  );

  const { readerId } = directory;
  const everyone = managerEveryoneWords(workspace.name);

  const personChip = (userId: string): FieldChip => {
    const { actor, name, you } = directoryPerson(directory, userId);

    return {
      id: userId,
      words: you ? FOLLOWING_WORDS.YOU : name,
      mark: <ActorMark actor={actor} size={ACTOR_SIZE.STACK} />,
      fixed: you,
    };
  };

  const chips: readonly FieldChip[] =
    value === undefined
      ? [
          {
            id: EVERYONE,
            words: everyone,
            mark: <WorkspaceTile workspace={workspace} size={TILE_SIZE.NESTED} />,
          },
        ]
      : [
          ...(readerId === undefined ? [] : [readerId]),
          ...value.filter((userId) => userId !== readerId),
        ].map(personChip);

  const people = rows.filter((row) => row.id !== readerId);

  return (
    <FormField label={WORDS.ACCESS}>
      {(control) => (
        <PickChipsField
          search={ROW_SEARCH}
          field={control}
          label={WORDS.ADD}
          chips={chips}
          disabled={disabled}
          rows={
            value === undefined
              ? people
              : [
                  {
                    id: EVERYONE,
                    label: everyone,
                    icon: <WorkspaceTile workspace={workspace} size={TILE_SIZE.INLINE} />,
                    replayMasked: true,
                  },
                  ...people,
                ]
          }
          noMatch={FOLLOWING_WORDS.NO_MATCH}
          note={memberReadNote(directory)}
          onOpen={directory.refused ? directory.retry : undefined}
          onPick={(id) => onChange(id === EVERYONE ? undefined : managerSharedToggled(value, id))}
          onRemove={(id) => onChange(id === EVERYONE ? [] : managerSharedToggled(value, id))}
          replayUnmasked
        />
      )}
    </FormField>
  );
}
