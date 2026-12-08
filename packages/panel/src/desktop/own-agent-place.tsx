import { AGENT_KIND, type ListedAgent } from "@repo/features/agent-wire";
import { dictationKeywords } from "@repo/features/dictation-keywords";
import { encodeMention, MENTION_KIND } from "@repo/features/mention-link";
import { useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useMemo } from "react";
import { appPlatform } from "../app-platform.js";
import { LinkWorkspaceProvider } from "../copy-link-item.js";
import { MemberDirectory } from "../member-directory.js";
import { repositorySkillsQueryOptions } from "../tasks/agent-reads.js";
import type { MentionDoors } from "../tasks/mention-chip.js";
import { keptSkills } from "../tasks/repository-skills.js";
import { SkillFiles } from "../tasks/skill-chip.js";
import type { SkillSource } from "../tasks/skill-picker.js";
import type { SkillWithFile } from "../tasks/skill-ref.js";
import {
  TaskMentions,
  type TaskMentionsValue,
  useTasklessMentions,
} from "../tasks/task-mentions.js";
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
  tasks: TasksControl,
  agent: ListedAgent,
  models: AgentsControl["models"],
  onOpenFile: MentionDoors["onOpenFile"],
): OwnAgentPlace {
  const { workspaceId, repository } = agent;
  const listed = tasks.workspaces.find((each) => each.id === workspaceId);
  const linkWorkspace = listed?.slug ?? workspaceId;
  const queryClient = useQueryClient();

  const skills = useMemo(
    () =>
      keptSkills(() =>
        queryClient.fetchQuery(
          repositorySkillsQueryOptions(
            repository === null ? { workspaceId } : { workspaceId, repository },
          ),
        ),
      ),
    [queryClient, workspaceId, repository],
  );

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

  const openSkill = (skill: SkillWithFile) => {
    if (mentions.repository === null) return;
    const { onOpenFile } = mentions.doors;

    if (onOpenFile !== undefined) return onOpenFile(skill.path, undefined);
    appPlatform().openGitHub(
      encodeMention({ kind: MENTION_KIND.FILE, path: skill.path }, mentions.doors.place),
    );
  };

  return (
    <LinkWorkspaceProvider value={place.linkWorkspace}>
      <MemberDirectory workspace={place.workspace} readerId={readerId}>
        <TaskMentions value={mentions}>
          <SkillFiles source={place.skills} onOpen={openSkill}>
            {children}
          </SkillFiles>
        </TaskMentions>
      </MemberDirectory>
    </LinkWorkspaceProvider>
  );
}
