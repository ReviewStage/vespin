import {
  BUTTON_SIZE,
  COPY_CHIP_LOOK,
  COPY_LOOK,
  CopyButton,
  GAP,
  Inline,
  SNIPPET_WIDTH,
  Snippet,
  SnippetAddon,
  SnippetCopyButton,
  SnippetInput,
  SnippetText,
  Stack,
  TEXT_TONE,
  Text,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const copyToClipboard = (text: string): Promise<void> => navigator.clipboard.writeText(text);

const refuse = (): Promise<void> => Promise.reject(new Error("The clipboard refused the copy."));

function CopyButtons(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="copy-button-copies" title="Copies, and turns to the check">
        <Inline gap={GAP.CONTROL}>
          <CopyButton text="pnpm exec vitest run" what="code" copy={copyToClipboard} />
          <CopyButton text="https://example.com/plan/42" what="link" copy={copyToClipboard} />
        </Inline>
      </CatalogSection>
      <CatalogSection id="copy-button-refused" title="Refused, and says so">
        <CopyButton text="pnpm exec vitest run" what="code" copy={refuse} />
      </CatalogSection>
      <CatalogSection id="copy-button-sizes" title="Compact, and nothing to copy">
        <Inline gap={GAP.CONTROL}>
          <CopyButton
            text="feat/ui-copy-button"
            what="branch name"
            copy={copyToClipboard}
            size={BUTTON_SIZE.COMPACT}
          />
          <CopyButton text="" what="lines" copy={copyToClipboard} disabled />
        </Inline>
      </CatalogSection>
      <CatalogSection id="copy-button-chip" title="A chip that names what it copies">
        <Inline gap={GAP.CONTROL}>
          <CopyButton
            look={COPY_LOOK.CHIP}
            lead={GLYPH.BRANCH}
            text="main"
            what="branch main"
            copy={copyToClipboard}
          />
          <CopyButton
            look={COPY_LOOK.CHIP}
            lead={GLYPH.BRANCH}
            text="agent/copy-button-chip-look-for-the-branch-chips"
            what="branch agent/copy-button-chip-look-for-the-branch-chips"
            copy={refuse}
          />
        </Inline>
      </CatalogSection>
      <CatalogSection
        id="copy-button-chip-toolbar"
        title="A toolbar chip: words, washed under the pointer"
      >
        <Inline gap={GAP.CONTROL}>
          <CopyButton
            look={COPY_LOOK.CHIP}
            face={COPY_CHIP_LOOK.TOOLBAR}
            lead={GLYPH.BRANCH}
            text="main"
            what="branch main"
            copy={copyToClipboard}
          />
          <CopyButton
            look={COPY_LOOK.CHIP}
            face={COPY_CHIP_LOOK.TOOLBAR}
            lead={GLYPH.BRANCH}
            text="agent/match-pr-header-second-row"
            what="branch agent/match-pr-header-second-row"
            copy={copyToClipboard}
          />
        </Inline>
      </CatalogSection>
      <CatalogSection
        id="copy-button-chip-flush"
        title="A flush toolbar chip: its glyph on the edge of the words under it"
      >
        <Stack gap={GAP.TIGHT}>
          <CopyButton
            look={COPY_LOOK.CHIP}
            face={COPY_CHIP_LOOK.TOOLBAR}
            flush
            lead={GLYPH.VARIABLE}
            text="DATABASE_URL"
            what="name DATABASE_URL"
            copy={copyToClipboard}
          />
          <Text as="span" tone={TEXT_TONE.MUTED}>
            Updated 3d ago
          </Text>
        </Stack>
      </CatalogSection>
      <CatalogSection id="snippet" title="A snippet that shows what it copies">
        <Stack gap={GAP.CONTROL}>
          <Inline gap={GAP.CONTROL}>
            <Snippet code="https://app.example.com/api/mcp" width={SNIPPET_WIDTH.CONTROL}>
              <SnippetInput label="Server URL" />
              <SnippetAddon>
                <SnippetCopyButton what="URL" copy={copyToClipboard} />
              </SnippetAddon>
            </Snippet>
          </Inline>
          <Snippet code="claude mcp add --transport http example https://app.example.com/api/mcp">
            <SnippetAddon>
              <SnippetText>$</SnippetText>
            </SnippetAddon>
            <SnippetInput label="Claude Code command" />
            <SnippetAddon>
              <SnippetCopyButton what="command" copy={copyToClipboard} />
            </SnippetAddon>
          </Snippet>
          <Snippet
            code="claude mcp add --transport http --scope user --header 'X-Workspace: acme' example https://app.example.com/api/mcp"
            width={SNIPPET_WIDTH.CONTROL}
          >
            <SnippetAddon>
              <SnippetText>$</SnippetText>
            </SnippetAddon>
            <SnippetInput label="Long command" />
            <SnippetAddon>
              <SnippetCopyButton what="command" copy={copyToClipboard} />
            </SnippetAddon>
          </Snippet>
        </Stack>
      </CatalogSection>
    </>
  );
}

export const COPY_BUTTONS_EXAMPLE: Example = {
  id: "copy-buttons",
  title: "Copy buttons",
  Render: CopyButtons,
};
