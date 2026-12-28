import { CODE_ROW, type CodeRow } from "@repo/features/code-fence";
import { GLYPH_STATE } from "@repo/features/glyph-state";
import {
  BLOCK_TITLE,
  COMMAND_PROMPT,
  NO_OUTPUT,
  readableBlock,
  shownOutput,
  TOOL_BLOCK,
  TOOL_FAILED,
  type ToolBlock,
} from "@repo/features/tool-call-block";
import {
  CARD_CORNER,
  CARD_LOOK,
  CARD_PADDING,
  Card,
  CodeBlock,
  CodeBlockActions,
  CodeBlockCode,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockTitle,
  cn,
  GlyphSlot,
  NOTE_LINE_LOOK,
  NoteLine,
  OneLine,
  Tooltip,
  TraceCollapsible,
  TraceCollapsibleContent,
  type TraceCollapsibleProps,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceLine,
  TraceTitle,
  useDisclosurePreviewShown,
  useDisclosureState,
} from "@repo/ui";
import { REPLAY_PRIVATE, ReplayPrivate, ReplayWords } from "@repo/ui/session-replay-marks";
import { TOOL_PART_STATE, type ToolPartState } from "@repo/wire/ui-messages";
import type { ReactNode } from "react";
import { copyThroughShell } from "../copy-feedback.js";
import { FIND_DETAIL, FindDetailFolds } from "../find-in-tab.js";
import { StateGlyph } from "../state-glyph.js";

function patchRow(line: string): CodeRow {
  if (line.startsWith("+")) return CODE_ROW.ADDED;

  if (line.startsWith("-")) return CODE_ROW.REMOVED;

  return CODE_ROW.CONTEXT;
}

const FOLD_HINT = {
  SHOW: "Show the call",
  HIDE: "Hide the call",
} as const;

const TOOL_LABEL_CLASS = "tool-label min-w-0 overflow-hidden whitespace-nowrap text-foreground";

const TOOL_BODY_CLASS = `tool-body ${REPLAY_PRIVATE} my-tight-gap mr-0 ml-transcript-gutter`;

export type ToolProps = Omit<TraceCollapsibleProps, "className">;

export function Tool({ children, ...props }: ToolProps): ReactNode {
  return (
    <FindDetailFolds>
      <TraceCollapsible className="tool text-caption-inline" {...FIND_DETAIL} {...props}>
        {children}
      </TraceCollapsible>
    </FindDetailFolds>
  );
}

export function ToolStateMark({ state }: { state: ToolPartState }): ReactNode {
  if (state === TOOL_PART_STATE.OUTPUT_AVAILABLE) return null;

  if (state === TOOL_PART_STATE.OUTPUT_ERROR) {
    return <TraceDescription className="tool-status"> {TOOL_FAILED}</TraceDescription>;
  }

  return <StateGlyph state={GLYPH_STATE.WORKING} />;
}

export interface ToolHeaderProps {
  state: ToolPartState;
  icon: ReactNode;
  iconLabel?: string | undefined;
  label: string | undefined;
  labelReplayMasked?: boolean | undefined;
  subject: string | undefined;
  chip?: ReactNode | undefined;
  subjectIsCode?: boolean;
  subjectInBody?: boolean;
  placeChip?: ReactNode | undefined;
  status?: ReactNode | undefined;
  paused?: boolean | undefined;
  refused?: boolean | undefined;
}

export function ToolWords({
  label,
  labelReplayMasked,
  subject,
  chip,
  subjectIsCode = true,
  placeChip,
}: Pick<
  ToolHeaderProps,
  "label" | "labelReplayMasked" | "subject" | "chip" | "subjectIsCode" | "placeChip"
>): ReactNode {
  const trailing = subject !== undefined || chip !== undefined;

  return (
    <>
      <TraceTitle className="flex items-baseline gap-tight-gap">
        {label === undefined ? null : (
          <OneLine
            className={chip === undefined ? TOOL_LABEL_CLASS : `${TOOL_LABEL_CLASS} shrink-0`}
          >
            <ReplayWords masked={labelReplayMasked}>
              {trailing ? `${label} ` : label.replace(/:$/u, "")}
            </ReplayWords>
          </OneLine>
        )}
        {chip === undefined ? null : (
          <span className="tool-chip flex min-w-0 max-w-tool-chip flex-initial whitespace-nowrap">
            <ReplayPrivate>{chip}</ReplayPrivate>
            {subject === undefined ? null : " "}
          </span>
        )}
        {subject === undefined ? null : (
          <span
            className="tool-subject min-w-0 flex-1 overflow-hidden whitespace-nowrap data-code:font-mono data-code:text-caption-inline"
            data-code={subjectIsCode ? "" : undefined}
          >
            <ReplayPrivate>{subject}</ReplayPrivate>
          </span>
        )}
      </TraceTitle>
      {placeChip === undefined ? null : (
        <span className="tool-place flex flex-none items-center">
          {" "}
          <ReplayPrivate>{placeChip}</ReplayPrivate>
        </span>
      )}
    </>
  );
}

export function ToolLine({
  state,
  icon,
  iconLabel,
  status,
  paused = false,
  refused = false,
  ...words
}: Omit<ToolHeaderProps, "subjectInBody">): ReactNode {
  const failed = state === TOOL_PART_STATE.OUTPUT_ERROR || refused;

  return (
    <>
      <GlyphSlot label={iconLabel}>{icon}</GlyphSlot>
      <ToolWords {...words} />
      {status === undefined ? null : (
        <TraceDescription className="tool-status"> {status}</TraceDescription>
      )}
      {paused ? null : <ToolStateMark state={failed ? TOOL_PART_STATE.OUTPUT_ERROR : state} />}
    </>
  );
}

export function ToolSummary({
  children,
  ...marks
}: {
  children: ReactNode;
  [mark: `data-${string}`]: string | undefined;
}): ReactNode {
  const { open } = useDisclosureState();

  return (
    <Tooltip label={open ? FOLD_HINT.HIDE : FOLD_HINT.SHOW} fixedCopy>
      <TraceCollapsibleTrigger {...marks}>
        <TraceLine>{children}</TraceLine>
      </TraceCollapsibleTrigger>
    </Tooltip>
  );
}

export function ToolHeader({
  subject,
  subjectInBody = false,
  ...line
}: ToolHeaderProps): ReactNode {
  const previewed = useDisclosurePreviewShown(subjectInBody);

  return (
    <ToolSummary>
      <ToolLine {...line} subject={previewed ? subject : undefined} />
    </ToolSummary>
  );
}

export function ToolContent({
  name,
  bare = false,
  children,
}: {
  name?: string | undefined;
  bare?: boolean;
  children: ReactNode;
}): ReactNode {
  if (bare) {
    return (
      <TraceCollapsibleContent
        className={cn(TOOL_BODY_CLASS, "flex flex-col gap-tight-gap", name)}
        data-bare=""
      >
        {children}
      </TraceCollapsibleContent>
    );
  }

  return (
    <TraceCollapsibleContent>
      <Card
        look={CARD_LOOK.TINT}
        corner={CARD_CORNER.CONTROL}
        padding={CARD_PADDING.FLUSH}
        className={cn(TOOL_BODY_CLASS, "[&>*+*]:border-t [&>*+*]:border-border", name)}
      >
        {children}
      </Card>
    </TraceCollapsibleContent>
  );
}

export type ToolMarkdown = (text: string) => ReactNode;

function ToolCodeBlock({
  title,
  code,
  copied,
  rows,
  ...data
}: {
  title: string;
  code: string;
  copied: string;
  rows?: readonly CodeRow[] | undefined;
  [data: `data-${string}`]: string;
}): ReactNode {
  return (
    <CodeBlock {...data}>
      <CodeBlockHeader>
        <CodeBlockTitle>{title}</CodeBlockTitle>
        {copied === "" ? null : (
          <CodeBlockActions>
            <CodeBlockCopyButton value={copied} copy={copyThroughShell} />
          </CodeBlockActions>
        )}
      </CodeBlockHeader>
      <CodeBlockCode code={code} rows={rows} />
    </CodeBlock>
  );
}

function BlockCard({
  block,
  title,
  data,
  markdown,
}: {
  block: ToolBlock;
  title: string;
  data: `data-${string}`;
  markdown: ToolMarkdown;
}): ReactNode {
  if (block.kind === TOOL_BLOCK.MARKDOWN) {
    return (
      <div className="tool-markdown min-w-0 text-body" {...{ [data]: "" }}>
        {markdown(block.text)}
      </div>
    );
  }

  const isCommand = block.kind === TOOL_BLOCK.COMMAND;

  return (
    <ToolCodeBlock
      title={title}
      code={isCommand ? `${COMMAND_PROMPT}${block.text}` : block.text}
      copied={block.text}
      rows={block.kind === TOOL_BLOCK.PATCH ? block.text.split("\n").map(patchRow) : undefined}
      {...{ [data]: "" }}
    />
  );
}

export function ToolInput({
  block,
  markdown,
}: {
  block: ToolBlock;
  markdown: ToolMarkdown;
}): ReactNode {
  const readable = readableBlock(block);

  if (readable.text === "") return null;

  return (
    <BlockCard
      block={readable}
      title={BLOCK_TITLE.INPUT}
      data="data-tool-input"
      markdown={markdown}
    />
  );
}

export interface ToolOutputProps {
  block: ToolBlock | undefined;
  errorText: string | undefined;
  markdown: ToolMarkdown;
}

function shownResult(
  block: ToolBlock | undefined,
  errorText: string | undefined,
): ToolBlock | undefined {
  if (errorText !== undefined) return { kind: TOOL_BLOCK.TEXT, text: errorText };

  return block === undefined ? undefined : shownOutput(block);
}

export function ToolOutput({ block, errorText, markdown }: ToolOutputProps): ReactNode {
  const readable = shownResult(block, errorText);

  if (readable === undefined) return null;

  if (readable.text.trim() === "") {
    return (
      <div data-tool-output="" data-empty="">
        <NoteLine look={NOTE_LINE_LOOK.INSET}>{NO_OUTPUT}</NoteLine>
      </div>
    );
  }

  return (
    <BlockCard
      block={readable}
      title={BLOCK_TITLE.OUTPUT}
      data="data-tool-output"
      markdown={markdown}
    />
  );
}

export interface ToolTerminalProps extends Omit<ToolOutputProps, "markdown"> {
  input: ToolBlock;
}

export function ToolTerminal({ input, block, errorText }: ToolTerminalProps): ReactNode {
  const printed = [block === undefined ? "" : readableBlock(block).text, errorText ?? ""].flatMap(
    (text) => (text.trimEnd() === "" ? [] : [text.trimEnd()]),
  );

  return (
    <ToolCodeBlock
      title={BLOCK_TITLE.TERMINAL}
      code={[`${COMMAND_PROMPT}${input.text}`, ...printed].join("\n")}
      copied={input.text}
      data-tool-terminal=""
    />
  );
}
