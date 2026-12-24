import {
  CODE_CARD_LOOK,
  CodeCard,
  Disclosure,
  LINE_BUTTON_LOOK,
  LineSummary,
  TOOL_CARD_STATUS,
  ToolCard,
  ToolCardBody,
  ToolCardChevron,
  ToolCardError,
  ToolCardFoot,
  ToolCardStack,
  ToolCardStatus,
  type ToolCardStatusKind,
  ToolCardTile,
} from "@repo/ui";
import { GlobeIcon, SearchIcon, TerminalIcon } from "@repo/ui/icons";
import type { ReactNode } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const copyToClipboard = (text: string): Promise<void> => navigator.clipboard.writeText(text);

const LONG = Array.from({ length: 24 }, (_, at) => `test ${String(at + 1)} passed`).join("\n");

function Call({
  status,
  time,
  open = false,
  foot,
  children,
}: {
  status: ToolCardStatusKind;
  time?: string;
  open?: boolean;
  foot?: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <ToolCard>
      <Disclosure defaultOpen={open}>
        <LineSummary look={LINE_BUTTON_LOOK.CARD}>
          <ToolCardTile>
            <TerminalIcon />
          </ToolCardTile>
          <span className="flex-1 font-mono text-foreground">Ran the tests</span>
          <ToolCardStatus status={status}>{time}</ToolCardStatus>
          <ToolCardChevron />
        </LineSummary>
        <ToolCardBody>{children}</ToolCardBody>
      </Disclosure>
      {foot === undefined ? null : <ToolCardFoot>{foot}</ToolCardFoot>}
    </ToolCard>
  );
}

function Section({ code }: { code: string }): React.JSX.Element {
  return (
    <CodeCard look={CODE_CARD_LOOK.SECTION} title="Output" code={code} copy={copyToClipboard} />
  );
}

function ToolCards(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="tool-card-running" title="Running, with its time">
        <Call status={TOOL_CARD_STATUS.RUNNING} time="42s">
          <Section code="pnpm test" />
        </Call>
      </CatalogSection>
      <CatalogSection id="tool-card-done" title="Done and open, its output cut">
        <Call status={TOOL_CARD_STATUS.DONE} open>
          <Section code={LONG} />
        </Call>
      </CatalogSection>
      <CatalogSection id="tool-card-failed" title="Failed, open on its error">
        <Call status={TOOL_CARD_STATUS.FAILED} open>
          <ToolCardError text="ENOENT: no such file or directory" copy={copyToClipboard} />
          <Section code="pnpm test" />
        </Call>
      </CatalogSection>
      <CatalogSection id="tool-card-foot" title="A foot that stays while the card is closed">
        <Call status={TOOL_CARD_STATUS.RUNNING} foot="Waiting for approval">
          <Section code="pnpm test" />
        </Call>
      </CatalogSection>
      <CatalogSection id="tool-card-stack" title="The tiles that head a group">
        <ToolCardStack
          tiles={[
            <SearchIcon key="search" />,
            <GlobeIcon key="page" />,
            <TerminalIcon key="command" />,
          ]}
        />
      </CatalogSection>
    </>
  );
}

export const TOOL_CARDS_EXAMPLE: Example = {
  id: "tool-cards",
  title: "Tool cards",
  Render: ToolCards,
};
