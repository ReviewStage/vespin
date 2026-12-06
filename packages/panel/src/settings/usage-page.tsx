import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { readingWords } from "@repo/features/words";
import { managesWorkspace } from "@repo/features/workspace-role";
import type { Workspace } from "@repo/features/workspace-wire";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import {
  SETTINGS_SKELETON_CONTROL,
  type SettingsRowSkeletonLayout,
  SettingsRowsSkeleton,
  SettingsSection,
} from "@repo/ui";
import { useMutation } from "@tanstack/react-query";
import { useHeld, workspaceMembersQuery, workspaceMembersRetryMutation } from "../live-reads.js";
import { ReadFailed } from "./marks.js";
import { UsageActivitySections } from "./usage-activity.js";
import { UsageTokensSections } from "./usage-tokens.js";

const WORDS = {
  READING: "usage",
  FORMER: "Former member",
  MEMBERS_READ_FAILED: "Members could not be read, so usage by member is left out.",
} as const;

const ROW_SKELETON: SettingsRowSkeletonLayout = {
  described: true,
  controls: [SETTINGS_SKELETON_CONTROL.VALUE],
};

function UsageSections({ workspace }: { workspace: Workspace }): React.JSX.Element {
  const manages = managesWorkspace(workspace);
  const members = useHeld(workspaceMembersQuery(manages ? workspace.id : undefined));
  const { mutate: readMembersAgain } = useMutation(workspaceMembersRetryMutation());
  const rows = heldValue(members);
  const failed = manages && rows === undefined && members.standing === HELD_STANDING.NEVER_FAILED;

  if (manages && rows === undefined && !failed) {
    return <SettingsRowsSkeleton label={readingWords(WORDS.READING)} rows={[ROW_SKELETON]} />;
  }

  const byId = new Map((rows?.members ?? []).map((each) => [each.userId, each.name]));

  const nameOf =
    manages && !failed ? (userId: string) => byId.get(userId) ?? WORDS.FORMER : undefined;

  return (
    <>
      {failed ? (
        <SettingsSection>
          <ReadFailed
            line={WORDS.MEMBERS_READ_FAILED}
            surface={FAILURE_SURFACE.WORKSPACE_MEMBERS_READ}
            error={members}
            onRetry={() => readMembersAgain({ workspaceId: workspace.id })}
          />
        </SettingsSection>
      ) : null}
      <UsageTokensSections
        workspaceId={workspace.id}
        month={undefined}
        manages={manages}
        nameOf={nameOf}
      />
      <UsageActivitySections
        workspaceId={workspace.id}
        month={undefined}
        manages={manages}
        nameOf={nameOf}
      />
    </>
  );
}

export function UsagePage({ workspace }: { workspace: Workspace }): React.JSX.Element {
  return <UsageSections key={workspace.id} workspace={workspace} />;
}
