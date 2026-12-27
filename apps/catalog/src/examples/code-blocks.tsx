import { CODE_ROW } from "@repo/features/code-fence";
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContainer,
  CodeBlockCopyButton,
  CodeBlockFilename,
  CodeBlockFooter,
  CodeBlockGlyph,
  CodeBlockHeader,
  CodeBlockLabel,
  CodeBlockLanguageSelector,
  CodeBlockTitle,
  CodeEditor,
  CodePreview,
  SetupChangeCard,
  SetupChangeChip,
  SetupRepositoryChip,
  TEXT_ELEMENT,
  TEXT_FONT,
  TEXT_VARIANT,
  TerminalIcon,
  Text,
  TextButton,
} from "@repo/ui";
import { PlayIcon, ScrollTextIcon } from "@repo/ui/icons";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

function SetupChangeBody({ children }: { children: string }): React.JSX.Element {
  return (
    <Text as={TEXT_ELEMENT.DIV} font={TEXT_FONT.MONO} variant={TEXT_VARIANT.CAPTION}>
      {children}
    </Text>
  );
}

const copyToClipboard = (text: string): Promise<void> => navigator.clipboard.writeText(text);

const SHORT = ["pnpm install", "pnpm exec vitest run packages/ui"].join("\n");

const SCRIPT = [
  "# Start the database the tests run against.",
  "docker run --detach --name catalog-postgres --publish 5432:5432 postgres:18",
  "for _ in $(seq 1 60); do",
  "  docker exec catalog-postgres pg_isready --quiet && break",
  "  sleep 1",
  "done",
  "",
  "export DATABASE_URL=postgresql://catalog:catalog@localhost:5432/catalog",
  "pnpm install",
  "pnpm --filter @repo/web db:migrate",
  'echo "The database is up and migrated at $DATABASE_URL"',
  "pnpm exec vitest run packages/ui",
].join("\n");

const COLORED = [
  'import { CodeBlock, CodeBlockHeader } from "@repo/ui";',
  "",
  "export const cut = 40;",
].join("\n");

const COLORED_LINES = [
  [
    { text: "import", color: "#ff7b72", lightColor: "#cf222e" },
    { text: " { CodeBlock, CodeBlockHeader } " },
    { text: "from", color: "#ff7b72", lightColor: "#cf222e" },
    { text: " " },
    { text: '"@repo/ui"', color: "#a5d6ff", lightColor: "#0a3069" },
    { text: ";" },
  ],
  [],
  [
    { text: "export const", color: "#ff7b72", lightColor: "#cf222e" },
    { text: " " },
    { text: "cut", color: "#79c0ff", lightColor: "#0550ae" },
    { text: " = " },
    { text: "40", color: "#79c0ff", lightColor: "#0550ae" },
    { text: ";" },
  ],
];

const SUGGESTION = ["const days = 30;", "const days = 7;", "export default days;"];

const LONG = Array.from(
  { length: 60 },
  (_, at) => `  step${at + 1}: "Line ${at + 1} of the block",`,
).join("\n");

function EditedCode(): React.JSX.Element {
  const [code, setCode] = useState(COLORED);

  return <CodeEditor label="Colored code" value={code} onChange={setCode} lines={COLORED_LINES} />;
}

function NumberedCode(): React.JSX.Element {
  const [code, setCode] = useState(SCRIPT);

  return <CodeEditor label="Numbered code" value={code} onChange={setCode} rows={3} lineNumbers />;
}

function EmptyCode(): React.JSX.Element {
  const [code, setCode] = useState("");

  return (
    <CodeEditor label="Empty code" value={code} onChange={setCode} placeholder={SHORT} rows={3} />
  );
}

function PickedLanguage(): React.JSX.Element {
  const [open, setOpen] = useState(false);

  return (
    <CodeBlockHeader>
      <CodeBlockTitle>
        <CodeBlockLanguageSelector
          label="Language: Shell"
          open={open}
          menuId="catalog-code-language"
          menu={null}
          onPress={() => setOpen(!open)}
        >
          <CodeBlockGlyph>
            <TerminalIcon />
          </CodeBlockGlyph>
          <CodeBlockLabel>Shell</CodeBlockLabel>
        </CodeBlockLanguageSelector>
      </CodeBlockTitle>
      <CodeBlockActions>
        <CodeBlockCopyButton text={SHORT} copy={copyToClipboard} />
      </CodeBlockActions>
    </CodeBlockHeader>
  );
}

function CodeBlocks(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="code-block-language" title="Headed by its language">
        <CodeBlock code={SHORT}>
          <CodeBlockHeader>
            <CodeBlockTitle>
              <CodeBlockFilename>shell</CodeBlockFilename>
            </CodeBlockTitle>
            <CodeBlockActions>
              <CodeBlockCopyButton copy={copyToClipboard} />
            </CodeBlockActions>
          </CodeBlockHeader>
        </CodeBlock>
      </CatalogSection>
      <CatalogSection id="code-block-glyph" title="Headed by its language's name, after its glyph">
        <CodeBlock code={SHORT}>
          <CodeBlockHeader>
            <CodeBlockTitle>
              <CodeBlockGlyph>
                <TerminalIcon />
              </CodeBlockGlyph>
              <CodeBlockLabel>Shell</CodeBlockLabel>
            </CodeBlockTitle>
            <CodeBlockActions>
              <CodeBlockCopyButton copy={copyToClipboard} />
            </CodeBlockActions>
          </CodeBlockHeader>
        </CodeBlock>
      </CatalogSection>
      <CatalogSection id="code-block-file" title="Headed by its file, colored by the host">
        <CodeBlock code={COLORED} lines={COLORED_LINES}>
          <CodeBlockHeader>
            <CodeBlockTitle>
              <CodeBlockFilename>packages/ui/src/cut.ts</CodeBlockFilename>
            </CodeBlockTitle>
            <CodeBlockActions>
              <CodeBlockCopyButton copy={copyToClipboard} />
            </CodeBlockActions>
          </CodeBlockHeader>
        </CodeBlock>
      </CatalogSection>
      <CatalogSection
        id="code-preview"
        title="A preview of a script's first lines, the rest fading out"
      >
        <CodePreview code={SCRIPT} />
        <CodePreview code={COLORED} lines={COLORED_LINES} />
        <CodePreview code={SHORT} />
      </CatalogSection>
      <CatalogSection id="code-block-cut" title="Cut at 40 lines, with Show all">
        <CodeBlock code={LONG}>
          <CodeBlockHeader>
            <CodeBlockTitle>
              <CodeBlockFilename>yaml</CodeBlockFilename>
            </CodeBlockTitle>
            <CodeBlockActions>
              <CodeBlockCopyButton copy={copyToClipboard} />
            </CodeBlockActions>
          </CodeBlockHeader>
        </CodeBlock>
      </CatalogSection>
      <CatalogSection id="code-block-rows" title="Drawn as rows, copying its new lines">
        <CodeBlock
          code={SUGGESTION.join("\n")}
          rows={[CODE_ROW.REMOVED, CODE_ROW.ADDED, CODE_ROW.ADDED]}
        >
          <CodeBlockHeader>
            <CodeBlockTitle>
              <CodeBlockLabel>Suggested change</CodeBlockLabel>
            </CodeBlockTitle>
            <CodeBlockActions>
              <CodeBlockCopyButton text={SUGGESTION.slice(1).join("\n")} copy={copyToClipboard} />
            </CodeBlockActions>
          </CodeBlockHeader>
        </CodeBlock>
      </CatalogSection>
      <CatalogSection id="code-block-body" title="A body of the caller's own, with an action">
        <CodeBlockContainer>
          <CodeBlockHeader>
            <CodeBlockTitle>
              <CodeBlockFilename>packages/ui/src/cut.ts</CodeBlockFilename>
            </CodeBlockTitle>
            <CodeBlockActions>
              <TextButton onClick={() => {}}>Open file</TextButton>
              <CodeBlockCopyButton text={COLORED} copy={copyToClipboard} />
            </CodeBlockActions>
          </CodeBlockHeader>
          Drawn by the caller, not cut.
          <CodeBlockFooter>Its foot, under the body.</CodeBlockFooter>
        </CodeBlockContainer>
      </CatalogSection>
      <CatalogSection id="code-block-header-picker" title="The header alone, its language a press">
        <PickedLanguage />
      </CatalogSection>
      <CatalogSection
        id="code-block-header-actions"
        title="The header alone, with the caller's actions"
      >
        <CodeBlockHeader>
          <CodeBlockTitle>
            <CodeBlockGlyph>
              <ScrollTextIcon />
            </CodeBlockGlyph>
            <CodeBlockLabel>Draft</CodeBlockLabel>
          </CodeBlockTitle>
          <CodeBlockActions>
            <TextButton onClick={() => {}}>Copy</TextButton>
          </CodeBlockActions>
        </CodeBlockHeader>
      </CatalogSection>
      <CatalogSection
        id="setup-change-card"
        title="A cloud setup change, its script's diff and a way into Settings"
      >
        <SetupChangeCard
          glyph={<ScrollTextIcon />}
          title="Setup script"
          chip={<SetupRepositoryChip repository="acme/relay" pictures={undefined} />}
          body={<SetupChangeBody>{SHORT}</SetupChangeBody>}
          copied={SHORT}
          onSettings={() => {}}
          copy={copyToClipboard}
        />
        <SetupChangeCard
          glyph={<PlayIcon />}
          title="Asked to add a run action"
          chip={<SetupChangeChip glyph={<PlayIcon />}>Storybook</SetupChangeChip>}
          body={<SetupChangeBody>pnpm storybook</SetupChangeBody>}
          copied="pnpm storybook"
          refusal={{
            line: "Not saved: this needs a workspace owner or admin.",
            reason: "Not saved: this needs a workspace owner or admin. Ask one of them to save it.",
          }}
          onSettings={() => {}}
          copy={copyToClipboard}
        />
      </CatalogSection>
      <CatalogSection
        id="code-editor"
        title="A code editor, colored where its colors still spell a line"
      >
        <EditedCode />
      </CatalogSection>
      <CatalogSection id="code-editor-numbered" title="A code editor numbering its lines">
        <NumberedCode />
      </CatalogSection>
      <CatalogSection id="code-editor-empty" title="An empty code editor, with its placeholder">
        <EmptyCode />
      </CatalogSection>
    </>
  );
}

export const CODE_BLOCKS_EXAMPLE: Example = {
  id: "code-blocks",
  title: "Code blocks",
  Render: CodeBlocks,
};
