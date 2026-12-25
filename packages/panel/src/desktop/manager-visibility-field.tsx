import {
  MANAGER_MEMBERS_WORDS,
  MANAGER_VISIBILITY_WORDS,
} from "@repo/features/manager-members-view";
import { CHIP_LOOK, CHOICE_BAR_LOOK, Chip, ChoiceBar, FormField, GAP, Inline } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { ACTOR_SIZE, ActorMark, PersonName } from "../actor-ref.js";
import { useWorkspaceDirectory } from "../member-directory.js";
import { AddPerson, useWorkspacePerson } from "./manager-people-section.js";

const VISIBILITY = { PUBLIC: "public", PRIVATE: "private" } as const;

const VISIBILITY_ITEMS = [
  { value: VISIBILITY.PUBLIC, label: MANAGER_VISIBILITY_WORDS.PUBLIC },
  {
    value: VISIBILITY.PRIVATE,
    label: MANAGER_VISIBILITY_WORDS.PRIVATE,
    icon: <GLYPH.PRIVATE_CHANNEL />,
  },
];

function Person({
  userId,
  workspaceId,
  readerId,
  onRemove,
}: {
  userId: string;
  workspaceId: string | undefined;
  readerId: string | undefined;
  onRemove?: (() => void) | undefined;
}): React.JSX.Element {
  const { actor, name, you } = useWorkspacePerson(userId, workspaceId, readerId);

  const person = (
    <ReplayPrivate>
      <Inline gap={GAP.TIGHT}>
        <ActorMark actor={actor} size={ACTOR_SIZE.INLINE} />
        <PersonName name={name} you={you} />
      </Inline>
    </ReplayPrivate>
  );

  return onRemove === undefined ? (
    person
  ) : (
    <Chip look={CHIP_LOOK.OUTLINE} removeLabel={`Remove ${name}`} onRemove={onRemove}>
      {person}
    </Chip>
  );
}

export function ManagerVisibilityField({
  value,
  onChange,
  workspaceId,
  disabled,
}: {
  value: readonly string[] | undefined;
  onChange: (next: readonly string[] | undefined) => void;
  workspaceId: string | undefined;
  disabled: boolean;
}): React.JSX.Element {
  const { readerId } = useWorkspaceDirectory(
    workspaceId === undefined ? undefined : { id: workspaceId },
  );

  const reader = readerId === undefined ? [] : [{ userId: readerId }];

  return (
    <>
      <FormField label={MANAGER_VISIBILITY_WORDS.LABEL}>
        {() => (
          <div>
            <ChoiceBar
              label={MANAGER_VISIBILITY_WORDS.LABEL}
              look={CHOICE_BAR_LOOK.SEGMENTED}
              value={value === undefined ? VISIBILITY.PUBLIC : VISIBILITY.PRIVATE}
              disabled={disabled}
              onChange={(next) => onChange(next === VISIBILITY.PRIVATE ? [] : undefined)}
              items={VISIBILITY_ITEMS}
            />
          </div>
        )}
      </FormField>
      {value === undefined ? null : (
        <FormField label={MANAGER_MEMBERS_WORDS.HEAD}>
          {() => (
            <Inline gap={GAP.CONTROL} wrap>
              {reader.map(({ userId }) => (
                <Person
                  key={userId}
                  userId={userId}
                  workspaceId={workspaceId}
                  readerId={readerId}
                />
              ))}
              {value.map((userId) => (
                <Person
                  key={userId}
                  userId={userId}
                  workspaceId={workspaceId}
                  readerId={readerId}
                  onRemove={() => onChange(value.filter((each) => each !== userId))}
                />
              ))}
              <AddPerson
                taken={[...reader, ...value.map((userId) => ({ userId }))]}
                workspaceId={workspaceId}
                onPick={(userId) => onChange([...value, userId])}
              />
            </Inline>
          )}
        </FormField>
      )}
    </>
  );
}
