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
  CODE_CARD_TITLE,
  CodeCard,
  cn,
  DISCLOSURE_BODY,
  DisclosureBody,
  GlyphSlot,
  LineSummary,
  NOTE_LINE_LOOK,
  NoteLine,
  OneLine,
  Tooltip,
  useDisclosurePreviewShown,
  useDisclosureState,
} from "@repo/ui";
import { REPLAY_PRIVATE, ReplayPrivate, ReplayWords } from "@repo/ui/session-replay-marks";
import { TOOL_PART_STATE, type ToolPartState } from "@repo/wire/ui-messages";
import type { ReactNode } from "react";
import { copyThroughShell } from "../copy-feedback.js";
import { FIND_DETAIL, FindDetailFolds } from "../find-in-tab.js";
import { StateGlyph } from "../state-glyph.js";
import { Fold, type FoldProps } from "./fold.js";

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

export type ToolProps = Omit<FoldProps, "className">;

export function Tool({ children, ...props }: ToolProps): ReactNode {
  return (
    <FindDetailFolds>
      <Fold className="tool text-caption-inline" {...FIND_DETAIL} {...props}>
        {children}
      </Fold>
    </FindDetailFolds>
  );
}

export function ToolStateMark({ state }: { state: ToolPartState }): ReactNode {
  if (state === TOOL_PART_STATE.OUTPUT_AVAILABLE) return null;

  if (state === TOOL_PART_STATE.OUTPUT_ERROR) {
    return (
      <span className="tool-status flex-none whitespace-nowrap text-muted-foreground">
        {" "}
        {TOOL_FAILED}
      </span>
    );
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

export function ToolLine({
  state,
  icon,
  iconLabel,
  label,
  labelReplayMasked,
  subject,
  chip,
  subjectIsCode = true,
  placeChip,
  status,
  paused = false,
  refused = false,
}: Pick<
  ToolHeaderProps,
  | "state"
  | "icon"
  | "iconLabel"
  | "label"
  | "labelReplayMasked"
  | "subject"
  | "chip"
  | "subjectIsCode"
  | "placeChip"
  | "status"
  | "paused"
  | "refused"
>): ReactNode {
  const trailing = subject !== undefined || chip !== undefined;
  const failed = state === TOOL_PART_STATE.OUTPUT_ERROR || refused;

  return (
    <>
      <GlyphSlot label={iconLabel}>{icon}</GlyphSlot>
      <span className="flex min-w-0 flex-1 items-baseline gap-tight-gap">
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
      </span>
      {placeChip === undefined ? null : (
        <span className="tool-place flex flex-none items-center">
          {" "}
          <ReplayPrivate>{placeChip}</ReplayPrivate>
        </span>
      )}
      {status === undefined ? null : (
        <span className="tool-status flex-none whitespace-nowrap text-muted-foreground">
          {" "}
          {status}
        </span>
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
      <LineSummary {...marks}>{children}</LineSummary>
    </Tooltip>
  );
}

export function ToolHeader({
  state,
  icon,
  iconLabel,
  label,
  labelReplayMasked,
  subject,
  chip,
  subjectIsCode = true,
  subjectInBody = false,
  placeChip,
  status,
  paused,
  refused,
}: ToolHeaderProps): ReactNode {
  const previewed = useDisclosurePreviewShown(subjectInBody);

  return (
    <ToolSummary>
      <ToolLine
        state={state}
        icon={icon}
        iconLabel={iconLabel}
        label={label}
        labelReplayMasked={labelReplayMasked}
        subject={previewed ? subject : undefined}
        chip={chip}
        subjectIsCode={subjectIsCode}
        placeChip={placeChip}
        status={status}
        paused={paused}
        refused={refused}
      />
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
      <DisclosureBody inset={DISCLOSURE_BODY.NONE}>
        <div className={cn(TOOL_BODY_CLASS, "flex flex-col gap-tight-gap", name)} data-bare="">
          {children}
        </div>
      </DisclosureBody>
    );
  }

  return (
    <DisclosureBody inset={DISCLOSURE_BODY.NONE}>
      <Card
        look={CARD_LOOK.TINT}
        corner={CARD_CORNER.CONTROL}
        padding={CARD_PADDING.FLUSH}
        className={cn(TOOL_BODY_CLASS, "[&>*+*]:border-t [&>*+*]:border-border", name)}
      >
        {children}
      </Card>
    </DisclosureBody>
  );
}

export type ToolMarkdown = (text: string) => ReactNode;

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
    <CodeCard
      title={title}
      titleIs={CODE_CARD_TITLE.WORDS}
      code={isCommand ? `${COMMAND_PROMPT}${block.text}` : block.text}
      copied={block.text === "" ? undefined : block.text}
      rows={block.kind === TOOL_BLOCK.PATCH ? block.text.split("\n").map(patchRow) : undefined}
      data={{ [data]: "" }}
      copy={copyThroughShell}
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
  const printed = block === undefined ? "" : readableBlock(block).text.trimEnd();

  const terminal = (
    <CodeCard
      title={BLOCK_TITLE.TERMINAL}
      titleIs={CODE_CARD_TITLE.WORDS}
      code={[`${COMMAND_PROMPT}${input.text}`, ...(printed === "" ? [] : [printed])].join("\n")}
      copied={input.text === "" ? undefined : input.text}
      data={{ "data-tool-terminal": "" }}
      copy={copyThroughShell}
    />
  );

  if (errorText === undefined || errorText.trim() === "") return terminal;

  return (
    <>
      {terminal}
      <CodeCard
        title={BLOCK_TITLE.OUTPUT}
        titleIs={CODE_CARD_TITLE.WORDS}
        code={errorText}
        data={{ "data-tool-output": "" }}
        copy={copyThroughShell}
      />
    </>
  );
}
