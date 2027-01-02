import { namedServers } from "@repo/features/agent-servers-model";
import { INTEGRATION_STATUS } from "@repo/features/integration-wire";
import type { RefObject } from "react";
import type { ComposerEditorHandle, MentionNode } from "../description-editor/contract.js";
import type { IntegrationStatuses } from "../integration-statuses.js";
import type { BoxWords } from "./box-words.js";
import { useCustomServers } from "./custom-servers.js";
import { pastedMentionNode } from "./mention-chip.js";
import { type MentionMenuSide, type MentionPicker, useMentionPicker } from "./mention-picker.js";
import type { MentionedServersPlace } from "./server-card.js";
import { useSkillOpener } from "./skill-chip.js";
import {
  type ComposerCommands,
  type SkillPicker,
  type SkillSource,
  useSkillPicker,
} from "./skill-picker.js";
import type { TaskMentionsValue } from "./task-mentions-context.js";
import { useKnownNames } from "./use-known-names.js";
import { useNumberedTaskIdOf } from "./use-link-standing.js";

const NOTHING_OFF: readonly string[] = [];

export interface WritingServers {
  readonly statuses: IntegrationStatuses;
  readonly place: MentionedServersPlace;
  readonly workspaceId?: string | undefined;
}

export interface WritingPickers {
  readonly skillPicker: SkillPicker;
  readonly mentionPicker: MentionPicker;
  readonly pasted: (words: string) => MentionNode | undefined;
}

export function useWritingPickers({
  editor,
  room,
  words,
  side,
  mentions,
  self,
  skills,
  commands,
  servers,
}: {
  editor: RefObject<
    | Pick<
        ComposerEditorHandle,
        "chooseSkill" | "chooseSkillAtMention" | "chooseMention" | "retypeMention"
      >
    | undefined
  >;
  room: RefObject<HTMLDivElement | null>;
  words: BoxWords;
  side: MentionMenuSide;
  mentions: TaskMentionsValue | undefined;
  self?: string | undefined;
  skills: SkillSource | undefined;
  commands?: ComposerCommands | undefined;
  servers: WritingServers | undefined;
}): WritingPickers {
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
  const known = useKnownNames();
  const taskIdOf = useNumberedTaskIdOf();

  const mentionPicker = useMentionPicker({
    source: mentions,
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
    onRetype: (typed) => editor.current?.retypeMention(typed),
  });

  return {
    skillPicker,
    mentionPicker,
    pasted: (typed) =>
      mentions?.doors.place === undefined
        ? undefined
        : pastedMentionNode(typed, mentions.doors.place, {
            known,
            taskIdOf,
            taskId: mentions.holder?.taskId,
            text: mentions.text,
          }),
  };
}
