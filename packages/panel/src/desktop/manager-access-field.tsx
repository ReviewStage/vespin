import { MANAGER_SHARING_WORDS } from "@repo/features/manager-members-view";
import type { Workspace } from "@repo/features/workspace-wire";
import { FormField, SETTINGS_SECTION_FRAME, SettingsSection } from "@repo/ui";
import { useWorkspaceDirectory } from "../member-directory.js";
import { AddPeople, EveryoneRow, PersonAccessRow } from "./manager-access-rows.js";
import { useWorkspacePerson } from "./manager-people-section.js";

function Person({
  userId,
  workspaceId,
  readerId,
  onRemove,
}: {
  userId: string;
  workspaceId: string;
  readerId: string | undefined;
  onRemove?: (() => void) | undefined;
}): React.JSX.Element {
  return (
    <PersonAccessRow
      person={useWorkspacePerson(userId, workspaceId, readerId)}
      owner={userId === readerId}
      actions={
        onRemove === undefined
          ? []
          : [{ label: MANAGER_SHARING_WORDS.REMOVE, danger: true, onSelect: onRemove }]
      }
    />
  );
}

export function ManagerAccessField({
  privateTo,
  onChange,
  workspace,
}: {
  privateTo: readonly string[] | undefined;
  onChange: (next: readonly string[] | undefined) => void;
  workspace: Workspace;
}): React.JSX.Element {
  const { readerId, members } = useWorkspaceDirectory({ id: workspace.id });
  const named = (privateTo ?? []).filter((userId) => userId !== readerId);
  const listed = readerId === undefined ? named : [readerId, ...named];

  return (
    <FormField label={MANAGER_SHARING_WORDS.HEAD}>
      {() => (
        <SettingsSection frame={SETTINGS_SECTION_FRAME.NONE}>
          {privateTo === undefined ? null : (
            <AddPeople
              workspace={workspace}
              taken={listed.map((userId) => ({ userId }))}
              everyoneListed={false}
              onAdd={(userId) => onChange([...named, userId])}
              onAddEveryone={() => onChange(undefined)}
            />
          )}
          <SettingsSection>
            {privateTo === undefined ? (
              <EveryoneRow
                workspace={workspace}
                people={members?.length}
                onRemove={() => onChange([])}
              />
            ) : null}
            {listed.map((userId) => (
              <Person
                key={userId}
                userId={userId}
                workspaceId={workspace.id}
                readerId={readerId}
                onRemove={
                  userId === readerId
                    ? undefined
                    : () => onChange(named.filter((each) => each !== userId))
                }
              />
            ))}
          </SettingsSection>
        </SettingsSection>
      )}
    </FormField>
  );
}
