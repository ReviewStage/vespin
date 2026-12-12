import { SERVER_HANDED } from "@repo/features/agent-servers-model";
import { AUTOMATION_EDITOR_WORDS } from "@repo/features/automation-editor-words";
import { AUTOMATION_BOUNDS } from "@repo/features/automation-wire";
import type { TaskNames } from "@repo/features/tasks-model";
import type { Workspace } from "@repo/features/workspace-wire";
import { cssCustomProperties } from "@repo/ui";
import { useIntegrationStatuses } from "../integration-statuses.js";
import { useHandedWords } from "../tasks/box-words.js";
import { MENTION_MENU_SIDE } from "../tasks/mention-picker.js";
import { useMentionedPlace } from "../tasks/mentioned-place.js";
import { MessageField, useMessageBox } from "../tasks/message-box.js";
import { PlaceSkillFiles } from "../tasks/place-skill-files.js";
import { usePlaceSkills } from "../tasks/repository-skills.js";
import type { SkillSource } from "../tasks/skill-picker.js";
import { TaskMentions, useTasklessMentions } from "../tasks/task-mentions.js";
import { useOpenTask } from "../tasks/use-open-link.js";

const NO_NAMES_TYPED: TaskNames = new Map();

const OPEN_NOTHING = (): void => undefined;

function PromptField({
  value,
  label,
  placeholder,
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
  placeholder: string;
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
    placeholder,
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
  placeholder = AUTOMATION_EDITOR_WORDS.PROMPT_PLACEHOLDER,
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
  placeholder?: string | undefined;
  rows: number;
  invalid: boolean;
  onChange: (text: string) => void;
  onSave: () => void;
}): React.JSX.Element {
  const workspaceId = workspace?.id;
  const slug = workspace?.slug;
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
        <PromptField
          value={value}
          label={label}
          placeholder={placeholder}
          rows={rows}
          invalid={invalid}
          skills={skills}
          workspaceId={workspaceId}
          disabledServers={disabledServers}
          onChange={onChange}
          onSave={onSave}
        />
      </PlaceSkillFiles>
    </TaskMentions>
  );
}
