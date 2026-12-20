import { namedServers } from "@repo/features/agent-servers-model";
import { INTEGRATION_STATUS } from "@repo/features/integration-wire";
import type { ReactNode, RefObject } from "react";
import type {
  ComposerChip,
  ComposerEditorHandle,
  ComposerTrigger,
} from "../description-editor/contract.js";
import type { IntegrationStatuses } from "../integration-statuses.js";
import type { BoxWords } from "./box-words.js";
import type { ComposerFieldMentions } from "./composer-field.js";
import { useCustomServers } from "./custom-servers.js";
import { MentionNodeChip, pastedMentionNode } from "./mention-chip.js";
import { MENTION_MENU_SIDE, type MentionMenuSide, useMentionPicker } from "./mention-picker.js";
import { MentionedServers, type MentionedServersPlace } from "./server-card.js";
import { useSkillOpener } from "./skill-chip.js";
import { type ComposerCommands, type SkillSource, useSkillPicker } from "./skill-picker.js";
import { useTaskMentions } from "./task-mentions.js";
import { DICTATION_PHASE, type DictationControl, useDictation } from "./use-dictation.js";
import { useKnownNames } from "./use-known-names.js";
import { useNumberedTaskIdOf } from "./use-link-standing.js";

const NOTHING_OFF: readonly string[] = [];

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
  servers?:
    | {
        readonly statuses: IntegrationStatuses;
        readonly place: MentionedServersPlace;
        readonly workspaceId?: string | undefined;
      }
    | undefined;
  onNote: (note: string | undefined) => void;
  onLeave?: (() => void) | undefined;
  escapeClimbs?: boolean | undefined;
  side?: MentionMenuSide;
}): ComposerPickers {
  const dictation = useDictation({ editor, keywords, onNote });
  const openSkill = useSkillOpener();

  const skillPicker = useSkillPicker({
    editor,
    room,
    words,
    source: skills,
    onOpen: openSkill,
    commands,
    side,
  });

  const custom = useCustomServers(servers?.workspaceId, NOTHING_OFF).switches;
  const taskMentions = useTaskMentions();
  const known = useKnownNames();
  const taskIdOf = useNumberedTaskIdOf();

  const mentionPicker = useMentionPicker({
    source: taskMentions,
    self,
    skills:
      skills === undefined
        ? undefined
        : {
            known: skillPicker.known,
            unread: skillPicker.unread,
            ask: skillPicker.ask,
            onChoose: (name) => editor.current?.chooseSkillAtMention(name),
          },
    servers:
      servers === undefined
        ? undefined
        : [
            ...namedServers({
              statusOf: servers.statuses.statusOf,
              accountsOf: servers.statuses.accountsOf,
              standing: (status) => status === INTEGRATION_STATUS.CONNECTED,
            }),
            ...custom.map((server) => ({ connection: server.name, name: server.name })),
          ],
    macApps: servers !== undefined,
    room,
    side,
    onChoose: (mention) => editor.current?.chooseMention(mention),
    onRetype: (words) => editor.current?.retypeMention(words),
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
              pasted: (words) =>
                taskMentions.doors.place === undefined
                  ? undefined
                  : pastedMentionNode(words, taskMentions.doors.place, {
                      known,
                      taskIdOf,
                      taskId: taskMentions.holder?.taskId,
                      text: taskMentions.text,
                    }),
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
