import { HELD_WORDS } from "@repo/features/agent-approval-model";
import {
  CUT_PART_WORDS,
  cutPartText,
  thoughtPreview,
  thoughtWords,
  WHOLE_PART,
} from "@repo/features/agent-parts";
import {
  AGENT_TODO_STATUS,
  type AgentTodoStatus,
  type AgentTodos,
} from "@repo/features/agent-wire";
import { descriptionAttachmentOf } from "@repo/features/description-attachment-link";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import { GLYPH_STATE } from "@repo/features/glyph-state";
import {
  INTEGRATION_PROVIDER,
  type IntegrationProvider,
  integrationConnectionOf,
} from "@repo/features/integration-wire";
import {
  GITHUB_DEFAULT_BRANCH,
  GITHUB_PAGE,
  gitHubPageLink,
  LINK_DESTINATION,
  linkOf,
} from "@repo/features/link-grammar";
import {
  chatReactionCard,
  chatReactionEmoji,
  chatReactionWords,
} from "@repo/features/manager-chat-view";
import { mayNameChip } from "@repo/features/mention-link";
import { MESSAGE_PREVIEW_BOUNDS, type MessagePreview } from "@repo/features/message-preview-wire";
import {
  type MessageReactionShown,
  type MessageReactor,
  reactionCountOf,
} from "@repo/features/message-reactions";
import { providerOf } from "@repo/features/model-label";
import type { CatalogModel, ModelChoice } from "@repo/features/models-wire";
import { readReplyButtonLink } from "@repo/features/reply-button-wire";
import { blockSays, TOOL_BLOCK, type ToolBlock } from "@repo/features/tool-call-block";
import {
  callDescription,
  type MachineNotRun,
  machineNotRunLabel,
  NOT_RUN_OUTCOME,
  type SentWords,
  type SlackMessageAuthor,
  type ToolCallView,
  todosCount,
} from "@repo/features/tool-call-model";
import {
  agentCallLine,
  CALL_KIND,
  CALL_WORDS,
  type CallKind,
  type CallLine,
  callLine,
  isAgentCallKind,
  isCommandKind,
  type MadeCallKind,
  madeCallLine,
  moreFiles,
  reactionLine,
  sameFieldsBy,
  sameTurnRow,
  searchToolsLine,
  siteName,
  TURN_ROW,
  type TurnRow,
} from "@repo/features/turn-rows";
import { keyWordsIn } from "@repo/features/workspace-key";
import {
  APP_ICON_STAND_IN,
  Confirmation,
  DISCLOSURE_BODY,
  DISCLOSURE_LOOK,
  DISCLOSURE_SUMMARY,
  Disclosure,
  DisclosureBody,
  DisclosureChevron,
  DisclosureSummary,
  GAP,
  GLYPH_ARRIVAL,
  GLYPH_INK,
  GlyphSlot,
  INLINE_REF_LOOK,
  InlineCitation,
  InlineCode,
  InlineRef,
  type InlineRefLook,
  LAYOUT_ELEMENT,
  LineButton,
  NOTE_LINE_LOOK,
  NoteLine,
  OneLine,
  ProviderMark,
  ReactionChip,
  ReactionRow,
  RollingNumber,
  Stack,
  TEXT_ELEMENT,
  TEXT_LINK_LOOK,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  Tooltip,
  TraceCollapsibleContent,
  TraceLine,
  TextLink as UiTextLink,
  useDisclosurePreviewShown,
  useDisclosureState,
} from "@repo/ui";
import {
  AlarmClockCheckIcon,
  AlarmClockOffIcon,
  AppWindowMacIcon,
  ArchiveIcon,
  ArchiveRestoreIcon,
  CalendarCheckIcon,
  CalendarClockIcon,
  CalendarCogIcon,
  CalendarPlusIcon,
  CalendarXIcon,
  CircleCheckIcon,
  CircleDotDashedIcon,
  CircleIcon,
  CirclePlusIcon,
  CircleStopIcon,
  CornerDownRightIcon,
  CpuIcon,
  FilePenIcon,
  FilePlusIcon,
  FileTextIcon,
  FolderInputIcon,
  FolderMinusIcon,
  FolderPlusIcon,
  GLYPH,
  GlobeIcon,
  HourglassIcon,
  ImageIcon,
  InboxIcon,
  LaptopIcon,
  LayoutListIcon,
  LinkIcon,
  type LucideIcon,
  PencilLineIcon,
  PlayIcon,
  PlugIcon,
  ScrollTextIcon,
  SearchIcon,
  SendIcon,
  SmilePlusIcon,
  TerminalIcon,
  TimerIcon,
  UnlinkIcon,
  WrenchIcon,
} from "@repo/ui/icons";
import { linkFace } from "@repo/ui/link-face";
import {
  MARKDOWN_STEP,
  type MarkdownComponents,
  type MarkdownNodeProps,
  type MarkdownSteps,
  type MarkdownTaskTick,
} from "@repo/ui/markdown";
import { QUOTE_CLASS } from "@repo/ui/quote-face";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { TAB_WORDS } from "@repo/ui/tab-strip-model";
import { TOOL_PART_STATE, type ToolPartState } from "@repo/wire/ui-messages";
import { Predicate } from "effect";
import {
  type ComponentProps,
  type ComponentType,
  createContext,
  Fragment,
  type MouseEvent,
  memo,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  ACTOR_KIND,
  ACTOR_STATE,
  type Actor,
  actorName,
  slackPersonActor,
} from "../actor-model.js";
import { ACTOR_SIZE, ActorGlyph, ActorMark, ActorRef } from "../actor-ref.js";
import { MessageResponse } from "../ai-elements/message.js";
import {
  REASONING_BODY_CLASS,
  REASONING_WORDS_CLASS,
  Reasoning,
  ReasoningContent,
  ReasoningTrigger,
} from "../ai-elements/reasoning.js";
import {
  Tool,
  ToolContent,
  ToolHeader,
  type ToolHeaderProps,
  ToolInput,
  ToolLine,
  ToolOutput,
  ToolStateMark,
  ToolSummary,
  ToolTerminal,
  ToolWords,
} from "../ai-elements/tool.js";
import { useDrawnDark } from "../drawn-dark.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { FIND_DETAIL, FindDetailFolds } from "../find-in-tab.js";
import {
  githubRedress,
  INLINE_PICTURE,
  inlinePictures,
  pictureFor,
  wholeRendering,
} from "../github-html.js";
import { MANAGER_FACE_SIZE, ManagerFace } from "../manager-face/manager-face.js";
import { OUTSIDE_GLYPH_CLASS } from "../picture-block.js";
import { StateGlyph } from "../state-glyph.js";
import { TextLink } from "../text-link.js";
import type { CallRoute } from "./agent-machines.js";
import { agentActor } from "./agent-model.js";
import { KeptAppIcon, useChatPictureDrawer } from "./agent-pictures.js";
import { useDescriptionPictureDrawer } from "./description-pictures.js";
import { useInboxPictureDrawer } from "./inbox-pictures.js";
import {
  INLINE_CODE_TARGET,
  type InlineCodeTarget,
  inlineCodeTarget,
} from "./inline-code-target.js";
import { LinkPreviewCard } from "./link-preview-card.js";
import { agentOf, useListedAgent } from "./listed-agent.js";
import { LoneLinkCard } from "./lone-link-card.js";
import { MachineNotRunNote } from "./machine-not-run.js";
import { fileChip, linkChip, type MentionDoors } from "./mention-chip.js";
import { usePersonDoor, usePreviewPerson } from "./message-author.js";
import { MessageLinkCard, type QuoteAuthor } from "./message-link-card.js";
import { isMessageLink } from "./message-preview-read.js";
import { ModelLabel } from "./model-label.js";
import { OnMachine } from "./on-machine.js";
import { ServerCard } from "./server-card.js";
import { useNamedEmoji } from "./slack-emoji-read.js";
import { SubagentMark } from "./tab-look.js";
import { useMentionDoors } from "./task-mentions-context.js";
import {
  TRANSCRIPT_CODE_AND_TABLE_COMPONENTS,
  TranscriptMarkdownSource,
} from "./transcript-markdown.js";
import { useAgentFace } from "./use-known-names.js";
import { opensAsLink, useOpenLink } from "./use-open-link.js";
import { useKeyTarget } from "./use-task-outside.js";
import type { CutBody } from "./whole-parts.js";
import { WorkingTime } from "./working-time.js";

const INERT_LINK_CLASS =
  "text-link-inert underline decoration-dotted decoration-inert-link decoration-1 underline-offset-[0.24em]";

function TranscriptLink({
  href,
  words,
  children,
}: {
  href: string | undefined;
  words: string;
  children: ReactNode;
}): ReactNode {
  const openLink = useOpenLink();

  if (href === undefined || !opensAsLink(href)) {
    return (
      <Tooltip label={href}>
        <span className={INERT_LINK_CLASS}>{children}</span>
      </Tooltip>
    );
  }

  return (
    <TextLink href={href} words={words} onOpen={openLink}>
      {children}
    </TextLink>
  );
}

function SiteChip({ href }: { href: string }): ReactNode {
  const openLink = useOpenLink();

  return (
    <InlineRef
      look={INLINE_REF_LOOK.PILL}
      glyph={<GLYPH.WEBSITE />}
      label={siteName(href) ?? href}
      hintLabel={href}
      onPress={(event: MouseEvent<HTMLElement>) => {
        event.preventDefault();
        event.stopPropagation();
        openLink(href);
      }}
      linkHref={href}
      leaves
      data-site-chip=""
    />
  );
}

const MENTION_ELEMENT = {
  TAG: "app-mention",
  TARGET: "to",
} as const;

const TASK_KEY_ELEMENT = {
  TAG: "app-task-key",
  KEY: "named",
} as const;

const PICTURE_ELEMENT = {
  TAG: "app-picture",
  ADDRESS: "to",
  WORDS: "words",
  CAPTION: "caption",
} as const;

const LONE_LINK_ELEMENT = {
  TAG: "app-lone-link",
  TARGET: "to",
  WORDS: "words",
} as const;

const MESSAGE_CARD_ELEMENT = {
  TAG: "app-message-card",
  TARGET: "to",
} as const;

const CITATION_ELEMENT = {
  TAG: "app-citation",
  TARGET: "to",
} as const;

const PICTURE_ROW_ELEMENT = {
  TAG: "app-pictures",
  CLASS: "transcript-pictures",
} as const;

const MENTION_TAGS = {
  [MENTION_ELEMENT.TAG]: [MENTION_ELEMENT.TARGET],
  [TASK_KEY_ELEMENT.TAG]: [TASK_KEY_ELEMENT.KEY],
  [PICTURE_ELEMENT.TAG]: [PICTURE_ELEMENT.ADDRESS, PICTURE_ELEMENT.WORDS, PICTURE_ELEMENT.CAPTION],
  [LONE_LINK_ELEMENT.TAG]: [LONE_LINK_ELEMENT.TARGET, LONE_LINK_ELEMENT.WORDS],
  [CITATION_ELEMENT.TAG]: [CITATION_ELEMENT.TARGET],
  [PICTURE_ROW_ELEMENT.TAG]: [],
  [MESSAGE_CARD_ELEMENT.TAG]: [MESSAGE_CARD_ELEMENT.TARGET],
};

interface WordsNode {
  readonly type: string;
  value?: string;
  readonly children?: readonly WordsNode[];
}

interface SourceSpan {
  readonly start: { readonly offset?: number };
  readonly end: { readonly offset?: number };
}

interface MarkdownNode extends WordsNode {
  readonly url?: string;
  readonly alt?: string | null;
  readonly title?: string | null;
  readonly identifier?: string;
  readonly position?: SourceSpan;
  children?: readonly MarkdownNode[];
  data?: { hName?: string; hProperties?: Record<string, string> };
}

function wordsOf(node: WordsNode): string {
  if (node.type === "text") return node.value ?? "";

  return (node.children ?? []).map((child) => wordsOf(child)).join("");
}

function linkTargetOf(
  node: MarkdownNode,
  definitions: ReadonlyMap<string, MarkdownNode>,
): string | undefined {
  if (node.type === "link") return node.url;

  return node.type === "linkReference" && node.identifier !== undefined
    ? definitions.get(node.identifier)?.url
    : undefined;
}

function markMentions(node: MarkdownNode, definitions: ReadonlyMap<string, MarkdownNode>): void {
  const target = linkTargetOf(node, definitions);

  if (target !== undefined && (mayNameChip(target) || readReplyButtonLink(target) !== undefined)) {
    node.data = {
      hName: MENTION_ELEMENT.TAG,
      hProperties: { [MENTION_ELEMENT.TARGET]: target },
    };

    return;
  }

  for (const child of node.children ?? []) markMentions(child, definitions);
}

function definitionsIn(
  node: MarkdownNode,
  found: Map<string, MarkdownNode> = new Map(),
): Map<string, MarkdownNode> {
  if (node.type === "definition" && node.identifier !== undefined && node.url !== undefined) {
    if (!found.has(node.identifier)) found.set(node.identifier, node);
  }

  for (const child of node.children ?? []) definitionsIn(child, found);

  return found;
}

function markPictures(node: MarkdownNode, definitions: ReadonlyMap<string, MarkdownNode>): void {
  const source =
    node.type === "image"
      ? node
      : node.type === "imageReference" && node.identifier !== undefined
        ? definitions.get(node.identifier)
        : undefined;

  if (node.type === "image" || node.type === "imageReference") {
    node.data = {
      hName: PICTURE_ELEMENT.TAG,
      hProperties: {
        [PICTURE_ELEMENT.ADDRESS]: source?.url ?? "",
        [PICTURE_ELEMENT.WORDS]: node.alt ?? "",
        [PICTURE_ELEMENT.CAPTION]: source?.title ?? "",
      },
    };

    return;
  }

  for (const child of node.children ?? []) markPictures(child, definitions);
}

function blank(node: MarkdownNode): boolean {
  return node.type === "break" || (node.type === "text" && (node.value ?? "").trim() === "");
}

function isPicture(node: MarkdownNode): boolean {
  return node.type === "image" || node.type === "imageReference";
}

function markPictureRows(node: MarkdownNode): void {
  const said = (node.children ?? []).filter((child) => !blank(child));

  if (node.type === "paragraph" && said.length > 0 && said.every(isPicture)) {
    node.data = { hName: PICTURE_ROW_ELEMENT.TAG };
    node.children = said;

    return;
  }

  for (const child of node.children ?? []) markPictureRows(child);
}

function markLoneLinks(tree: MarkdownNode, definitions: ReadonlyMap<string, MarkdownNode>): void {
  for (const paragraph of tree.children ?? []) {
    const said = (paragraph.children ?? []).filter((child) => !blank(child));
    const [link] = said;

    if (paragraph.type !== "paragraph" || said.length !== 1 || link === undefined) continue;

    const target = linkTargetOf(link, definitions);

    if (target === undefined) continue;
    paragraph.data = {
      hName: LONE_LINK_ELEMENT.TAG,
      hProperties: { [LONE_LINK_ELEMENT.TARGET]: target, [LONE_LINK_ELEMENT.WORDS]: wordsOf(link) },
    };
  }
}

const KEY_NODE = "taskKey";

const KEYLESS_NODES: ReadonlySet<string> = new Set([
  "code",
  "inlineCode",
  "link",
  "linkReference",
  "definition",
  "image",
  "imageReference",
  "html",
  KEY_NODE,
]);

function keyedRun(text: MarkdownNode): MarkdownNode[] {
  const value = text.value ?? "";
  const spans = keyWordsIn(value);

  if (spans.length === 0) return [text];
  const run: MarkdownNode[] = [];
  let from = 0;

  for (const span of spans) {
    if (span.start > from) run.push({ type: "text", value: value.slice(from, span.start) });
    run.push({
      type: KEY_NODE,
      data: { hName: TASK_KEY_ELEMENT.TAG, hProperties: { [TASK_KEY_ELEMENT.KEY]: span.key } },
      children: [{ type: "text", value: span.key }],
    });
    from = span.end;
  }

  if (from < value.length) run.push({ type: "text", value: value.slice(from) });

  return run;
}

function markTaskKeys(node: MarkdownNode): void {
  if (node.children === undefined || KEYLESS_NODES.has(node.type)) return;
  node.children = node.children.flatMap((child) => {
    if (child.type === "text") return keyedRun(child);
    markTaskKeys(child);

    return [child];
  });
}

function spansAlike(first: SourceSpan | undefined, second: SourceSpan | undefined): boolean {
  return first?.start.offset === second?.start.offset && first?.end.offset === second?.end.offset;
}

function isAutolink(node: MarkdownNode): boolean {
  const words = node.children?.length === 1 ? node.children[0] : undefined;

  return (
    node.type === "link" && words?.type === "text" && spansAlike(node.position, words.position)
  );
}

function unlinkAddresses(node: MarkdownNode): void {
  if (node.children === undefined) return;
  node.children = node.children.flatMap((child) =>
    isAutolink(child) ? (child.children ?? []) : [child],
  );

  for (const child of node.children) unlinkAddresses(child);
}

function unlinkAddressesStep(): (tree: MarkdownNode) => void {
  return unlinkAddresses;
}

function markTaskKeysStep(): (tree: MarkdownNode) => void {
  return markTaskKeys;
}

interface MessageLinkNode {
  readonly node: MarkdownNode;
  readonly target: string;
}

function messageLinksIn(
  node: MarkdownNode,
  definitions: ReadonlyMap<string, MarkdownNode>,
): readonly MessageLinkNode[] {
  const target = linkTargetOf(node, definitions);

  if (target !== undefined) return isMessageLink(target) ? [{ node, target }] : [];

  return (node.children ?? []).flatMap((child) => messageLinksIn(child, definitions));
}

function messageCard(target: string, link: readonly MarkdownNode[] = []): MarkdownNode {
  return {
    type: "paragraph",
    children: link,
    data: {
      hName: MESSAGE_CARD_ELEMENT.TAG,
      hProperties: { [MESSAGE_CARD_ELEMENT.TARGET]: target },
    },
  };
}

const MESSAGE_CARD_CONTAINERS: ReadonlySet<string> = new Set(["list", "listItem", "blockquote"]);

const RAW_MESSAGE_ELEMENT = new RegExp(`<\\/?${MESSAGE_CARD_ELEMENT.TAG}\\b`, "i");

interface CardBudget {
  left: number;
}

function withoutRawMessageElements(node: MarkdownNode): void {
  if (node.children === undefined) return;
  node.children = node.children.filter(
    (child) => !(child.type === "html" && RAW_MESSAGE_ELEMENT.test(child.value ?? "")),
  );

  for (const child of node.children) withoutRawMessageElements(child);
}

interface ParagraphLine {
  readonly before: MarkdownNode | undefined;
  readonly nodes: MarkdownNode[];
}

function linesOf(paragraph: MarkdownNode): readonly ParagraphLine[] {
  let line: ParagraphLine = { before: undefined, nodes: [] };
  const lines = [line];

  const startLine = (before: MarkdownNode) => {
    line = { before, nodes: [] };
    lines.push(line);
  };

  for (const child of paragraph.children ?? []) {
    if (child.type === "break") {
      startLine(child);
    } else if (child.type === "text") {
      for (const [index, value] of (child.value ?? "").split("\n").entries()) {
        if (index > 0) startLine({ type: "text", value: "\n" });
        line.nodes.push({ type: "text", value });
      }
    } else {
      line.nodes.push(child);
    }
  }

  return lines;
}

function loneMessageTarget(
  { nodes }: ParagraphLine,
  definitions: ReadonlyMap<string, MarkdownNode>,
): string | undefined {
  const said = nodes.filter((node) => !blank(node));
  const [only] = said;

  if (only === undefined || said.length !== 1) return undefined;
  const [link] = messageLinksIn(only, definitions);

  return link?.node === only ? link.target : undefined;
}

function paragraphCarded(
  block: MarkdownNode,
  definitions: ReadonlyMap<string, MarkdownNode>,
  budget: CardBudget,
): readonly MarkdownNode[] {
  const found = messageLinksIn(block, definitions);
  const targets = new Set([...new Set(found.map((link) => link.target))].slice(0, budget.left));
  budget.left -= targets.size;

  const lines = linesOf(block).map((line) => ({
    ...line,
    lone: loneMessageTarget(line, definitions),
  }));

  const lone = new Set(lines.map((line) => line.lone));

  const withCards = (words: MarkdownNode): readonly MarkdownNode[] => [
    words,
    ...messageLinksIn(words, definitions).flatMap(({ target }) =>
      !lone.has(target) && targets.delete(target) ? [messageCard(target)] : [],
    ),
  ];

  if (!lines.some((line) => line.lone !== undefined && targets.has(line.lone))) {
    return withCards(block);
  }

  const blocks: MarkdownNode[] = [];
  let prose: MarkdownNode[] = [];

  const endProse = () => {
    if (!prose.every(blank)) blocks.push(...withCards({ type: "paragraph", children: prose }));
    prose = [];
  };

  for (const line of lines) {
    if (line.lone !== undefined && targets.delete(line.lone)) {
      endProse();
      blocks.push(messageCard(line.lone, line.nodes));
    } else {
      if (line.before !== undefined && prose.length > 0) prose.push(line.before);
      prose.push(...line.nodes);
    }
  }

  endProse();

  return blocks;
}

function cardsIn(
  parent: MarkdownNode,
  definitions: ReadonlyMap<string, MarkdownNode>,
  budget: CardBudget,
): void {
  parent.children = (parent.children ?? []).flatMap((block) => {
    if (budget.left === 0) return [block];

    if (MESSAGE_CARD_CONTAINERS.has(block.type)) {
      cardsIn(block, definitions, budget);

      return [block];
    }

    return block.type === "paragraph" ? paragraphCarded(block, definitions, budget) : [block];
  });
}

function markMessageCards(
  tree: MarkdownNode,
  definitions: ReadonlyMap<string, MarkdownNode>,
): void {
  withoutRawMessageElements(tree);
  cardsIn(tree, definitions, { left: MESSAGE_PREVIEW_BOUNDS.MAX_CARDS });
}

function markLinks(tree: MarkdownNode): void {
  const definitions = definitionsIn(tree);
  markMentions(tree, definitions);
  markPictures(tree, definitions);
  markMessageCards(tree, definitions);
}

function markDocument(tree: MarkdownNode): void {
  const definitions = definitionsIn(tree);
  markMentions(tree, definitions);
  markPictures(tree, definitions);
  markPictureRows(tree);
  markLoneLinks(tree, definitions);
  markMessageCards(tree, definitions);
}

function markCitations(parent: MarkdownNode, definitions: ReadonlyMap<string, MarkdownNode>): void {
  for (const [at, node] of (parent.children ?? []).entries()) {
    markCitations(node, definitions);
    const target = linkTargetOf(node, definitions);
    const site = target === undefined ? undefined : siteName(target);
    const words = wordsOf(node);

    if (target === undefined || site === undefined || words === "" || node.data !== undefined) {
      continue;
    }

    const before = parent.children?.[at - 1];
    const after = parent.children?.[at + 1];

    const bracketed =
      before?.type === "text" &&
      after?.type === "text" &&
      before.value?.endsWith("(") === true &&
      after.value?.startsWith(")") === true;

    const named = !isAutolink(node) && words.toLowerCase().replace(/^www\./u, "") === site;

    if (!named && (!bracketed || linkFace(target, words).bare)) continue;

    node.data = {
      hName: CITATION_ELEMENT.TAG,
      hProperties: { [CITATION_ELEMENT.TARGET]: target },
    };

    if (bracketed) {
      before.value = before.value?.slice(0, -1) ?? "";
      after.value = after.value?.slice(1) ?? "";
    }
  }
}

function markCitationsStep(): (tree: MarkdownNode) => void {
  return (tree) => markCitations(tree, definitionsIn(tree));
}

const UNNAMED_PICTURE = "Picture";

function PictureElement({ node }: MarkdownNodeProps): ReactNode {
  const descriptionPicture = useDescriptionPictureDrawer();
  const inboxPicture = useInboxPictureDrawer();
  const chatPicture = useChatPictureDrawer();
  const address = String(node?.properties[PICTURE_ELEMENT.ADDRESS] ?? "");
  const said = String(node?.properties[PICTURE_ELEMENT.WORDS] ?? "");
  const caption = String(node?.properties[PICTURE_ELEMENT.CAPTION] ?? "");

  if (descriptionPicture !== undefined && descriptionAttachmentOf(address) !== undefined) {
    return descriptionPicture(address, said, caption === "" ? undefined : caption);
  }

  const itemPicture =
    chatPicture?.(address) ?? inboxPicture?.(address, said, caption === "" ? undefined : caption);

  if (itemPicture !== undefined) return itemPicture;
  const words = said === "" ? UNNAMED_PICTURE : said;

  return (
    <TranscriptLink href={address === "" ? undefined : address} words={words}>
      <ImageIcon className={OUTSIDE_GLYPH_CLASS} aria-hidden="true" />
      {words}
    </TranscriptLink>
  );
}

function markLinksStep(): (tree: MarkdownNode) => void {
  return markLinks;
}

function markDocumentStep(): (tree: MarkdownNode) => void {
  return markDocument;
}

function markPictureRowsStep(): (tree: MarkdownNode) => void {
  return markPictureRows;
}

function remarkPluginsFor(
  typed: boolean,
  asDocument: boolean,
  autolinks: boolean,
  pictureRows: boolean,
  citations: boolean,
): MarkdownSteps {
  return [
    MARKDOWN_STEP.TRANSCRIPT_REMARK,
    ...(typed ? [MARKDOWN_STEP.LINE_BREAKS] : []),
    markTaskKeysStep,
    ...(autolinks ? [] : [unlinkAddressesStep]),
    asDocument ? markDocumentStep : markLinksStep,
    ...(pictureRows && !asDocument ? [markPictureRowsStep] : []),
    ...(citations ? [markCitationsStep] : []),
  ];
}

function MentionElement({
  node,
  children,
}: MarkdownNodeProps & { children?: ReactNode }): ReactNode {
  const doors = useMentionDoors();
  const target = String(node?.properties[MENTION_ELEMENT.TARGET] ?? "");
  const words = node === undefined ? "" : wordsOf(node);
  const button = readReplyButtonLink(target);

  if (button !== undefined) {
    return (
      <TranscriptLink
        href={linkOf({ kind: LINK_DESTINATION.AGENT, agentId: button.agentId }, button.workspace)}
        words={words}
      >
        {children}
      </TranscriptLink>
    );
  }

  const chip = node === undefined ? undefined : linkChip(target, words, doors);

  return (
    chip ?? (
      <TranscriptLink href={target} words={words}>
        {children}
      </TranscriptLink>
    )
  );
}

function CitationElement({
  node,
  children,
}: MarkdownNodeProps & { children?: ReactNode }): ReactNode {
  const openLink = useOpenLink();
  const href = String(node?.properties[CITATION_ELEMENT.TARGET] ?? "");

  if (!opensAsLink(href)) {
    return (
      <TranscriptLink href={href} words={node === undefined ? "" : wordsOf(node)}>
        {children}
      </TranscriptLink>
    );
  }

  return (
    <InlineCitation
      href={href}
      card={<LinkPreviewCard href={href} />}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        openLink(href);
      }}
    >
      {children}
    </InlineCitation>
  );
}

function TaskKeyElement({
  node,
  children,
}: MarkdownNodeProps & { children?: ReactNode }): ReactNode {
  const doors = useMentionDoors();
  const key = String(node?.properties[TASK_KEY_ELEMENT.KEY] ?? "");
  const target = useKeyTarget(key);

  return (target === undefined ? undefined : linkChip(target, key, doors)) ?? children;
}

function LoneLinkElement({
  node,
  children,
}: MarkdownNodeProps & { children?: ReactNode }): ReactNode {
  const target = String(node?.properties[LONE_LINK_ELEMENT.TARGET] ?? "");
  const words = String(node?.properties[LONE_LINK_ELEMENT.WORDS] ?? "");

  return <LoneLinkCard target={target} words={words} fallback={<p>{children}</p>} />;
}

export function AgentFace({ agentId, name }: { agentId: string; name: string }): React.JSX.Element {
  const face = useAgentFace(agentId);

  if (face !== undefined) return <ManagerFace face={face} size={MANAGER_FACE_SIZE.MESSAGE} />;

  return (
    <ActorMark
      actor={{
        kind: ACTOR_KIND.AGENT,
        agentId,
        name,
        provider: undefined,
        state: ACTOR_STATE.REST,
      }}
      size={ACTOR_SIZE.CARD}
    />
  );
}

function authorFace(agentId: string, preview: MessagePreview): ReactNode {
  return <AgentFace agentId={agentId} name={preview.authorName} />;
}

function useQuoteAuthor(preview: MessagePreview | undefined): QuoteAuthor {
  const person = usePreviewPerson(preview);
  const open = usePersonDoor(person);

  return {
    face:
      person === undefined ? undefined : (
        <ActorRef actor={person} size={ACTOR_SIZE.CARD} faceOnly />
      ),
    open,
  };
}

const InsideMessageCard = createContext(false);

function insideQuote(words: ReactNode): ReactNode {
  return <InsideMessageCard value={true}>{words}</InsideMessageCard>;
}

function quotedWords(text: string): ReactNode {
  return insideQuote(<TranscriptWords text={text} />);
}

function MessageCardElement({
  node,
  children,
}: MarkdownNodeProps & { children?: ReactNode }): ReactNode {
  const inside = useContext(InsideMessageCard);
  const doors = useMentionDoors();
  const target = String(node?.properties[MESSAGE_CARD_ELEMENT.TARGET] ?? "");

  const chip = node === undefined || node.children.length === 0 ? null : <p>{children}</p>;

  if (inside) return chip;

  return (
    <MessageLinkCard
      target={target}
      fallback={chip}
      drawing={{
        face: authorFace,
        useAuthor: useQuoteAuthor,
        chip: (href, label) => linkChip(href, label, doors) ?? label,
        words: quotedWords,
        inside: insideQuote,
      }}
    />
  );
}

function PictureRowElement({ children }: MarkdownNodeProps & { children?: ReactNode }): ReactNode {
  return (
    <div
      className={`${PICTURE_ROW_ELEMENT.CLASS} my-block-gap grid max-w-picture-pair grid-cols-picture-row items-start gap-block-gap`}
    >
      {children}
    </div>
  );
}

function fileAddress(repository: string, path: string, line: number | undefined): string {
  const file = { kind: GITHUB_PAGE.FILE, repository, ref: GITHUB_DEFAULT_BRANCH, path } as const;

  return gitHubPageLink(
    line === undefined ? file : { ...file, lines: { startLine: line, endLine: line } },
  );
}

function InlineFileCode({
  target,
  children,
}: {
  target: Extract<InlineCodeTarget, { kind: typeof INLINE_CODE_TARGET.FILE }>;
  children: ReactNode;
}): ReactNode {
  const { onOpenFile, place } = useMentionDoors();
  const { repository } = place;

  if (onOpenFile === undefined || repository === null) return children;
  const { path, line } = target;

  return (
    <UiTextLink
      href={fileAddress(repository, path, line)}
      look={TEXT_LINK_LOOK.CODE}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onOpenFile(path, line === undefined ? undefined : { startLine: line, endLine: line });
      }}
    >
      {children}
    </UiTextLink>
  );
}

function InlineWebCode({ href, children }: { href: string; children: ReactNode }): ReactNode {
  const openLink = useOpenLink();

  return (
    <TextLink href={href} words={undefined} onOpen={openLink} look={TEXT_LINK_LOOK.CODE}>
      {children}
    </TextLink>
  );
}

function TranscriptInlineCode({
  children,
  node,
}: ComponentProps<"code"> & MarkdownNodeProps): ReactNode {
  const words = node === undefined ? "" : wordsOf(node);
  const { repository } = useMentionDoors().place;
  const target = useMemo(() => inlineCodeTarget(words, repository), [words, repository]);
  const code = <InlineCode>{children}</InlineCode>;

  if (target === undefined) return code;

  return target.kind === INLINE_CODE_TARGET.FILE ? (
    <InlineFileCode target={target}>{code}</InlineFileCode>
  ) : (
    <InlineWebCode href={target.href}>{code}</InlineWebCode>
  );
}

const TRANSCRIPT_COMPONENTS: MarkdownComponents = {
  ...TRANSCRIPT_CODE_AND_TABLE_COMPONENTS,
  inlineCode: TranscriptInlineCode,
  a: ({ href, children, node }) => (
    <TranscriptLink href={href} words={node === undefined ? "" : wordsOf(node)}>
      {children}
    </TranscriptLink>
  ),
  [MENTION_ELEMENT.TAG]: MentionElement,
  [TASK_KEY_ELEMENT.TAG]: TaskKeyElement,
  [PICTURE_ELEMENT.TAG]: PictureElement,
  [LONE_LINK_ELEMENT.TAG]: LoneLinkElement,
  [CITATION_ELEMENT.TAG]: CitationElement,
  [PICTURE_ROW_ELEMENT.TAG]: PictureRowElement,
  [MESSAGE_CARD_ELEMENT.TAG]: MessageCardElement,
  img: () => null,
};

export type GitHubPictureDrawer = (
  src: string,
  alt: string,
  inline: boolean,
  written: GitHubPictureWritten,
) => ReactNode | undefined;

const WRITTEN_ALIGN = {
  middle: "-webkit-baseline-middle",
  center: "-webkit-baseline-middle",
  absmiddle: "middle",
  abscenter: "middle",
  top: "top",
  texttop: "text-top",
  bottom: "baseline",
  baseline: "baseline",
  absbottom: "bottom",
} as const;

type WrittenAlign = (typeof WRITTEN_ALIGN)[keyof typeof WRITTEN_ALIGN];

const ALIGN_BY_WORD: ReadonlyMap<string, WrittenAlign> = new Map(Object.entries(WRITTEN_ALIGN));

export interface GitHubPictureWritten {
  readonly width: number | undefined;
  readonly height: number | undefined;
  readonly align: WrittenAlign | undefined;
}

function pixelsOf(value: string | number | undefined): number | undefined {
  const pixels = Predicate.isNumber(value) ? value : Number(value);

  return Number.isFinite(pixels) && pixels > 0 ? pixels : undefined;
}

function alignOf(word: string): WrittenAlign | undefined {
  return ALIGN_BY_WORD.get(word.toLowerCase());
}

const InsideGitHubLink = createContext(false);

function GitHubImage({
  src,
  alt,
  inWords,
  written,
  picture,
}: {
  src: string;
  alt: string;
  inWords: boolean;
  written: GitHubPictureWritten;
  picture: GitHubPictureDrawer;
}): ReactNode {
  const linked = useContext(InsideGitHubLink);
  const shown = pictureFor(src, useDrawnDark());

  if (shown === undefined) return null;

  return (
    picture(shown, alt, inWords || linked, written) ?? <GitHubPictureLink src={shown} alt={alt} />
  );
}

export function GitHubPictureLink({ src, alt }: { src: string; alt: string }): ReactNode {
  const words = alt === "" ? UNNAMED_PICTURE : alt;

  return (
    <TranscriptLink href={src === "" ? undefined : src} words={words}>
      <ImageIcon className={OUTSIDE_GLYPH_CLASS} aria-hidden="true" />
      {words}
    </TranscriptLink>
  );
}

const GITHUB_REHYPE_PLUGINS: MarkdownSteps = [
  MARKDOWN_STEP.HTML_PARSE,
  githubRedress,
  MARKDOWN_STEP.HTML_SANITIZE,
  inlinePictures,
  MARKDOWN_STEP.HTML_HARDEN,
];

const GITHUB_REMARK_PLUGINS = [wholeRendering];

export type GitHubSource = { readonly html: string } | { readonly markdown: string };

export function GitHubWords({
  source,
  picture,
  taskTick,
}: {
  source: GitHubSource;
  picture: GitHubPictureDrawer;
  taskTick?: MarkdownTaskTick | undefined;
}): ReactNode {
  const components = useMemo<MarkdownComponents>(
    () => ({
      ...TRANSCRIPT_COMPONENTS,
      a: ({ href, children, node }) => (
        <InsideGitHubLink value={true}>
          <TranscriptLink href={href} words={node === undefined ? "" : wordsOf(node)}>
            {children}
          </TranscriptLink>
        </InsideGitHubLink>
      ),
      img: ({ src, alt, width, height, node }) => (
        <GitHubImage
          src={String(src ?? "")}
          alt={String(alt ?? "")}
          inWords={node?.properties[INLINE_PICTURE] === true}
          written={{
            width: pixelsOf(width),
            height: pixelsOf(height),
            align: alignOf(String(node?.properties.align ?? "")),
          }}
          picture={picture}
        />
      ),
    }),
    [picture],
  );

  return (
    <MessageResponse
      words={"html" in source ? source.html : source.markdown}
      components={components}
      remarkPlugins={"html" in source ? GITHUB_REMARK_PLUGINS : undefined}
      rehypePlugins={GITHUB_REHYPE_PLUGINS}
      normalizeHtmlIndentation={false}
      taskTick={taskTick}
    />
  );
}

export interface TranscriptElement {
  readonly markdown: string;
  readonly tags: Readonly<Record<string, readonly string[]>>;
  readonly components: MarkdownComponents;
}

function useElementDraw(element: TranscriptElement | undefined): {
  components: MarkdownComponents;
  allowedTags: Record<string, string[]>;
  literal: string[] | undefined;
} {
  const extra = element?.components;
  const tags = element?.tags;

  return useMemo(
    () =>
      extra === undefined || tags === undefined
        ? { components: TRANSCRIPT_COMPONENTS, allowedTags: MENTION_TAGS, literal: undefined }
        : {
            components: { ...TRANSCRIPT_COMPONENTS, ...extra },
            allowedTags: {
              ...MENTION_TAGS,
              ...Object.fromEntries(Object.entries(tags).map(([tag, names]) => [tag, [...names]])),
            },
            literal: Object.keys(tags),
          },
    [extra, tags],
  );
}

function toolMarkdown(text: string): ReactNode {
  return <TranscriptWords text={text} />;
}

export function TranscriptWords({
  text,
  element,
  typed = false,
  asDocument = false,
  streaming = false,
  line = false,
  autolinks = true,
  pictureRows = false,
  citations = false,
}: {
  text: string;
  element?: TranscriptElement | undefined;
  typed?: boolean | undefined;
  asDocument?: boolean | undefined;
  streaming?: boolean | undefined;
  line?: boolean | undefined;
  autolinks?: boolean | undefined;
  pictureRows?: boolean | undefined;
  citations?: boolean | undefined;
}): ReactNode {
  const remarkPlugins = useMemo(
    () => remarkPluginsFor(typed, asDocument, autolinks, pictureRows, citations),
    [typed, asDocument, autolinks, pictureRows, citations],
  );

  const { components, allowedTags, literal } = useElementDraw(element);

  return (
    <TranscriptMarkdownSource markdown={text}>
      <MessageResponse
        words={element === undefined ? text : element.markdown}
        streaming={streaming}
        line={line}
        components={components}
        remarkPlugins={remarkPlugins}
        allowedTags={allowedTags}
        literalTagContent={literal}
      />
    </TranscriptMarkdownSource>
  );
}

export function TranscriptReasoning({
  text,
  cut,
}: {
  text: string;
  cut?: CutBody | undefined;
}): ReactNode {
  const shown = cut === undefined ? text : cut.head;

  return (
    <Reasoning>
      <ReasoningTrigger preview={thoughtPreview(shown)} />
      {cut === undefined ? (
        <ReasoningContent text={thoughtWords(text)} />
      ) : (
        <TraceCollapsibleContent className={REASONING_BODY_CLASS}>
          <CutWords cut={cut} waiting={CUT_PART_WORDS.THOUGHT}>
            <p className={REASONING_WORDS_CLASS}>{cutPartText(cut)}</p>
          </CutWords>
        </TraceCollapsibleContent>
      )}
    </Reasoning>
  );
}

function CutWords({
  cut,
  waiting,
  children,
}: {
  cut: CutBody;
  waiting: string;
  children: ReactNode;
}): ReactNode {
  const { open } = useDisclosureState();
  const { onOpen } = cut;
  useEffect(() => {
    if (open) onOpen();
  }, [open, onOpen]);

  if (cut.state === WHOLE_PART.FAILED) return children;

  return (
    <p data-part-reading="">
      <span className="text-muted-foreground">{waiting}</span>
    </p>
  );
}

const CALL_ICON = {
  [CALL_KIND.COMMAND]: TerminalIcon,
  [CALL_KIND.MACHINE_COMMAND]: LaptopIcon,
  [CALL_KIND.BROWSER]: AppWindowMacIcon,
  [CALL_KIND.COMPUTER]: () => <GLYPH.COMPUTER_USE />,
  [CALL_KIND.READ_FILE]: FileTextIcon,
  [CALL_KIND.WRITE_FILE]: FilePenIcon,
  [CALL_KIND.EDIT]: FilePenIcon,
  [CALL_KIND.SEARCH]: SearchIcon,
  [CALL_KIND.WEB_SEARCH]: SearchIcon,
  [CALL_KIND.WEB_PAGE]: GlobeIcon,
  [CALL_KIND.LOAD_SKILL]: () => <EntityGlyph kind={ENTITY_KIND.SKILL} />,
  [CALL_KIND.LOOK_AT_PICTURE]: ImageIcon,
  [CALL_KIND.LOOK_AT_THREAD_PICTURE]: ImageIcon,
  [CALL_KIND.READ_DESCRIPTION_PDF]: FileTextIcon,
  [CALL_KIND.EDIT_DESCRIPTION]: FilePenIcon,
  [CALL_KIND.TODOS]: () => <GLYPH.TODOS />,
  [CALL_KIND.INBOX_POST]: InboxIcon,
  [CALL_KIND.INBOX_CLOSE]: InboxIcon,
  [CALL_KIND.INBOX_READ]: InboxIcon,
  [CALL_KIND.INBOX_THREAD_READ]: InboxIcon,
  [CALL_KIND.INBOX_REPLY]: InboxIcon,
  [CALL_KIND.INBOX_WITHDRAW]: InboxIcon,
  [CALL_KIND.WORKER]: () => <EntityGlyph kind={ENTITY_KIND.WORKER} />,
  [CALL_KIND.WORKER_WAIT]: HourglassIcon,
  [CALL_KIND.WORKER_CANCEL]: CircleStopIcon,
  [CALL_KIND.WORKER_MESSAGE]: SendIcon,
  [CALL_KIND.STOP_BACKGROUND]: CircleStopIcon,
  [CALL_KIND.LIST_AGENTS]: LayoutListIcon,
  [CALL_KIND.READ_AGENT]: ScrollTextIcon,
  [CALL_KIND.MESSAGE_AGENT]: SendIcon,
  [CALL_KIND.SLACK_MESSAGE]: SendIcon,
  [CALL_KIND.SLACK_CHANNELS]: LayoutListIcon,
  [CALL_KIND.WORKSPACE_MEMBERS]: LayoutListIcon,
  [CALL_KIND.SLACK_READ]: ScrollTextIcon,
  [CALL_KIND.SLACK_REACT]: SmilePlusIcon,
  [CALL_KIND.DISCORD_CHANNELS]: LayoutListIcon,
  [CALL_KIND.DISCORD_READ]: ScrollTextIcon,
  [CALL_KIND.MCP_SERVER_DRAFT]: PlugIcon,
  [CALL_KIND.SEND_FEEDBACK]: SendIcon,
  [CALL_KIND.START_AGENT]: PlayIcon,
  [CALL_KIND.ADD_SUGGESTION]: CornerDownRightIcon,
  [CALL_KIND.ARCHIVE_AGENT]: ArchiveIcon,
  [CALL_KIND.UNARCHIVE_AGENT]: ArchiveRestoreIcon,
  [CALL_KIND.LIST_MODELS]: CpuIcon,
  [CALL_KIND.LIST_MACHINES]: LaptopIcon,
  [CALL_KIND.STOP_AGENT]: CircleStopIcon,
  [CALL_KIND.LIST_PORTS]: PlugIcon,
  [CALL_KIND.SHARE_PORT]: LinkIcon,
  [CALL_KIND.UNSHARE_PORT]: UnlinkIcon,
  [CALL_KIND.READ_SANDBOX_SETUP]: ScrollTextIcon,
  [CALL_KIND.EDIT_SANDBOX_SETUP]: PencilLineIcon,
  [CALL_KIND.EDIT_RUN_ACTION]: PencilLineIcon,
  [CALL_KIND.UPDATE_AGENT]: PencilLineIcon,
  [CALL_KIND.READ_TASK]: FileTextIcon,
  [CALL_KIND.CREATE_SECTION]: FolderPlusIcon,
  [CALL_KIND.DELETE_SECTION]: FolderMinusIcon,
  [CALL_KIND.LIST_AUTOMATIONS]: CalendarClockIcon,
  [CALL_KIND.CREATE_AUTOMATION]: CalendarPlusIcon,
  [CALL_KIND.UPDATE_AUTOMATION]: CalendarCogIcon,
  [CALL_KIND.DELETE_AUTOMATION]: CalendarXIcon,
  [CALL_KIND.RUN_AUTOMATION]: CalendarCheckIcon,
  [CALL_KIND.MOVE_TASK]: FolderInputIcon,
  [CALL_KIND.UPDATE_TASK]: FilePenIcon,
  [CALL_KIND.LIST_ISSUES]: () => <GLYPH.ISSUE />,
  [CALL_KIND.READ_ISSUE]: () => <GLYPH.ISSUE />,
  [CALL_KIND.CREATE_ISSUE]: CirclePlusIcon,
  [CALL_KIND.UPDATE_ISSUE]: FilePenIcon,
  [CALL_KIND.CREATE_TASK]: FilePlusIcon,
  [CALL_KIND.SHOW_PAGE]: () => <EntityGlyph kind={ENTITY_KIND.PAGE} />,
  [CALL_KIND.READ_PAGE]: () => <EntityGlyph kind={ENTITY_KIND.PAGE} />,
  [CALL_KIND.SHOW_IMAGE]: ImageIcon,
  [CALL_KIND.OPEN_PULL_REQUEST]: () => <EntityGlyph kind={ENTITY_KIND.PULL_REQUEST} />,
  [CALL_KIND.PULL_REQUEST_EVIDENCE]: () => <EntityGlyph kind={ENTITY_KIND.PULL_REQUEST} />,
  [CALL_KIND.SLEEP]: TimerIcon,
  [CALL_KIND.SCHEDULE_WAKEUP]: AlarmClockCheckIcon,
  [CALL_KIND.CANCEL_WAKEUP]: AlarmClockOffIcon,
  [CALL_KIND.END_TURN]: () => <GLYPH.DONE />,
  [CALL_KIND.SEND_TO_USER]: SendIcon,
  [CALL_KIND.CHAT_READ]: ScrollTextIcon,
  [CALL_KIND.CHAT_THREAD_READ]: ScrollTextIcon,
  [CALL_KIND.CHAT_SEARCH]: SearchIcon,
  [CALL_KIND.CHAT_REACT]: SmilePlusIcon,
  [CALL_KIND.AGENT_REACT]: SmilePlusIcon,
  [CALL_KIND.CHAT_EDIT]: PencilLineIcon,
  [CALL_KIND.LIST_TASKS]: () => <EntityGlyph kind={ENTITY_KIND.PLAN} />,
  [CALL_KIND.REMEMBER]: () => <GLYPH.MEMORY />,
  [CALL_KIND.RECALL]: () => <GLYPH.MEMORY />,
  [CALL_KIND.LIST_MEMORIES]: () => <GLYPH.MEMORY />,
  [CALL_KIND.FORGET_MEMORY]: () => <GLYPH.MEMORY />,
  [CALL_KIND.READ_COMMENTS]: () => <GLYPH.COMMENT />,
  [CALL_KIND.REPLY_TO_COMMENT]: () => <GLYPH.COMMENT />,
  [CALL_KIND.RESOLVE_THREAD]: () => <GLYPH.RESOLVED />,
  [CALL_KIND.REOPEN_THREAD]: () => <GLYPH.COMMENT />,
  [CALL_KIND.SEARCH_TOOLS]: () => <EntityGlyph kind={ENTITY_KIND.SERVER} />,
  [CALL_KIND.MCP_TOOL]: () => <EntityGlyph kind={ENTITY_KIND.TOOL} />,
  [CALL_KIND.OTHER]: WrenchIcon,
} as const satisfies Record<CallKind, ComponentType<{ "aria-hidden"?: "true" }>>;

interface ReactionDrawing {
  readonly icon: ReactNode;
  readonly iconLabel: string | undefined;
  readonly lineOf: (line: CallLine) => CallLine;
}

function useReactionDrawing(reaction: string | undefined): ReactionDrawing | undefined {
  const { emoji, unknown } = useNamedEmoji(reaction);

  if (reaction === undefined) return undefined;

  return {
    icon:
      emoji === undefined ? (
        <SmilePlusIcon aria-hidden="true" />
      ) : (
        <span className="font-emoji text-foreground">{emoji}</span>
      ),
    iconLabel: unknown ? undefined : reaction,
    lineOf: (line) => reactionLine(line, unknown ? reaction : undefined),
  };
}

const SLACK_MESSAGE_CHIP = {
  FROM: (author: string) => `Message from ${author}`,
  UNNAMED: "Message",
} as const;

export function SlackMessageChip({
  href,
  author,
}: {
  href: string;
  author: SlackMessageAuthor | undefined;
}): ReactNode {
  const openLink = useOpenLink();
  const actor = author === undefined ? undefined : slackPersonActor(author);

  return (
    <InlineRef
      look={INLINE_REF_LOOK.PILL}
      glyph={
        actor === undefined || !("pictureUrl" in actor) ? (
          <ProviderMark provider={INTEGRATION_PROVIDER.SLACK} />
        ) : (
          <ActorMark actor={actor} size={ACTOR_SIZE.INLINE} />
        )
      }
      label={
        author === undefined ? SLACK_MESSAGE_CHIP.UNNAMED : SLACK_MESSAGE_CHIP.FROM(author.name)
      }
      hintLabel={href}
      onPress={(event: MouseEvent<HTMLElement>) => {
        event.preventDefault();
        event.stopPropagation();
        openLink(href);
      }}
      linkHref={href}
      leaves
    />
  );
}

function AgentCallChip({
  agent,
  opens,
  card,
}: {
  agent: Actor;
  opens?: AgentOpening | undefined;
  card?: ReactNode;
}): ReactNode {
  if (opens === undefined) {
    return (
      <InlineRef
        look={INLINE_REF_LOOK.PILL}
        glyph={<ActorGlyph actor={agent} />}
        label={actorName(agent)}
        hint={card === undefined ? false : undefined}
        card={card}
        data-tool-agent-ref=""
      />
    );
  }

  const press = (event: MouseEvent<HTMLElement>) => {
    event.preventDefault();
    event.stopPropagation();
    opens.onOpen();
  };

  return (
    <InlineRef
      look={INLINE_REF_LOOK.PILL}
      glyph={<ActorGlyph actor={agent} />}
      label={actorName(agent)}
      onPress={press}
      hintLabel={opens.hint}
      card={opens.card}
      data-tool-agent-ref=""
    />
  );
}

interface AgentOpening {
  readonly hint: string;
  readonly card: ReactNode;
  readonly onOpen: () => void;
}

interface ChippedLine {
  readonly line: CallLine;
  readonly chip: ReactNode | undefined;
}

function chippedLine(
  kind: CallKind,
  subject: string | undefined,
  description: string | undefined,
  agent: Actor | undefined,
  opens?: AgentOpening,
  card?: ReactNode,
): ChippedLine {
  if (agent === undefined || !isAgentCallKind(kind)) {
    return { line: callLine(kind, subject, description), chip: undefined };
  }

  return {
    line: agentCallLine(kind, subject),
    chip: <AgentCallChip agent={agent} opens={opens} card={card} />,
  };
}

function calledChip(view: ToolCallView, doors: MentionDoors): ReactNode | undefined {
  if (view.kind === CALL_KIND.WEB_PAGE) {
    return siteName(view.page) === undefined ? undefined : <SiteChip href={view.page} />;
  }

  const first = "files" in view ? view.files[0] : undefined;

  return first === undefined ? undefined : fileChip(first, doors);
}

const MacOwnerContext = createContext<Actor | undefined>(undefined);

export function useMacOwner(): Actor | undefined {
  return useContext(MacOwnerContext);
}

const RoutedMachineContext = createContext<CallRoute | undefined>(undefined);

function notRunNamesMachine(notRun: MachineNotRun | undefined): boolean {
  return (
    notRun?.outcome === NOT_RUN_OUTCOME.UNREACHED ||
    notRun?.outcome === NOT_RUN_OUTCOME.MISSING_PERMISSIONS
  );
}

export function CallPlaceProvider({
  owner,
  route,
  children,
}: {
  owner: Actor | undefined;
  route: CallRoute | undefined;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <MacOwnerContext value={owner}>
      <RoutedMachineContext value={route}>{children}</RoutedMachineContext>
    </MacOwnerContext>
  );
}

function CallServerChip({
  provider,
  connection,
  account,
  server,
  look = INLINE_REF_LOOK.WASH,
}: {
  provider: IntegrationProvider | undefined;
  connection: string | undefined;
  account: string | undefined;
  server: string | undefined;
  look?: InlineRefLook;
}): ReactNode {
  if (provider === undefined) {
    return server === undefined ? null : (
      <InlineRef
        look={look}
        glyph={<EntityGlyph kind={ENTITY_KIND.SERVER} />}
        label={server}
        hint={false}
      />
    );
  }

  const label = account ?? server;

  return label === undefined ? null : (
    <InlineRef
      look={look}
      glyph={<ProviderMark provider={provider} />}
      label={label}
      card={<ServerCard provider={provider} connection={connection} account={account} />}
    />
  );
}

export type TranscriptToolProps = Omit<ComponentProps<typeof Tool>, "children"> &
  Pick<ToolHeaderProps, "state"> & {
    view: ToolCallView;
    agent?: Actor | undefined;
    agentCard?: ReactNode;
    made?: { readonly kind: MadeCallKind; readonly chip: ReactNode } | undefined;
    errorText: string | undefined;
    cut?: CutBody | undefined;
    held?: HeldCall | undefined;
    answered?: ReactNode;
    "data-call-id"?: string | undefined;
  };

export interface HeldCall {
  readonly status: ReactNode;
  readonly waiting: boolean;
  readonly about: string | undefined;
  readonly actions: ReactNode;
}

type UseHeldOpenResult = { open: boolean; onOpenChange: (open: boolean) => void };

function useHeldOpen(waiting: boolean): UseHeldOpenResult {
  const [open, setOpen] = useState(waiting);
  const [was, setWas] = useState(waiting);

  if (was !== waiting) {
    setWas(waiting);
    setOpen(waiting);
  }

  return { open, onOpenChange: setOpen };
}

export function TranscriptTool({
  state,
  view,
  agent,
  agentCard,
  made,
  errorText,
  cut,
  held,
  answered,
  "data-call-id": callId,
  ...props
}: TranscriptToolProps): ReactNode {
  const { kind, subject, input, output } = view;
  const Icon = CALL_ICON[kind];
  const called = calledChip(view, useMentionDoors());

  const reacted = useReactionDrawing("reaction" in view ? view.reaction : undefined);
  const search = view.kind === CALL_KIND.SEARCH_TOOLS;

  const { line: calledLine, chip } = search
    ? {
        line: searchToolsLine(subject),
        chip:
          view.server === undefined ? undefined : (
            <CallServerChip
              provider={
                view.connection === undefined
                  ? undefined
                  : integrationConnectionOf(view.connection)?.provider
              }
              connection={view.connection}
              account={view.account}
              server={view.server}
              look={INLINE_REF_LOOK.PILL}
            />
          ),
      }
    : made !== undefined
      ? { line: madeCallLine(made.kind), chip: made.chip }
      : called === undefined
        ? chippedLine(kind, subject, callDescription(view), agent, undefined, agentCard)
        : {
            line: {
              ...callLine(kind, moreFiles("files" in view ? view.files : undefined), undefined),
              code: false,
            },
            chip: called,
          };

  const line = reacted?.lineOf(calledLine) ?? calledLine;
  const command = isCommandKind(kind);
  const route = useContext(RoutedMachineContext);

  const unanswered =
    state === TOOL_PART_STATE.INPUT_STREAMING || state === TOOL_PART_STATE.INPUT_AVAILABLE;

  const machineCall =
    view.kind === CALL_KIND.MACHINE_COMMAND || view.kind === CALL_KIND.COMPUTER ? view : undefined;

  const machine = machineCall?.machine;
  const namedMachine = machineCall?.namedMachine;
  const notRun = machineCall?.notRun;

  const onMachine =
    machine ?? (unanswered || namedMachine !== undefined ? route?.(namedMachine) : undefined);

  const namedBelow = machine !== undefined && notRunNamesMachine(notRun);

  const onMachineChip =
    machineCall !== undefined && onMachine !== undefined && !namedBelow ? (
      <OnMachine machine={onMachine} />
    ) : undefined;

  const opened = useHeldOpen(held?.waiting === true);
  const provider = "provider" in view ? view.provider : undefined;

  const serverChip =
    view.kind === CALL_KIND.MCP_TOOL &&
    (provider === undefined ? view.server !== undefined : view.account !== undefined) ? (
      <CallServerChip
        provider={provider}
        connection={view.connection}
        account={view.account}
        server={view.server}
      />
    ) : undefined;

  const icon =
    provider !== undefined ? (
      <ProviderMark provider={provider} />
    ) : view.kind === CALL_KIND.COMPUTER ? (
      <KeptAppIcon id={view.appIcon} standIn={APP_ICON_STAND_IN.COMPUTER_USE} />
    ) : (
      (reacted?.icon ?? <Icon aria-hidden="true" />)
    );

  const words = {
    label: line.verb,
    labelReplayMasked: line.verb === callDescription(view),
    chip,
    subjectIsCode: line.code,
    placeChip: onMachineChip ?? serverChip,
  };

  const subjectInBody =
    (command && input.kind === TOOL_BLOCK.COMMAND) || (!search && blockSays(input, subject));

  const body =
    notRun !== undefined ? (
      <>
        {input.kind === TOOL_BLOCK.COMMAND ? (
          <ToolTerminal input={input} block={undefined} errorText={undefined} />
        ) : (
          <ToolInput block={input} markdown={toolMarkdown} />
        )}
        <MachineNotRunNote notRun={notRun} machine={machine} />
      </>
    ) : input.kind === TOOL_BLOCK.COMMAND ? (
      cut === undefined ? (
        <ToolTerminal input={input} block={output} errorText={errorText} />
      ) : (
        <CutWords cut={cut} waiting={CUT_PART_WORDS.OUTPUT}>
          <ToolTerminal
            input={input}
            block={{ kind: TOOL_BLOCK.TEXT, text: cutPartText(cut) }}
            errorText={undefined}
          />
        </CutWords>
      )
    ) : (
      <>
        <ToolInput block={input} markdown={toolMarkdown} />
        {cut === undefined ? (
          <ToolOutput block={output} errorText={errorText} markdown={toolMarkdown} />
        ) : (
          <CutWords cut={cut} waiting={CUT_PART_WORDS.OUTPUT}>
            <ToolOutput
              block={{ kind: TOOL_BLOCK.TEXT, text: cutPartText(cut) }}
              errorText={undefined}
              markdown={toolMarkdown}
            />
          </CutWords>
        )}
      </>
    );

  if (held?.actions !== undefined) {
    return (
      <Confirmation
        className="my-tight-gap"
        data-call-id={callId}
        label={HELD_WORDS.WAITING}
        icon={<GlyphSlot label={reacted?.iconLabel}>{icon}</GlyphSlot>}
        title={<ToolWords {...words} subject={subjectInBody ? undefined : line.subject} />}
        description={
          held.about === undefined ? undefined : <ReplayPrivate>{held.about}</ReplayPrivate>
        }
        actions={held.actions}
      >
        <ReplayPrivate>
          {body}
          {answered}
        </ReplayPrivate>
      </Confirmation>
    );
  }

  return (
    <Tool {...props} data-call-id={callId} {...(held === undefined ? undefined : opened)}>
      <ToolHeader
        {...words}
        state={state}
        icon={icon}
        iconLabel={reacted?.iconLabel}
        subject={line.subject}
        subjectInBody={subjectInBody}
        status={held?.status ?? (notRun === undefined ? undefined : machineNotRunLabel(notRun))}
        paused={held?.waiting}
        refused={"refused" in view && view.refused}
      />
      <ToolContent bare>
        {held?.about === undefined ? null : (
          <NoteLine look={NOTE_LINE_LOOK.INSET}>
            <ReplayPrivate>{held.about}</ReplayPrivate>
          </NoteLine>
        )}
        {body}
        {answered}
      </ToolContent>
    </Tool>
  );
}

export function TranscriptOpeningCall({
  callId,
  kind,
  subject,
  agent,
  state,
  hint,
  card,
  sent,
  onOpen,
}: {
  callId: string;
  kind: CallKind;
  subject: string | undefined;
  agent?: Actor | undefined;
  state: ToolPartState;
  hint: string;
  card?: ReactNode;
  sent?: SentWords | undefined;
  onOpen: () => void;
}): ReactNode {
  const Icon = CALL_ICON[kind];

  if (sent !== undefined) {
    return (
      <SentCall
        callId={callId}
        kind={kind}
        subject={subject}
        agent={agent}
        state={state}
        sent={sent}
        opens={{ hint, card, onOpen }}
      />
    );
  }

  const { line, chip } = chippedLine(kind, subject, undefined, agent);

  return (
    <Tooltip label={hint} card={card ?? undefined}>
      <LineButton data-call-id={callId} data-opens="" {...FIND_DETAIL} onClick={onOpen}>
        <ToolLine
          state={state}
          icon={<Icon aria-hidden="true" />}
          label={line.verb}
          subject={line.subject}
          chip={chip}
          subjectIsCode={line.code}
        />
      </LineButton>
    </Tooltip>
  );
}

const SENT_WORDS = {
  NOTE: "Note",
} as const;

const UNNAMED_AGENT: Actor = {
  kind: ACTOR_KIND.AGENT,
  name: TAB_WORDS.AGENT,
  provider: undefined,
  state: ACTOR_STATE.REST,
};

function SentCall({
  callId,
  kind,
  subject,
  agent,
  state,
  sent,
  opens,
}: {
  callId: string;
  kind: CallKind;
  subject: string | undefined;
  agent: Actor | undefined;
  state: ToolPartState;
  sent: SentWords;
  opens: AgentOpening;
}): ReactNode {
  const Icon = CALL_ICON[kind];
  const { line, chip } = chippedLine(kind, subject, undefined, agent ?? UNNAMED_AGENT, opens);

  return (
    <Tool data-call-id={callId}>
      <ToolHeader
        state={state}
        icon={<Icon aria-hidden="true" />}
        label={line.verb}
        subject={line.subject}
        chip={chip}
        subjectIsCode={line.code}
        subjectInBody
      />
      <ToolContent name="tool-sent-words" bare>
        {sent.words === undefined ? null : (
          <blockquote className={QUOTE_CLASS}>
            <TranscriptWords text={sent.words} />
          </blockquote>
        )}
        {sent.note === undefined ? null : (
          <blockquote className={QUOTE_CLASS}>
            <Text as={TEXT_ELEMENT.DIV} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
              {SENT_WORDS.NOTE}
            </Text>
            <TranscriptWords text={sent.note} />
          </blockquote>
        )}
      </ToolContent>
    </Tool>
  );
}

function ReactorRef({ reactor }: { reactor: MessageReactor }): ReactNode {
  const listed = agentOf(useListedAgent(reactor.agentId));

  const actor =
    listed !== undefined
      ? agentActor(listed, reactor.name)
      : {
          kind: ACTOR_KIND.AGENT,
          name: reactor.name,
          provider: reactor.model === undefined ? undefined : providerOf(reactor.model),
          state: ACTOR_STATE.REST,
          ...(reactor.face === undefined ? undefined : { face: reactor.face }),
        };

  return <ActorRef actor={{ ...actor, agentId: reactor.agentId }} chip />;
}

export function AgentReactions({
  reactions,
}: {
  reactions: readonly MessageReactionShown[];
}): ReactNode {
  return (
    <ReactionRow>
      {reactions.map((reaction) => {
        const counted = reactionCountOf(reaction);

        return (
          <ReactionChip
            key={reaction.kind}
            emoji={chatReactionEmoji(counted)}
            count={counted.count}
            label={chatReactionWords(counted)}
            card={{
              ...chatReactionCard(counted),
              reactors: reaction.reactors.map((reactor) => (
                <ReactorRef key={reactor.agentId} reactor={reactor} />
              )),
            }}
            reacted={false}
          />
        );
      })}
    </ReactionRow>
  );
}

export function CallReactions({
  reactions,
}: {
  reactions: readonly MessageReactionShown[];
}): ReactNode {
  return (
    <div className="tool-reactions mb-item-gap ml-transcript-gutter">
      <AgentReactions reactions={reactions} />
    </div>
  );
}

const TODO_LOOK = {
  [AGENT_TODO_STATUS.PENDING]: { Icon: CircleIcon, label: "Pending" },
  [AGENT_TODO_STATUS.IN_PROGRESS]: { Icon: CircleDotDashedIcon, label: "In progress" },
  [AGENT_TODO_STATUS.DONE]: { Icon: CircleCheckIcon, label: "Done" },
} as const satisfies Record<AgentTodoStatus, { Icon: LucideIcon; label: string }>;

export type TranscriptTodosProps = Omit<ComponentProps<typeof Tool>, "children"> &
  Pick<ToolHeaderProps, "state" | "subject"> & {
    todos: AgentTodos["todos"];
    errorText: string | undefined;
    live: boolean;
  };

function TodoItems({
  todos,
  live,
  docked = false,
}: {
  todos: AgentTodos["todos"];
  live: boolean;
  docked?: boolean;
}): ReactNode {
  return (
    <Stack
      as={LAYOUT_ELEMENT.UL}
      gap={GAP.TIGHT}
      className={`todo-items leading-body${docked ? " max-h-todos-dock overflow-y-auto overscroll-contain" : ""}`}
    >
      {todos.map((todo, index) => (
        <TodoItem key={index} todo={todo} live={live} />
      ))}
    </Stack>
  );
}

function TodoItem({ todo, live }: { todo: AgentTodos["todos"][number]; live: boolean }): ReactNode {
  const [first] = useState(todo.status);
  const look = TODO_LOOK[todo.status];
  const working = live && todo.status === AGENT_TODO_STATUS.IN_PROGRESS;
  const arrived = todo.status !== first;
  const done = todo.status === AGENT_TODO_STATUS.DONE;

  return (
    <li className="todo-item flex items-start gap-icon-gap" data-todo-status={todo.status}>
      <GlyphSlot
        key={todo.status}
        line
        ink={todo.status === AGENT_TODO_STATUS.IN_PROGRESS ? GLYPH_INK.TEXT : GLYPH_INK.MUTED}
        label={look.label}
        arrival={arrived ? (done ? GLYPH_ARRIVAL.CHECK : GLYPH_ARRIVAL.STEP) : undefined}
      >
        {working ? (
          <StateGlyph state={GLYPH_STATE.WORKING} />
        ) : (
          <StateGlyph state={GLYPH_STATE.REST} glyph={<look.Icon aria-hidden="true" />} />
        )}
      </GlyphSlot>
      <span
        className={`min-w-0 wrap-anywhere transition-[color] duration-(--ui-duration-quick) ease-motion-exit${done ? " text-muted-foreground" : ""}`}
      >
        <ReplayPrivate>{todo.content}</ReplayPrivate>
      </span>
    </li>
  );
}

export function TranscriptTodos({
  state,
  subject,
  todos,
  errorText,
  live,
  ...props
}: TranscriptTodosProps): ReactNode {
  const words = CALL_WORDS[CALL_KIND.TODOS];

  return (
    <Tool data-todos="" {...props}>
      <ToolHeader
        state={state}
        icon={<GLYPH.TODOS />}
        label={words.verb}
        subject={subject}
        subjectIsCode={words.code}
      />
      <TraceCollapsibleContent className="mt-list-gap mr-0 mb-tight-gap ml-transcript-gutter select-text">
        <TodoItems todos={todos} live={live} />
        <ToolOutput block={undefined} errorText={errorText} markdown={toolMarkdown} />
      </TraceCollapsibleContent>
    </Tool>
  );
}

export function TranscriptTodosDock({
  todos,
  focus,
}: {
  todos: AgentTodos["todos"];
  focus: string | undefined;
}): ReactNode {
  const { done, total } = todosCount(todos);

  return (
    <Disclosure look={DISCLOSURE_LOOK.DOCK} aria-label="To-dos">
      <DisclosureSummary look={DISCLOSURE_SUMMARY.HEAD}>
        <DisclosureChevron />
        <GlyphSlot>
          <GLYPH.TODOS />
        </GlyphSlot>
        <span className="shrink-0 text-muted-foreground">
          <RollingNumber value={done} /> of <RollingNumber value={total} /> done
        </span>
        <TodosDockFocus focus={focus} />
      </DisclosureSummary>
      <DisclosureBody inset={DISCLOSURE_BODY.CARD}>
        <TodoItems todos={todos} live docked />
      </DisclosureBody>
    </Disclosure>
  );
}

function TodosDockFocus({ focus }: { focus: string | undefined }): ReactNode {
  const previewed = useDisclosurePreviewShown(focus !== undefined);

  if (focus === undefined || !previewed) return null;

  return (
    <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.INHERIT} truncate className="flex-1">
      <ReplayPrivate>{focus}</ReplayPrivate>
    </Text>
  );
}

interface SubagentPair {
  readonly choice: ModelChoice;
  readonly models: readonly CatalogModel[];
}

export type TranscriptSubagentProps = {
  callId: string;
  job: string;
  pair: SubagentPair | undefined;
  state: ToolPartState;
  startedAt?: number | undefined;
  errorText: string | undefined;
  onOpen: (() => void) | undefined;
  card?: ReactNode;
  body?: { readonly input: ToolBlock; readonly output: ToolBlock | undefined } | undefined;
};

const SUBAGENT_HINT = "Open the subagent";

export function TranscriptSubagent({
  callId,
  job,
  pair,
  state,
  startedAt,
  errorText,
  onOpen,
  card,
  body,
}: TranscriptSubagentProps): ReactNode {
  const running =
    state === TOOL_PART_STATE.INPUT_STREAMING || state === TOOL_PART_STATE.INPUT_AVAILABLE;

  const line = (
    <>
      <GlyphSlot>
        <SubagentMark model={pair?.choice.model} />
      </GlyphSlot>
      <OneLine className="subagent-job flex-1 text-foreground">
        <ReplayPrivate>{job}</ReplayPrivate>
      </OneLine>
      {pair === undefined ? null : (
        <span className="subagent-pair shrink-0" data-subagent-pair="">
          <ModelLabel choice={pair.choice} models={pair.models} />
        </span>
      )}
      {running && startedAt !== undefined ? (
        <WorkingTime startedAt={startedAt} className="shrink-0" />
      ) : null}
      <ToolStateMark state={state} />
    </>
  );

  const row =
    onOpen === undefined && body !== undefined ? (
      <Tool>
        <ToolSummary data-subagent-row="" data-call-id={callId}>
          {line}
        </ToolSummary>
        <ToolContent bare>
          <ToolInput block={body.input} markdown={toolMarkdown} />
          <ToolOutput block={body.output} errorText={undefined} markdown={toolMarkdown} />
        </ToolContent>
      </Tool>
    ) : onOpen === undefined ? (
      <TraceLine data-subagent-row="" data-call-id={callId}>
        {line}
      </TraceLine>
    ) : (
      <Tooltip label={SUBAGENT_HINT} card={card ?? undefined}>
        <LineButton data-subagent-row="" data-call-id={callId} onClick={onOpen}>
          {line}
        </LineButton>
      </Tooltip>
    );

  const failure =
    errorText === undefined || errorText.trim() === job.trim() ? undefined : errorText;

  return (
    <div className="subagent-row @container/subagent-row text-caption-inline" {...FIND_DETAIL}>
      {row}
      {failure === undefined ? null : (
        <div className="subagent-failure ml-transcript-gutter">
          <ToolOutput block={undefined} errorText={failure} markdown={toolMarkdown} />
        </div>
      )}
    </div>
  );
}

function TurnFold({
  summary,
  running,
  open = false,
  children,
}: {
  summary: string;
  running: boolean;
  open?: boolean;
  children: ReactNode;
}): ReactNode {
  return (
    <FindDetailFolds>
      <Disclosure defaultOpen={open} data-turn-fold="" {...FIND_DETAIL}>
        <DisclosureSummary>
          <span className={running ? "text-muted-foreground" : undefined}>{summary}</span>
        </DisclosureSummary>
        <DisclosureBody>{children}</DisclosureBody>
      </Disclosure>
    </FindDetailFolds>
  );
}

function TurnRowView<B>({
  row,
  children,
}: {
  row: TurnRow<B>;
  children: (block: B) => ReactNode;
}): ReactNode {
  switch (row.kind) {
    case TURN_ROW.BLOCK:
      return children(row.block);
    case TURN_ROW.GROUP:
      return (
        <TurnFold summary={row.summary} running={row.running} open={row.open}>
          {row.blocks.map((block, index) => (
            <Fragment key={index}>{children(block)}</Fragment>
          ))}
        </TurnFold>
      );
  }
}

// SAFETY: memo draws TurnRowView with the same props, so it takes what TurnRowView takes.
const SteadyTurnRow = memo(TurnRowView, (a, b) =>
  sameFieldsBy(a, b, { row: sameTurnRow }),
) as typeof TurnRowView;

export function TranscriptRows<B>({
  rows,
  children,
}: {
  rows: readonly TurnRow<B>[];
  children: (block: B) => ReactNode;
}): ReactNode {
  return rows.map((row) => (
    <SteadyTurnRow
      key={row.kind === TURN_ROW.GROUP ? `${row.key}-${String(row.open)}` : row.key}
      row={row}
    >
      {children}
    </SteadyTurnRow>
  ));
}

export function TranscriptNote({ children }: { children: ReactNode }): ReactNode {
  return <NoteLine look={NOTE_LINE_LOOK.INSET}>{children}</NoteLine>;
}
