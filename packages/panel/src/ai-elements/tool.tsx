import {
  BLOCK_TITLE,
  COMMAND_PROMPT,
  NO_OUTPUT,
  readableBlock,
  shownOutput,
  TOOL_BLOCK,
  type ToolBlock,
} from "@repo/features/tool-call-block";
import {
  NOTE_LINE_LOOK,
  NoteLine,
  TOOL_CALL_STATUS,
  ToolCallCard,
  type ToolCallCardProps,
  ToolCallInk,
  ToolCallPending,
  ToolCallSection,
  type ToolCallStatus,
  useDisclosureFinding,
} from "@repo/ui";
import { ReplayPrivate, ReplayWords } from "@repo/ui/session-replay-marks";
import { TOOL_PART_STATE, type ToolPartState } from "@repo/wire/ui-messages";
import type { ReactNode } from "react";
import { copyThroughShell } from "../copy-feedback.js";
import { FIND_DETAIL, FindDetailFolds } from "../find-in-tab.js";

const STATUS_OF = {
  [TOOL_PART_STATE.INPUT_STREAMING]: TOOL_CALL_STATUS.RUNNING,
  [TOOL_PART_STATE.INPUT_AVAILABLE]: TOOL_CALL_STATUS.RUNNING,
  [TOOL_PART_STATE.OUTPUT_AVAILABLE]: TOOL_CALL_STATUS.SUCCESS,
  [TOOL_PART_STATE.OUTPUT_ERROR]: TOOL_CALL_STATUS.ERROR,
} as const satisfies Record<ToolPartState, ToolCallStatus>;

export function toolCallStatus(state: ToolPartState, refused = false): ToolCallStatus {
  return refused ? TOOL_CALL_STATUS.ERROR : STATUS_OF[state];
}

export type ToolMarks = { [mark: `data-${string}`]: string | undefined };

export interface ToolProps
  extends Pick<
    ToolCallCardProps,
    "iconLabel" | "startedAt" | "error" | "opening" | "foot" | "headMarks" | "children"
  > {
  state: ToolPartState;
  icon: ReactNode;
  label?: string | undefined;
  labelReplayMasked?: boolean | undefined;
  subject: ReactNode | undefined;
  chip?: ReactNode | undefined;
  subjectInBody?: boolean | undefined;
  placeChip?: ReactNode | undefined;
  status?: ReactNode | undefined;
  paused?: boolean | undefined;
  refused?: boolean | undefined;
  marks?: ToolMarks | undefined;
}

export function Tool(props: ToolProps): ReactNode {
  return (
    <FindDetailFolds>
      <ToolCard {...props} />
    </FindDetailFolds>
  );
}

function ToolCard({
  state,
  label,
  labelReplayMasked,
  subject,
  chip,
  subjectInBody = false,
  placeChip,
  status,
  paused = false,
  refused = false,
  marks,
  ...card
}: ToolProps): ReactNode {
  const finding = useDisclosureFinding();
  const summary = subjectInBody && finding ? undefined : subject;
  const trailing = summary !== undefined || chip !== undefined;
  const stands = toolCallStatus(state, refused);
  const failed = stands === TOOL_CALL_STATUS.ERROR;

  return (
    <ToolCallCard
      {...card}
      name={
        label === undefined ? undefined : (
          <ReplayWords masked={labelReplayMasked}>
            {trailing ? `${label} ` : label.replace(/:$/u, "")}
          </ReplayWords>
        )
      }
      chip={chip}
      summary={summary}
      place={placeChip === undefined ? undefined : <ReplayPrivate>{placeChip}</ReplayPrivate>}
      status={!failed && (paused || status !== undefined) ? undefined : stands}
      statusWords={failed ? undefined : status}
      opensItself={failed || paused}
      copy={copyThroughShell}
      marks={{ ...FIND_DETAIL, ...marks }}
    />
  );
}

export type ToolMarkdown = (text: string) => ReactNode;

function Block({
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

  return (
    <ToolCallSection label={title} block={block} copy={copyThroughShell} marks={{ [data]: "" }} />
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
    <Block block={readable} title={BLOCK_TITLE.INPUT} data="data-tool-input" markdown={markdown} />
  );
}

export interface ToolOutputProps {
  block: ToolBlock | undefined;
  markdown: ToolMarkdown;
}

export function ToolOutput({ block, markdown }: ToolOutputProps): ReactNode {
  const readable = block === undefined ? undefined : shownOutput(block);

  if (readable === undefined) return null;

  if (readable.text.trim() === "") {
    return (
      <div data-tool-output="" data-empty="">
        <NoteLine look={NOTE_LINE_LOOK.INSET}>{NO_OUTPUT}</NoteLine>
      </div>
    );
  }

  return (
    <Block
      block={readable}
      title={BLOCK_TITLE.OUTPUT}
      data="data-tool-output"
      markdown={markdown}
    />
  );
}

export function ToolWaiting(): ReactNode {
  return <ToolCallPending label={BLOCK_TITLE.OUTPUT} />;
}

export function ToolTerminal({
  input,
  block,
}: {
  input: ToolBlock;
  block: ToolBlock | undefined;
}): ReactNode {
  const printed = block === undefined ? "" : readableBlock(block).text.trimEnd();

  return (
    <ToolCallSection
      label={BLOCK_TITLE.TERMINAL}
      block={input}
      shown={
        <>
          <ToolCallInk>{`${COMMAND_PROMPT}${input.text}`}</ToolCallInk>
          {printed === "" ? null : `\n${printed}`}
        </>
      }
      copy={copyThroughShell}
      marks={{ "data-tool-terminal": "" }}
    />
  );
}
