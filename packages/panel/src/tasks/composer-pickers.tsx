import type { ReactNode, RefObject } from "react";
import type {
  ComposerChip,
  ComposerEditorHandle,
  ComposerTrigger,
} from "../description-editor/contract.js";
import type { BoxWords } from "./box-words.js";
import type { ComposerFieldMentions } from "./composer-field.js";
import { MentionNodeChip } from "./mention-chip.js";
import { MENTION_MENU_SIDE, type MentionMenuSide } from "./mention-picker.js";
import { MentionedServers } from "./server-card.js";
import type { ComposerCommands, SkillSource } from "./skill-picker.js";
import { useTaskMentions } from "./task-mentions-context.js";
import { DICTATION_PHASE, type DictationControl, useDictation } from "./use-dictation.js";
import { useWritingPickers, type WritingServers } from "./use-writing-pickers.js";

interface PickedField {
  readonly skills: ReadonlySet<string>;
  readonly commands: ReadonlySet<string>;
  readonly aria: Readonly<Record<string, string | undefined>>;
  readonly onKey: (event: KeyboardEvent) => boolean;
  readonly onTrigger: (trigger: ComposerTrigger | undefined) => void;
  readonly chip: (chip: ComposerChip) => ReactNode;
  readonly mentions: ComposerFieldMentions | undefined;
  readonly children: ReactNode;
}

export interface ComposerPickers {
  readonly dictation: DictationControl;
  readonly dictating: boolean;
  readonly field: PickedField;
}

export function useComposerPickers({
  editor,
  room,
  words,
  placeholder,
  self,
  skills,
  commands,
  keywords,
  servers,
  onNote,
  onLeave,
  escapeClimbs = false,
  side = MENTION_MENU_SIDE.ABOVE,
}: {
  editor: RefObject<ComposerEditorHandle | undefined>;
  room: RefObject<HTMLDivElement | null>;
  words: BoxWords;
  placeholder: string;
  self?: string | undefined;
  skills?: SkillSource | undefined;
  commands?: ComposerCommands | undefined;
  keywords: readonly string[];
  servers?: WritingServers | undefined;
  onNote: (note: string | undefined) => void;
  onLeave?: (() => void) | undefined;
  escapeClimbs?: boolean | undefined;
  side?: MentionMenuSide;
}): ComposerPickers {
  const dictation = useDictation({ editor, keywords, onNote });
  const taskMentions = useTaskMentions();

  const { skillPicker, mentionPicker, pasted } = useWritingPickers({
    editor,
    room,
    words,
    side,
    mentions: taskMentions,
    self,
    skills,
    commands,
    servers,
  });

  const onKey = (event: KeyboardEvent): boolean => {
    if (dictation.onFieldKey(event) || skillPicker.onKey(event) || mentionPicker.onKey(event)) {
      return true;
    }

    if (event.key !== "Escape") return false;

    if (!escapeClimbs) event.stopPropagation();

    if (onLeave === undefined) editor.current?.blur();
    else onLeave();

    return true;
  };

  return {
    dictation,
    dictating: dictation.phase !== DICTATION_PHASE.IDLE,
    field: {
      skills: skillPicker.names,
      commands: skillPicker.commands,
      aria: {
        ...(mentionPicker.aria["aria-expanded"] === "true" ? mentionPicker.aria : skillPicker.aria),
        "aria-placeholder": placeholder,
      },
      onKey,
      onTrigger: skillPicker.onTrigger,
      chip: skillPicker.chip,
      mentions:
        taskMentions === undefined
          ? undefined
          : {
              onTrigger: mentionPicker.onTrigger,
              chip: (mention, node) => {
                const chip = (
                  <MentionNodeChip
                    mention={mention}
                    doors={taskMentions.doors}
                    edit={{ node, pickDate: mentionPicker.pickDate }}
                  />
                );

                return servers === undefined ? (
                  chip
                ) : (
                  <MentionedServers value={servers.place}>{chip}</MentionedServers>
                );
              },
              pasted,
            },
      children: (
        <>
          {skillPicker.menu}
          {mentionPicker.menu}
        </>
      ),
    },
  };
}
