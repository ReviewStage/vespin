import { SERVER_HANDED } from "@repo/features/agent-servers-model";
import { AUTOMATION_BOUNDS } from "@repo/features/automation-wire";
import type { TaskNames } from "@repo/features/tasks-model";
import type { Workspace } from "@repo/features/workspace-wire";
import { useIntegrationStatuses } from "../integration-statuses.js";
import { PromptEditor } from "../prompt-editor.js";
import { MENTION_MENU_SIDE } from "../tasks/mention-picker.js";
import { useMentionedPlace } from "../tasks/mentioned-place.js";
import { PlaceSkillFiles } from "../tasks/place-skill-files.js";
import { usePlaceSkills } from "../tasks/repository-skills.js";
import { TaskMentions, useTasklessMentions } from "../tasks/task-mentions.js";
import { useOpenTask } from "../tasks/use-open-link.js";

const NO_NAMES_TYPED: TaskNames = new Map();

const OPEN_NOTHING = (): void => undefined;

export function AutomationPrompt({
  workspace,
  repository,
  disabledServers,
  value,
  label,
  placeholder,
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
  placeholder: string;
  rows: number;
  invalid: boolean;
  onChange: (text: string) => void;
  onSave: () => void;
}): React.JSX.Element {
  const workspaceId = workspace?.id;
  const slug = workspace?.slug;
  const statuses = useIntegrationStatuses();
  const onOpenTask = useOpenTask() ?? OPEN_NOTHING;

  const mentions = useTasklessMentions(
    workspaceId === undefined
      ? undefined
      : { workspace: slug ?? workspaceId, workspaceId, repository, everyRepository: false },
    { typedNames: NO_NAMES_TYPED, models: useMentionedPlace().models },
    onOpenTask,
  );

  const skills = usePlaceSkills(workspaceId, repository);

  return (
    <TaskMentions value={mentions}>
      <PlaceSkillFiles source={skills}>
        <div className="automation-prompt">
          <PromptEditor
            value={value}
            label={label}
            placeholder={placeholder}
            maxLength={AUTOMATION_BOUNDS.MAX_PROMPT_CHARS}
            rows={rows}
            invalid={invalid}
            onChange={onChange}
            onSave={onSave}
            mentions
            skills={skills}
            servers={{
              statuses,
              workspaceId,
              place: { disabled: disabledServers, handed: SERVER_HANDED.OPENS },
            }}
            pickerSide={MENTION_MENU_SIDE.BELOW}
            escapeClimbs
          />
        </div>
      </PlaceSkillFiles>
    </TaskMentions>
  );
}
