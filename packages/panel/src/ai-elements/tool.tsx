import { CODE_ROW, type CodeRow } from "@repo/features/code-fence";
import type { CodeLines } from "@repo/features/tasks-view";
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
  CODE_CARD_LOOK,
  CODE_CARD_TITLE,
  CodeCard,
  cn,
  LINE_BUTTON_LOOK,
  LineSummary,
  NOTE_LINE_LOOK,
  NoteLine,
  OneLine,
  TOOL_CARD_STATUS,
  ToolCard,
  ToolCardBody,
  ToolCardChevron,
  ToolCardError,
  ToolCardFoot,
  ToolCardStatus,
  type ToolCardStatusKind,
  ToolCardTile,
  Tooltip,
  useDisclosureFinding,
  useDisclosureState,
} from "@repo/ui";
import { REPLAY_PRIVATE, ReplayPrivate, ReplayWords } from "@repo/ui/session-replay-marks";
import { TOOL_PART_STATE, type ToolPartState } from "@repo/wire/ui-messages";
import type { ReactNode } from "react";
import { copyThroughShell } from "../copy-feedback.js";
import { FIND_DETAIL, FindDetailFolds } from "../find-in-tab.js";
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

const TOOL_LABEL_CLASS =
  "tool-label min-w-0 overflow-hidden whitespace-nowrap font-mono font-label text-foreground";

export type ToolProps = Omit<FoldProps, "className"> & { foot?: ReactNode };

export function Tool({ foot, children, ...props }: ToolProps): ReactNode {
  return (
    <FindDetailFolds>
      <ToolCard>
        <Fold className="tool text-caption-inline" {...FIND_DETAIL} {...props}>
          {children}
        </Fold>
        {foot === undefined || foot === null ? null : <ToolCardFoot>{foot}</ToolCardFoot>}
      </ToolCard>
    </FindDetailFolds>
  );
}

const STATUS_OF = {
  [TOOL_PART_STATE.INPUT_STREAMING]: TOOL_CARD_STATUS.RUNNING,
  [TOOL_PART_STATE.INPUT_AVAILABLE]: TOOL_CARD_STATUS.RUNNING,
  [TOOL_PART_STATE.OUTPUT_AVAILABLE]: TOOL_CARD_STATUS.DONE,
  [TOOL_PART_STATE.OUTPUT_ERROR]: TOOL_CARD_STATUS.FAILED,
} as const satisfies Record<ToolPartState, ToolCardStatusKind>;

export function ToolStatus({ state, time }: { state: ToolPartState; time?: ReactNode }): ReactNode {
  return <ToolCardStatus status={STATUS_OF[state]}>{time}</ToolCardStatus>;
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
  time?: ReactNode | undefined;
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
  time,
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
  | "time"
  | "status"
  | "paused"
  | "refused"
>): ReactNode {
  const trailing = subject !== undefined || chip !== undefined;
  const failed = state === TOOL_PART_STATE.OUTPUT_ERROR || refused;

  return (
    <>
      <ToolCardTile label={iconLabel}>{icon}</ToolCardTile>
      <span className="flex min-w-0 flex-1 items-baseline gap-ui-8">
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
      {failed ? (
        <ToolStatus state={TOOL_PART_STATE.OUTPUT_ERROR} />
      ) : paused || status !== undefined ? (
        <ToolCardStatus status={undefined}>{status}</ToolCardStatus>
      ) : (
        <ToolStatus state={state} time={time} />
      )}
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
      <LineSummary look={LINE_BUTTON_LOOK.CARD} {...marks}>
        {children}
        <ToolCardChevron />
      </LineSummary>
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
  time,
  status,
  paused,
  refused,
}: ToolHeaderProps): ReactNode {
  const finding = useDisclosureFinding();

  return (
    <ToolSummary>
      <ToolLine
        state={state}
        icon={icon}
        iconLabel={iconLabel}
        label={label}
        labelReplayMasked={labelReplayMasked}
        subject={subjectInBody && finding ? undefined : subject}
        chip={chip}
        subjectIsCode={subjectIsCode}
        placeChip={placeChip}
        time={time}
        status={status}
        paused={paused}
        refused={refused}
      />
    </ToolSummary>
  );
}

export function ToolContent({
  name,
  children,
}: {
  name?: string | undefined;
  children: ReactNode;
}): ReactNode {
  return <ToolCardBody className={cn("tool-body", REPLAY_PRIVATE, name)}>{children}</ToolCardBody>;
}

export type ToolMarkdown = (text: string) => ReactNode;

const INK = "var(--ui-color-text)";

const FIELD_NAME = /^(\s*(?:- )*)([^\s:][^:]*:)(.*)$/u;

function inked(text: string): CodeLines[number][number] {
  return { text, color: INK, lightColor: INK };
}

function fieldLines(text: string): CodeLines {
  return text.split("\n").map((line) => {
    const [, lead = "", name, value = ""] = FIELD_NAME.exec(line) ?? [];

    return name === undefined ? [{ text: line }] : [{ text: lead }, inked(name), { text: value }];
  });
}

function terminalLines(command: string, printed: string): CodeLines {
  return [
    ...command.split("\n").map((line) => [inked(line)]),
    ...(printed === "" ? [] : printed.split("\n").map((line) => [{ text: line }])),
  ];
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
    <CodeCard
      look={CODE_CARD_LOOK.SECTION}
      title={title}
      titleIs={CODE_CARD_TITLE.WORDS}
      code={isCommand ? `${COMMAND_PROMPT}${block.text}` : block.text}
      lines={block.kind === TOOL_BLOCK.FIELDS ? fieldLines(block.text) : undefined}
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
  markdown: ToolMarkdown;
}

export function ToolError({ text }: { text: string | undefined }): ReactNode {
  if (text === undefined || text.trim() === "") return null;

  return <ToolCardError text={text} copy={copyThroughShell} />;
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

export function ToolTerminal({ input, block }: ToolTerminalProps): ReactNode {
  const printed = block === undefined ? "" : readableBlock(block).text.trimEnd();
  const command = `${COMMAND_PROMPT}${input.text}`;

  return (
    <CodeCard
      look={CODE_CARD_LOOK.SECTION}
      title={BLOCK_TITLE.TERMINAL}
      titleIs={CODE_CARD_TITLE.WORDS}
      code={printed === "" ? command : `${command}\n${printed}`}
      lines={terminalLines(command, printed)}
      copied={input.text === "" ? undefined : input.text}
      data={{ "data-tool-terminal": "" }}
      copy={copyThroughShell}
    />
  );
}
