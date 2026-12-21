import { SERVER_HANDED } from "@repo/features/agent-servers-model";
import { AGENT_STATUS, type AgentSummary } from "@repo/features/agent-wire";
import { INBOX_BOUNDS, type InboxField } from "@repo/features/inbox-wire";
import type { FieldControl } from "@repo/ui";
import { useEffect } from "react";
import { useIntegrationStatuses } from "../integration-statuses.js";
import { PANEL_SPAN } from "../panel-spans.js";
import { useTaskListCollections, useTaskListRowAs } from "../task-list-collections.js";
import { useHandedWords } from "./box-words.js";
import { MessageField, useMessageBox } from "./message-box.js";
import type { SkillSource } from "./skill-picker.js";

export interface FormTextProps {
  readonly field: InboxField;
  readonly control: FieldControl;
  readonly value: string;
  readonly disabled: boolean;
  readonly onChange: (typed: string | undefined) => void;
}

export interface FormTextDoors {
  readonly self: string | undefined;
  readonly agent: AgentSummary | undefined;
  readonly skills: SkillSource | undefined;
  readonly keywords: readonly string[];
  readonly onEnter: () => void;
}

export function InboxFormText({
  field,
  control,
  value,
  disabled,
  onChange,
  doors,
}: FormTextProps & { doors: FormTextDoors }): React.JSX.Element {
  const statuses = useIntegrationStatuses();
  const { agent } = doors;
  const { labelId } = control;
  const collections = useTaskListCollections();

  const workspaceId = useTaskListRowAs(collections.agents, doors.self, (row) => row?.workspaceId);

  const box = useMessageBox({
    draft: useHandedWords(value),
    setDraft: (typed) => onChange(typed === "" ? undefined : typed),
    placeholder: "",
    label: field.label,
    maxLength: INBOX_BOUNDS.MAX_FIELD_VALUE_CHARS,
    onSubmit: doors.onEnter,
    held: disabled,
    takesFiles: false,
    takesFocus: false,
    self: doors.self,
    skills: doors.skills,
    keywords: doors.keywords,
    servers: {
      statuses,
      workspaceId,
      place: {
        disabled: agent?.disabledServers ?? [],
        handed: agent?.status === AGENT_STATUS.RUNNING ? SERVER_HANDED.STEERS : SERVER_HANDED.OPENS,
      },
    },
    aria: {
      "aria-labelledby": labelId,
      "aria-describedby": control["aria-describedby"],
      "aria-required": control["aria-required"] === true ? "true" : undefined,
    },
    keystrokeSpan: PANEL_SPAN.KEYSTROKE_INBOX_ANSWER,
  });

  const { editor } = box;
  useEffect(() => {
    const name = document.getElementById(labelId);

    if (name === null) return;
    const focus = () => editor.current?.focus();
    name.addEventListener("click", focus);

    return () => name.removeEventListener("click", focus);
  }, [labelId, editor]);

  return (
    <MessageField
      box={box}
      className="inbox-field-composer"
      data-disabled={disabled ? "" : undefined}
    />
  );
}
