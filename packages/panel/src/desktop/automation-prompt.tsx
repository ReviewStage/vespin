import { SERVER_HANDED } from "@repo/features/agent-servers-model";
import { AUTOMATION_EDITOR_WORDS } from "@repo/features/automation-editor-words";
import { AUTOMATION_BOUNDS } from "@repo/features/automation-wire";
import { encodeMention, MENTION_KIND } from "@repo/features/mention-link";
import type { Workspace } from "@repo/features/workspace-wire";
import { cssCustomProperties } from "@repo/ui";
import { eq, useLiveQuery } from "@tanstack/react-db";
import { useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { appPlatform } from "../app-platform.js";
import { useIntegrationStatuses } from "../integration-statuses.js";
import { useTaskListCollections } from "../task-list-collections.js";
import { repositorySkillsQueryOptions } from "../tasks/agent-reads.js";
import { useHandedWords } from "../tasks/box-words.js";
import { MENTION_MENU_SIDE } from "../tasks/mention-picker.js";
import { useMentionedPlace } from "../tasks/mentioned-place.js";
import { MessageField, useMessageBox } from "../tasks/message-box.js";
import { keptSkills } from "../tasks/repository-skills.js";
import { SkillFiles } from "../tasks/skill-chip.js";
import type { SkillSource } from "../tasks/skill-picker.js";
import type { SkillWithFile } from "../tasks/skill-ref.js";
import { TaskMentions, useTasklessMentions } from "../tasks/task-mentions.js";
import { useOpenTask } from "../tasks/use-open-link.js";

const NO_TASKS: readonly { readonly id: string; readonly name: string }[] = [];

const OPEN_NOTHING = (): void => undefined;

function PromptField({
  value,
  label,
  rows,
  invalid,
  skills,
  workspaceId,
  disabledServers,
  onChange,
  onSave,
}: {
  value: string;
  label: string;
  rows: number;
  invalid: boolean;
  skills: SkillSource | undefined;
  workspaceId: string | undefined;
  disabledServers: readonly string[];
  onChange: (text: string) => void;
  onSave: () => void;
}): React.JSX.Element {
  const statuses = useIntegrationStatuses();

  const box = useMessageBox({
    draft: useHandedWords(value),
    setDraft: onChange,
    placeholder: AUTOMATION_EDITOR_WORDS.PROMPT_PLACEHOLDER,
    label,
    maxLength: AUTOMATION_BOUNDS.MAX_PROMPT_CHARS,
    onSubmit: onSave,
    enterWrites: true,
    takesFiles: false,
    takesFocus: false,
    skills,
    servers: {
      statuses,
      workspaceId,
      place: { disabled: disabledServers, handed: SERVER_HANDED.OPENS },
    },
    side: MENTION_MENU_SIDE.BELOW,
    escapeClimbs: true,
    aria: { "aria-invalid": invalid ? "true" : undefined },
  });

  return (
    <MessageField
      box={box}
      className="automation-prompt"
      invalid={invalid}
      style={cssCustomProperties({ "--automation-prompt-rows": String(rows) })}
      onKeyDown={(event) => {
        if (event.key === "Escape") event.preventDefault();
      }}
    />
  );
}

export function AutomationPrompt({
  workspace,
  repository,
  disabledServers,
  value,
  label,
  rows,
  invalid,
  onChange,
  onSave,
}: {
  workspace: Workspace | undefined;
  repository: string | null;
  disabledServers: readonly string[];
  value: string;
  label: string;
  rows: number;
  invalid: boolean;
  onChange: (text: string) => void;
  onSave: () => void;
}): React.JSX.Element {
  const workspaceId = workspace?.id;
  const slug = workspace?.slug;
  const onOpenTask = useOpenTask() ?? OPEN_NOTHING;
  const collections = useTaskListCollections();

  const tasks =
    useLiveQuery((q) =>
      workspaceId === undefined
        ? undefined
        : q
            .from({ task: collections.tasks })
            .where(({ task }) => eq(task.workspaceId, workspaceId)),
    ).data ?? NO_TASKS;

  const mentions = useTasklessMentions(
    workspaceId === undefined
      ? undefined
      : { workspace: slug ?? workspaceId, workspaceId, repository },
    { tasks, models: useMentionedPlace().models },
    onOpenTask,
  );

  const queryClient = useQueryClient();

  const skills = useMemo(
    () =>
      workspaceId === undefined
        ? undefined
        : keptSkills(() =>
            queryClient.fetchQuery(
              repositorySkillsQueryOptions(
                repository === null ? { workspaceId } : { workspaceId, repository },
              ),
            ),
          ),
    [queryClient, workspaceId, repository],
  );

  const openSkill = (skill: SkillWithFile) => {
    if (mentions === undefined || repository === null) return;
    appPlatform().openGitHub(
      encodeMention({ kind: MENTION_KIND.FILE, path: skill.path }, mentions.doors.place),
    );
  };

  return (
    <TaskMentions value={mentions}>
      <SkillFiles source={skills} onOpen={openSkill}>
        <PromptField
          value={value}
          label={label}
          rows={rows}
          invalid={invalid}
          skills={skills}
          workspaceId={workspaceId}
          disabledServers={disabledServers}
          onChange={onChange}
          onSave={onSave}
        />
      </SkillFiles>
    </TaskMentions>
  );
}
