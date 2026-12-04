import { readingWords } from "@repo/features/words";
import { managesWorkspace } from "@repo/features/workspace-role";
import type { Workspace } from "@repo/features/workspace-wire";
import {
  SETTINGS_SKELETON_CONTROL,
  type SettingsRowSkeletonLayout,
  SettingsRowsSkeleton,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { workspaceMembersQuery } from "../live-reads.js";
import { UsageActivitySections } from "./usage-activity.js";
import { UsageTokensSections } from "./usage-tokens.js";

const WORDS = {
  READING: "usage",
  FORMER: "Former member",
} as const;

const ROW_SKELETON: SettingsRowSkeletonLayout = {
  described: true,
  controls: [SETTINGS_SKELETON_CONTROL.VALUE],
};

function UsageSections({ workspace }: { workspace: Workspace }): React.JSX.Element {
  const manages = managesWorkspace(workspace);
  const members = useQuery({ ...workspaceMembersQuery(workspace.id), enabled: manages });

  if (manages && members.data === undefined && !members.isError) {
    return <SettingsRowsSkeleton label={readingWords(WORDS.READING)} rows={[ROW_SKELETON]} />;
  }

  const byId = new Map((members.data?.members ?? []).map((each) => [each.userId, each.name]));
  const nameOf = manages ? (userId: string) => byId.get(userId) ?? WORDS.FORMER : undefined;

  return (
    <>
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
