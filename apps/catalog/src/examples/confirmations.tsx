import {
  BUTTON_VARIANT,
  Button,
  CodeBlock,
  CodeBlockActions,
  CodeBlockCode,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockTitle,
  Confirmation,
  ConfirmationActions,
  GlyphSlot,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const copyToClipboard = (text: string): Promise<void> => navigator.clipboard.writeText(text);

const COMMAND = "pnpm test src/members";

function ConfirmationsExample(): React.JSX.Element {
  const [answer, setAnswer] = useState("Waiting for approval");

  return (
    <CatalogSection id="confirmations" title={answer}>
      <Confirmation
        label="Waiting for approval"
        icon={
          <GlyphSlot>
            <GLYPH.TERMINAL />
          </GlyphSlot>
        }
        title="Run the members tests"
        description="Asked by a subagent."
        actions={
          <ConfirmationActions>
            <Button variant={BUTTON_VARIANT.OUTLINE} onClick={() => setAnswer("Denied")}>
              Deny
            </Button>
            <Button variant={BUTTON_VARIANT.PRIMARY} onClick={() => setAnswer("Allowed")}>
              Allow
            </Button>
          </ConfirmationActions>
        }
      >
        <CodeBlock>
          <CodeBlockHeader>
            <CodeBlockTitle>Terminal</CodeBlockTitle>
            <CodeBlockActions>
              <CodeBlockCopyButton value={COMMAND} copy={copyToClipboard} />
            </CodeBlockActions>
          </CodeBlockHeader>
          <CodeBlockCode code={`$ ${COMMAND}`} />
        </CodeBlock>
      </Confirmation>
    </CatalogSection>
  );
}

export const CONFIRMATIONS_EXAMPLE: Example = {
  id: "confirmations",
  title: "Confirmations",
  Render: ConfirmationsExample,
};
