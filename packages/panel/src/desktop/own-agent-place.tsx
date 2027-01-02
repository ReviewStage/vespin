import { AGENT_KIND, type ListedAgent } from "@repo/features/agent-wire";
import { type ReactNode, useMemo } from "react";
import { LinkWorkspaceProvider } from "../copy-link-item.js";
import { MemberDirectory } from "../member-directory.js";
import { dictationKeywords } from "../tasks/dictation-keywords.js";
import type { MentionDoors } from "../tasks/mention-chip.js";
import { PlaceSkillFiles } from "../tasks/place-skill-files.js";
import { usePlaceSkills } from "../tasks/repository-skills.js";
import type { SkillSource } from "../tasks/skill-picker.js";
import { TaskMentions, useTasklessMentions } from "../tasks/task-mentions.js";
import type { TaskMentionsValue } from "../tasks/task-mentions-context.js";
import type { AgentsControl } from "../tasks/use-agents.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";

export interface OwnAgentPlace {
  readonly skills: SkillSource | undefined;
  readonly keywords: readonly string[];
  readonly mentions: TaskMentionsValue;
  readonly workspace: TasksControl["workspaces"][number] | { readonly id: string };
  readonly linkWorkspace: string;
}

export function useOwnAgentPlace(
  tasks: Pick<TasksControl, "workspaces" | "typedNames" | "onShowMention">,
  agent: ListedAgent,
  models: AgentsControl["models"],
  onOpenFile: MentionDoors["onOpenFile"],
): OwnAgentPlace {
  const { workspaceId, repository } = agent;
  const listed = tasks.workspaces.find((each) => each.id === workspaceId);
  const linkWorkspace = listed?.slug ?? workspaceId;
  const skills = usePlaceSkills(workspaceId, repository);

  const mentions = useTasklessMentions(
    {
      workspace: linkWorkspace,
      workspaceId,
      repository,
      everyRepository: agent.kind === AGENT_KIND.MANAGER,
    },
    { typedNames: tasks.typedNames, models },
    tasks.onShowMention,
    onOpenFile,
  );

  const { title } = agent;

  const keywords = useMemo(
    () => dictationKeywords({ repository, title: title ?? undefined, body: undefined }),
    [repository, title],
  );

  return {
    skills,
    keywords,
    mentions,
    workspace: listed ?? { id: workspaceId },
    linkWorkspace,
  };
}

export function OwnAgentPlaceProvider({
  place,
  readerId,
  children,
}: {
  place: OwnAgentPlace;
  readerId: string | undefined;
  children: ReactNode;
}): React.JSX.Element {
  const { mentions } = place;

  return (
    <LinkWorkspaceProvider value={place.linkWorkspace}>
      <MemberDirectory workspace={place.workspace} readerId={readerId}>
        <TaskMentions value={mentions}>
          <PlaceSkillFiles source={place.skills}>{children}</PlaceSkillFiles>
        </TaskMentions>
      </MemberDirectory>
    </LinkWorkspaceProvider>
  );
}
