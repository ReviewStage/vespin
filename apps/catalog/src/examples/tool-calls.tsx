import { TOOL_BLOCK } from "@repo/features/tool-call-block";
import {
  TOOL_CALL_STATUS,
  ToolCallCard,
  ToolCallGroup,
  ToolCallInk,
  ToolCallPending,
  ToolCallSection,
} from "@repo/ui";
import { GlobeIcon, SearchIcon, TerminalIcon } from "@repo/ui/icons";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const copyToClipboard = (text: string): Promise<void> => navigator.clipboard.writeText(text);

const STARTED_AT = Date.now() - 12_300;

const LONG = Array.from({ length: 24 }, (_, at) => `test ${String(at + 1)} passed`).join("\n");

const ARGUMENTS = {
  kind: TOOL_BLOCK.JSON,
  text: JSON.stringify({ query: "color contrast", limit: 5, recent: true }, null, 2),
} as const;

const COMMAND = { kind: TOOL_BLOCK.COMMAND, text: "pnpm test" } as const;

function Running(): React.JSX.Element {
  return (
    <ToolCallCard
      icon={<SearchIcon />}
      name="Searched the web"
      summary="color contrast"
      status={TOOL_CALL_STATUS.RUNNING}
      startedAt={STARTED_AT}
      copy={copyToClipboard}
    >
      <ToolCallSection label="Input" block={ARGUMENTS} copy={copyToClipboard} />
      <ToolCallPending label="Output" />
    </ToolCallCard>
  );
}

function Done({ open = false }: { open?: boolean }): React.JSX.Element {
  return (
    <ToolCallCard
      icon={<TerminalIcon />}
      name="Ran"
      summary="pnpm test"
      status={TOOL_CALL_STATUS.SUCCESS}
      opensItself={open}
      copy={copyToClipboard}
    >
      <ToolCallSection
        label="Terminal"
        block={COMMAND}
        shown={
          <>
            <ToolCallInk>$ pnpm test</ToolCallInk>
            {`\n${LONG}`}
          </>
        }
        copy={copyToClipboard}
      />
    </ToolCallCard>
  );
}

function Failed(): React.JSX.Element {
  return (
    <ToolCallCard
      icon={<GlobeIcon />}
      name="Read"
      summary="example.com"
      status={TOOL_CALL_STATUS.ERROR}
      error="The page took longer than 30 seconds to answer."
      copy={copyToClipboard}
    >
      <ToolCallSection label="Input" block={ARGUMENTS} copy={copyToClipboard} />
    </ToolCallCard>
  );
}

function ToolCalls(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="tool-call-running" title="Running, with its time">
        <Running />
      </CatalogSection>
      <CatalogSection id="tool-call-done" title="Done and open, its output cut">
        <Done open />
      </CatalogSection>
      <CatalogSection id="tool-call-failed" title="Failed, open on its error">
        <Failed />
      </CatalogSection>
      <CatalogSection id="tool-call-foot" title="A foot that stays while the card is closed">
        <ToolCallCard
          icon={<TerminalIcon />}
          name="Ran"
          summary="pnpm test"
          status={undefined}
          statusWords="Waiting for approval"
          foot="Allow this command?"
          copy={copyToClipboard}
        >
          <ToolCallSection label="Terminal" block={COMMAND} copy={copyToClipboard} />
        </ToolCallCard>
      </CatalogSection>
      <CatalogSection id="tool-call-group" title="A group, running and done">
        <ToolCallGroup
          label="2 tool calls"
          running
          calls={[
            { icon: <TerminalIcon />, status: TOOL_CALL_STATUS.SUCCESS, startedAt: undefined },
            { icon: <SearchIcon />, status: TOOL_CALL_STATUS.RUNNING, startedAt: STARTED_AT },
          ]}
        >
          <Done />
          <Running />
        </ToolCallGroup>
        <ToolCallGroup
          label="2 tool calls"
          running={false}
          calls={[
            { icon: <TerminalIcon />, status: TOOL_CALL_STATUS.SUCCESS, startedAt: undefined },
            { icon: <GlobeIcon />, status: TOOL_CALL_STATUS.ERROR, startedAt: undefined },
          ]}
        >
          <Done />
          <Failed />
        </ToolCallGroup>
      </CatalogSection>
    </>
  );
}

export const TOOL_CALLS_EXAMPLE: Example = {
  id: "tool-calls",
  title: "Tool calls",
  Render: ToolCalls,
};
