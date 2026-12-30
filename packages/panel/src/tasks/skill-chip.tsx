import { fileMarker, fileMarkers } from "@repo/features/file-marker";
import { clippedMarkdownLine } from "@repo/features/markdown-plain-text";
import type { MessageFileChip } from "@repo/features/message-files";
import {
  holdsSlashWord,
  leadingCommandToken,
  type SkillOption,
  skillTokens,
  type TextRange,
} from "@repo/features/skill-mention";
import { skillWord } from "@repo/features/skill-word";
import { isSlashCommand } from "@repo/features/slash-command";
import { escapeHtml } from "@repo/features/text-escape";
import { afterPaint } from "@repo/ui/after-paint";
import type { MarkdownComponents, MarkdownNodeProps } from "@repo/ui/markdown";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AgentPicturesProvider,
  KeptFileChips,
  useMessagePictureDoor,
  WordFilesOf,
} from "./agent-pictures.js";
import { CommandRef, SENT_COMMAND_NAMES } from "./command-ref.js";
import { markedPictureFiles, WordFilesContext } from "./file-chips.js";
import { QuoteHolder } from "./message-preview-read.js";
import type { SkillSource } from "./skill-picker.js";
import { opensFile, SkillRef, type SkillSubject, type SkillWithFile } from "./skill-ref.js";
import { type TranscriptElement, TranscriptWords } from "./transcript-blocks.js";

interface SkillFileDoors {
  readonly skills: ReadonlyMap<string, SkillOption> | undefined;
  readonly ask: () => void;
  readonly onOpen: (skill: SkillOption) => void;
}

const SKILL_ELEMENT = {
  TAG: "app-skill",
  NAME: "name",
} as const;

const COMMAND_ELEMENT = {
  TAG: "app-command",
  NAME: "name",
} as const;

const FILE_ELEMENT = {
  TAG: "app-file-chip",
  NAME: "name",
} as const;

interface WordChip {
  readonly start: number;
  readonly end: number;
  readonly element: string;
}

const SkillFileContext = createContext<SkillFileDoors | undefined>(undefined);

function useKnownSkills(wanted: boolean): ReadonlyMap<string, SkillOption> | undefined {
  const doors = useContext(SkillFileContext);
  const ask = doors?.ask;
  useEffect(() => {
    if (wanted) ask?.();
  }, [wanted, ask]);

  return doors?.skills;
}

function skillChip(text: string, token: TextRange): WordChip {
  const name = text.slice(token.start + 1, token.end);

  return {
    ...token,
    element: `<${SKILL_ELEMENT.TAG} ${SKILL_ELEMENT.NAME}="${name}">${skillWord(name)}</${SKILL_ELEMENT.TAG}>`,
  };
}

function commandChip(text: string, token: TextRange): WordChip {
  const name = text.slice(token.start + 1, token.end);

  return {
    ...token,
    element: `<${COMMAND_ELEMENT.TAG} ${COMMAND_ELEMENT.NAME}="${name}">${skillWord(name)}</${COMMAND_ELEMENT.TAG}>`,
  };
}

function fileChip(start: number, end: number, name: string): WordChip {
  const written = escapeHtml(name);

  return {
    start,
    end,
    element: `<${FILE_ELEMENT.TAG} ${FILE_ELEMENT.NAME}="${written}">${escapeHtml(fileMarker(name))}</${FILE_ELEMENT.TAG}>`,
  };
}

function withChips(text: string, chips: readonly WordChip[]): string {
  let written = "";
  let at = 0;

  for (const chip of chips) {
    written += `${text.slice(at, chip.start)}${chip.element}`;
    at = chip.end;
  }

  return written + text.slice(at);
}

function SkillElement({ node }: MarkdownNodeProps): ReactNode {
  const doors = useContext(SkillFileContext);
  const name = String(node?.properties[SKILL_ELEMENT.NAME] ?? "");
  const skill = doors?.skills?.get(name);

  if (doors === undefined || skill === undefined) return skillWord(name);
  const onOpen = opensFile(skill) ? () => doors.onOpen(skill) : undefined;

  return <SkillRef name={name} skill={skill} onOpen={onOpen} />;
}

function FileElement({ node }: MarkdownNodeProps): ReactNode {
  const files = useContext(WordFilesContext);
  const name = String(node?.properties[FILE_ELEMENT.NAME] ?? "");

  if (files === undefined || !files.names.has(name)) return fileMarker(name);

  return files.chip(name);
}

function CommandElement({ node }: MarkdownNodeProps): ReactNode {
  const name = String(node?.properties[COMMAND_ELEMENT.NAME] ?? "");

  return isSlashCommand(name) ? <CommandRef name={name} /> : skillWord(name);
}

const CHIP_COMPONENTS: MarkdownComponents = {
  [SKILL_ELEMENT.TAG]: SkillElement,
  [COMMAND_ELEMENT.TAG]: CommandElement,
  [FILE_ELEMENT.TAG]: FileElement,
};

const CHIP_TAGS = {
  [SKILL_ELEMENT.TAG]: [SKILL_ELEMENT.NAME],
  [COMMAND_ELEMENT.TAG]: [COMMAND_ELEMENT.NAME],
  [FILE_ELEMENT.TAG]: [FILE_ELEMENT.NAME],
} as const;

export function SkillFiles({
  source,
  onOpen,
  children,
}: {
  source: SkillSource | undefined;
  onOpen: (skill: SkillWithFile) => void;
  children: ReactNode;
}): React.JSX.Element {
  const latest = useRef(onOpen);
  latest.current = onOpen;

  const [read, setRead] = useState<
    { source: SkillSource; skills: ReadonlyMap<string, SkillOption> } | undefined
  >(undefined);

  const asked = useRef<SkillSource | undefined>(undefined);
  const skills = read !== undefined && read.source === source ? read.skills : undefined;

  const ask = useCallback(() => {
    if (source === undefined || asked.current === source) return;
    asked.current = source;
    afterPaint(() => {
      if (asked.current !== source) return;
      source().then((answer) => {
        if (asked.current !== source) return;

        if ("skills" in answer) {
          setRead({ source, skills: new Map(answer.skills.map((skill) => [skill.name, skill])) });
        } else {
          asked.current = undefined;
        }
      });
    });
  }, [source]);

  const doors = useMemo(
    () => ({
      skills,
      ask,
      onOpen: (skill: SkillOption) => (opensFile(skill) ? latest.current(skill) : undefined),
    }),
    [skills, ask],
  );

  return <SkillFileContext value={doors}>{children}</SkillFileContext>;
}

export function useSkill(name: string | undefined): SkillSubject | undefined {
  const onOpen = useContext(SkillFileContext)?.onOpen;
  const skill = useKnownSkills(name !== undefined && name !== "")?.get(name ?? "");

  if (skill === undefined || onOpen === undefined) return undefined;

  return { skill, onOpen: () => onOpen(skill) };
}

export function useSkillOpener(): ((skill: SkillOption) => void) | undefined {
  return useContext(SkillFileContext)?.onOpen;
}

export function SentWords({
  text,
  asDocument = false,
  line = false,
  autolinks = true,
}: {
  text: string;
  asDocument?: boolean | undefined;
  line?: boolean | undefined;
  autolinks?: boolean | undefined;
}): ReactNode {
  const skills = useKnownSkills(holdsSlashWord(text));
  const files = useContext(WordFilesContext);

  const leading = leadingCommandToken(text, SENT_COMMAND_NAMES);

  const chips = [
    ...(leading === undefined ? [] : [commandChip(text, leading)]),
    ...(skills === undefined ? [] : skillTokens(text, new Set(skills.keys())))
      .filter((token) => token.start !== leading?.start)
      .map((token) => skillChip(text, token)),
    ...fileMarkers(text)
      .filter((marker) => files?.names.has(marker.name) === true)
      .map((marker) => fileChip(marker.start, marker.end, marker.name)),
  ].sort((first, second) => first.start - second.start);

  if (chips.length === 0) {
    return (
      <TranscriptWords
        text={text}
        typed
        asDocument={asDocument}
        line={line}
        autolinks={autolinks}
      />
    );
  }

  const element: TranscriptElement = {
    markdown: withChips(text, chips),
    tags: CHIP_TAGS,
    components: CHIP_COMPONENTS,
  };

  return (
    <TranscriptWords
      text={text}
      element={element}
      typed
      asDocument={asDocument}
      line={line}
      autolinks={autolinks}
    />
  );
}

interface LineFiles<File> {
  readonly words: string;
  readonly files: readonly File[];
}

function lineFiles<File extends { readonly name: string; readonly mediaType: string }>(
  words: string,
  files: readonly File[],
  clip: number | undefined,
): LineFiles<File> {
  const marked = markedPictureFiles(words, files);

  if (clip === undefined) return marked;
  const clipped = clippedMarkdownLine(marked.words, clip);
  const named = new Set(fileMarkers(clipped).map((marker) => marker.name));

  return { words: clipped, files: marked.files.filter((file) => named.has(file.name)) };
}

export function clippedLineFiles<
  File extends { readonly name: string; readonly mediaType: string },
>(words: string, files: readonly File[], clip: number): readonly File[] {
  return lineFiles(words, files, clip).files;
}

export function SentMessageWords({
  agentId,
  messageId,
  itemId,
  files,
  words,
  clip,
}: {
  agentId: string;
  messageId: string | undefined;
  itemId?: string | undefined;
  files: readonly MessageFileChip[];
  words: string;
  clip?: number | undefined;
}): ReactNode {
  const pictures = useMessagePictureDoor(agentId, itemId);

  const shown = useMemo(() => lineFiles(words, files, clip), [words, files, clip]);

  const holder = useMemo(
    () => (messageId === undefined ? undefined : { agentId, messageId }),
    [agentId, messageId],
  );

  return (
    <QuoteHolder value={holder}>
      <AgentPicturesProvider value={pictures}>
        <WordFilesOf files={shown.files} words={shown.words}>
          <SentWords text={shown.words} line={clip !== undefined} />
        </WordFilesOf>
      </AgentPicturesProvider>
    </QuoteHolder>
  );
}

export interface SentMessageBody {
  readonly files: ReactNode;
  readonly words: ReactNode;
}

export function SentMessage({
  files,
  words,
  sending = false,
  children,
}: {
  files: readonly MessageFileChip[];
  words: string;
  sending?: boolean;
  children: (body: SentMessageBody) => ReactNode;
}): ReactNode {
  const marked = useMemo(() => markedPictureFiles(words, files), [words, files]);

  return (
    <WordFilesOf files={marked.files} words={marked.words} sending={sending}>
      {children({
        files: <KeptFileChips files={marked.files} sending={sending} />,
        words: marked.words === "" ? null : <SentWords text={marked.words} />,
      })}
    </WordFilesOf>
  );
}
