import { MANAGER_SHARING_WORDS, type ManagerAccess } from "@repo/features/manager-members-view";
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
  access,
  onChange,
  workspace,
}: {
  access: ManagerAccess;
  onChange: (next: ManagerAccess) => void;
  workspace: Workspace;
}): React.JSX.Element {
  const { readerId, members } = useWorkspaceDirectory({ id: workspace.id });
  const named = access.people.filter((userId) => userId !== readerId);
  const listed = readerId === undefined ? named : [readerId, ...named];

  return (
    <FormField label={MANAGER_SHARING_WORDS.HEAD}>
      {() => (
        <SettingsSection frame={SETTINGS_SECTION_FRAME.NONE}>
          <AddPeople
            workspace={workspace}
            taken={listed.map((userId) => ({ userId }))}
            everyoneListed={access.everyone}
            onAdd={(userId) => onChange({ ...access, people: [...named, userId] })}
            onAddEveryone={() => onChange({ ...access, everyone: true })}
          />
          <SettingsSection>
            {access.everyone ? (
              <EveryoneRow
                workspace={workspace}
                people={members?.length}
                onRemove={() => onChange({ ...access, everyone: false })}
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
                    : () => onChange({ ...access, people: named.filter((each) => each !== userId) })
                }
              />
            ))}
          </SettingsSection>
        </SettingsSection>
      )}
    </FormField>
  );
}
