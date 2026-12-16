import {
  holdsSlashWord,
  matchingSkills,
  SKILL_LIST_NOTE,
  type SkillOption,
  type SkillsRead,
} from "@repo/features/skill-mention";
import {
  type CommandReach,
  isSlashCommand,
  matchingCommands,
  runsCommand,
  type SlashCommand,
} from "@repo/features/slash-command";
import { SETTINGS_VIEW } from "@repo/settings/settings-views";
import {
  ALIGN,
  ComboboxList,
  comboboxOptionId,
  GAP,
  INLINE_REF_FIT,
  InlineRefFitScope,
  MENU_SURFACE_INSET,
  MenuSurface,
  POPOVER_WIDTH,
  RectFloat,
  Stack,
  TEXT_ELEMENT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  useKeptShown,
} from "@repo/ui";
import {
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useState,
} from "react";
import type {
  ComposerChip,
  ComposerEditorHandle,
  ComposerTrigger,
} from "../description-editor/contract.js";
import { SettingsPageLink } from "../open-settings.js";
import { type BoxWords, useWordsOf } from "./box-words.js";
import { CommandRef, chippedCommands, commandOption } from "./command-ref.js";
import { MENTION_MENU_SIDE, type MentionMenuSide, wordBox } from "./mention-picker.js";
import { opensFile, SkillRef, type SkillWithFile, skillOption } from "./skill-ref.js";

export type SkillSource = () => Promise<SkillsRead>;

export interface ComposerCommands {
  readonly reach: CommandReach;
  readonly onRun: (name: SlashCommand) => void;
}

const GROUP_LABEL = { COMMANDS: "Commands", SKILLS: "Skills" } as const;

const ENTRY_KIND = { COMMAND: "command", SKILL: "skill" } as const;

type Entry =
  | { readonly kind: typeof ENTRY_KIND.COMMAND; readonly name: SlashCommand }
  | { readonly kind: typeof ENTRY_KIND.SKILL; readonly skill: SkillOption };

const SKILL_MENU_NOTE = {
  READING: SKILL_LIST_NOTE.READING,
  NONE: SKILL_LIST_NOTE.NONE,
  noneHint: (page: ReactNode) => (
    <>
      Install one in {page} settings, or add one at {".agents/skills/<name>/SKILL.md"}
    </>
  ),
  NO_MATCH: SKILL_LIST_NOTE.NO_MATCH,
} as const;

const SKILL_MENU_LABEL = "Skills";
const COMMAND_MENU_LABEL = "Commands and skills";

const NO_NAMES: ReadonlySet<string> = new Set();

interface Highlight {
  readonly start: number;
  readonly query: string;
  readonly at: number;
}

export interface SkillPicker {
  readonly menu: ReactNode;
  readonly aria: Readonly<Record<string, string | undefined>>;
  readonly names: ReadonlySet<string>;
  readonly commands: ReadonlySet<string>;
  readonly onTrigger: (trigger: ComposerTrigger | undefined) => void;
  readonly onKey: (event: KeyboardEvent) => boolean;
  readonly chip: (chip: ComposerChip) => ReactNode;
  readonly known: readonly SkillOption[] | undefined;
  readonly unread: boolean;
  readonly ask: () => void;
}

function offered(read: SkillsRead | undefined, trigger: ComposerTrigger | undefined) {
  if (read === undefined || "unread" in read || trigger === undefined) return [];

  return matchingSkills(read.skills, trigger.query);
}

function MenuNote({ read }: { read: SkillsRead | undefined }): React.ReactNode {
  if (read === undefined) return SKILL_MENU_NOTE.READING;

  if ("unread" in read) return read.unread;

  if (read.skills.length > 0) return SKILL_MENU_NOTE.NO_MATCH;

  return (
    <Stack gap={GAP.TIGHT} align={ALIGN.CENTER}>
      <Text as={TEXT_ELEMENT.SPAN} tone={TEXT_TONE.MUTED}>
        {SKILL_MENU_NOTE.NONE}
      </Text>
      <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
        {SKILL_MENU_NOTE.noneHint(<SettingsPageLink page={SETTINGS_VIEW.SKILLS} />)}
      </Text>
    </Stack>
  );
}

function SkillMenu({
  id,
  entries,
  at,
  read,
  onHover,
  onChoose,
}: {
  id: string;
  entries: readonly Entry[];
  at: number;
  read: SkillsRead | undefined;
  onHover: (index: number) => void;
  onChoose: (entry: Entry) => void;
}): React.JSX.Element {
  const commands = entries.flatMap((entry) =>
    entry.kind === ENTRY_KIND.COMMAND ? [commandOption(entry.name)] : [],
  );

  const skills = entries.flatMap((entry) =>
    entry.kind === ENTRY_KIND.SKILL ? [skillOption(entry.skill)] : [],
  );

  const groups =
    commands.length === 0
      ? [{ options: skills }]
      : [
          { label: GROUP_LABEL.COMMANDS, replayUnmasked: true, options: commands },
          ...(skills.length === 0 ? [] : [{ label: GROUP_LABEL.SKILLS, options: skills }]),
        ];

  return (
    <MenuSurface className="skill-menu" inset={MENU_SURFACE_INSET.NONE}>
      <ComboboxList
        id={id}
        label={commands.length === 0 ? SKILL_MENU_LABEL : COMMAND_MENU_LABEL}
        groups={groups}
        active={at}
        onActiveChange={onHover}
        onChoose={(index) => {
          const entry = entries[index];

          if (entry !== undefined) onChoose(entry);
        }}
        note={entries.length === 0 ? <MenuNote read={read} /> : undefined}
      />
    </MenuSurface>
  );
}

function BoxChip({
  name,
  skill,
  onOpen,
}: {
  name: string;
  skill: SkillOption | undefined;
  onOpen: ((skill: SkillWithFile) => void) | undefined;
}): React.JSX.Element {
  const file = skill !== undefined && opensFile(skill) ? skill : undefined;

  return (
    <InlineRefFitScope fit={INLINE_REF_FIT.FLOW}>
      <SkillRef
        name={name}
        skill={skill}
        onOpen={file === undefined || onOpen === undefined ? undefined : () => onOpen(file)}
      />
    </InlineRefFitScope>
  );
}

export function useSkillPicker({
  editor,
  room,
  words,
  source,
  onOpen,
  commands,
  side = MENTION_MENU_SIDE.ABOVE,
}: {
  editor: RefObject<Pick<ComposerEditorHandle, "chooseSkill"> | undefined>;
  room: RefObject<HTMLElement | null>;
  words: BoxWords;
  source: SkillSource | undefined;
  onOpen: ((skill: SkillWithFile) => void) | undefined;
  commands?: ComposerCommands | undefined;
  side?: MentionMenuSide;
}): SkillPicker {
  const listId = useId();
  const [trigger, setTrigger] = useState<ComposerTrigger | undefined>(undefined);

  const [read, setRead] = useState<
    | {
        source: SkillSource;
        read: SkillsRead;
        start: number | undefined;
        asked: number;
        showing: number;
      }
    | undefined
  >();

  const page = useKeptShown();
  const [showing, setShowing] = useState(0);
  useEffect(
    () =>
      page.listen(() => {
        if (page.now()) setShowing((count) => count + 1);
      }),
    [page],
  );

  const [highlight, setHighlight] = useState<Highlight | undefined>(undefined);
  const [closedAt, setClosedAt] = useState<number | undefined>(undefined);
  const [asked, setAsked] = useState(0);
  const ask = useCallback(() => setAsked((count) => count + 1), []);

  const skills = source !== undefined && read?.source === source ? read.read : undefined;

  const leadStart = commands !== undefined && trigger !== undefined ? trigger.start : undefined;

  const leadsWords = useWordsOf(
    words,
    (text) => leadStart !== undefined && text.slice(0, leadStart).trim() === "",
  );

  const leads = leadsWords && commands !== undefined && trigger !== undefined;

  const leading = leads ? matchingCommands(trigger.query, commands.reach) : [];
  const mention = source === undefined && leading.length === 0 ? undefined : trigger;

  if (mention === undefined) {
    if (closedAt !== undefined) setClosedAt(undefined);

    if (read?.start !== undefined) setRead({ ...read, start: undefined });
  }

  const open = mention !== undefined && closedAt !== mention.start;
  const offeredCommands = open ? leading : [];

  const rows: readonly Entry[] = [
    ...offeredCommands.map((name) => ({ kind: ENTRY_KIND.COMMAND, name })),
    ...(open ? offered(skills, mention) : [])
      .filter(
        (skill) =>
          !(leads && isSlashCommand(skill.name) && runsCommand(skill.name, commands.reach)),
      )
      .map((skill) => ({ kind: ENTRY_KIND.SKILL, skill })),
  ];

  const held =
    highlight !== undefined &&
    mention !== undefined &&
    highlight.start === mention.start &&
    highlight.query === mention.query
      ? highlight.at
      : 0;

  const at = Math.min(held, Math.max(rows.length - 1, 0));
  const known = skills !== undefined && "skills" in skills ? skills.skills : undefined;
  const unread = skills !== undefined && "unread" in skills;

  const reach = commands?.reach;

  const chipped = useMemo(
    () => (reach === undefined ? NO_NAMES : chippedCommands(reach)),
    [reach?.model, reach?.session, reach?.goal],
  );

  const names = useMemo(
    () => (known === undefined ? NO_NAMES : new Set(known.map((each) => each.name))),
    [known],
  );

  const namesSkill = useWordsOf(words, holdsSlashWord);
  const wantsSkills = source !== undefined && (asked > 0 || namesSkill);

  const start = open ? mention.start : undefined;

  const settled =
    read !== undefined &&
    read.source === source &&
    read.showing === showing &&
    (start !== undefined ? read.start === start : "skills" in read.read || read.asked === asked);

  useEffect(() => {
    if (source === undefined || (!open && !wantsSkills) || settled) return;
    let live = true;
    source().then((answer) => {
      if (live) setRead({ source, read: answer, start, asked, showing });
    });

    return () => {
      live = false;
    };
  }, [source, open, wantsSkills, settled, start, asked, showing]);

  const choose = (entry: Entry) => {
    if (entry.kind === ENTRY_KIND.SKILL) {
      editor.current?.chooseSkill(entry.skill.name);

      return;
    }

    if (mention !== undefined) setClosedAt(mention.start);
    commands?.onRun(entry.name);
  };

  const onKey = (event: KeyboardEvent): boolean => {
    if (!open) return false;

    if (event.key === "Escape") {
      event.stopPropagation();
      setClosedAt(mention.start);

      return true;
    }

    const row = rows[at];

    if (row === undefined) return false;

    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const step = event.key === "ArrowDown" ? 1 : rows.length - 1;
      setHighlight({ start: mention.start, query: mention.query, at: (at + step) % rows.length });

      return true;
    }

    if ((event.key === "Enter" && !event.shiftKey) || event.key === "Tab") {
      choose(row);

      return true;
    }

    return false;
  };

  const menu = (
    <RectFloat
      open={open}
      anchor={() => (mention === undefined ? undefined : wordBox(mention))}
      side={side}
      width={POPOVER_WIDTH.REGULAR}
      onPressAway={() => {
        if (mention !== undefined) setClosedAt(mention.start);
      }}
      holds={(target) => room.current?.contains(target) === true}
    >
      {!open ? null : (
        <SkillMenu
          id={listId}
          entries={rows}
          at={at}
          read={skills}
          onHover={(index) =>
            setHighlight({ start: mention.start, query: mention.query, at: index })
          }
          onChoose={choose}
        />
      )}
    </RectFloat>
  );

  return {
    menu,
    aria: {
      "aria-autocomplete": "list",
      "aria-expanded": String(open),
      "aria-controls": open ? listId : undefined,
      "aria-activedescendant":
        !open || rows.length === 0 ? undefined : comboboxOptionId(listId, at),
    },
    names,
    commands: chipped,
    onTrigger: setTrigger,
    onKey,
    known,
    unread,
    ask,
    chip: ({ name, command }) =>
      command && isSlashCommand(name) ? (
        <InlineRefFitScope fit={INLINE_REF_FIT.FLOW}>
          <CommandRef name={name} />
        </InlineRefFitScope>
      ) : (
        <BoxChip name={name} skill={known?.find((each) => each.name === name)} onOpen={onOpen} />
      ),
  };
}
