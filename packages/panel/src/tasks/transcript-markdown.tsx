import { addedText, fenceRows, suggests } from "@repo/features/code-fence";
import type { CodeLines } from "@repo/features/code-lines";
import { draftKindOf } from "@repo/features/draft-text";
import { fenceCloses, fenceOpened } from "@repo/features/markdown-fence";
import { DIAGRAM_LANGUAGE } from "@repo/features/mermaid-diagram";
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockCode,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockTitle,
  InlineCode,
} from "@repo/ui";
import type { MarkdownComponents, MarkdownNodeProps } from "@repo/ui/markdown";
import { useQuery } from "@tanstack/react-query";
import { type ComponentProps, createContext, type ReactNode, useContext, useMemo } from "react";
import { colorable, coloringQueryOptions } from "../code-coloring.js";
import { copyRichThroughShell, copyThroughShell } from "../copy-feedback.js";
import { DescriptionDiagram } from "../description-diagram.js";
import { DraftCard } from "../draft-card.js";
import { TextLink } from "../text-link.js";
import { fenceHeading } from "./code-fence-heading.js";
import { useOpenLink } from "./use-open-link.js";

const LANGUAGE_CLASS = /(?:^|\s)language-(\S+)/u;

const QUOTE_MARKS = /^[\s>]*/u;

const OpenFenceTail = createContext<string | undefined>(undefined);

function openFenceTail(markdown: string): string | undefined {
  let marker: string | undefined;
  let last: string | undefined;

  for (const line of markdown.trimEnd().split("\n")) {
    const bare = line.replace(QUOTE_MARKS, "");

    if (marker === undefined) {
      marker = fenceOpened(bare);
      last = "";
    } else if (fenceCloses(bare, marker)) {
      marker = undefined;
    } else {
      last = line;
    }
  }

  return marker === undefined ? undefined : last;
}

function blockText(node: MarkdownNodeProps["node"]): string {
  return (node?.children ?? []).map((child) => (child.type === "text" ? child.value : "")).join("");
}

function useColoredLines(language: string, code: string, whole: boolean): CodeLines | undefined {
  const asking = whole && colorable(language, code);
  const coloring = useQuery({ ...coloringQueryOptions(language, code), enabled: asking });

  return asking ? (coloring.data ?? undefined) : undefined;
}

function CodeFence({ language, code }: { language: string; code: string }): ReactNode {
  const openTail = useContext(OpenFenceTail);
  const whole = openTail === undefined || !openTail.endsWith(code.split("\n").at(-1) ?? "");
  const suggesting = suggests(language);
  const lines = useColoredLines(language, code, whole && !suggesting);
  const rows = fenceRows(language, code);
  const heading = fenceHeading(language);

  return (
    <CodeBlock>
      <CodeBlockHeader>
        <CodeBlockTitle icon={heading.icon} mono={heading.mono}>
          {heading.title}
        </CodeBlockTitle>
        <CodeBlockActions>
          <CodeBlockCopyButton
            value={suggesting ? addedText(rows ?? []) : code}
            copy={copyThroughShell}
          />
        </CodeBlockActions>
      </CodeBlockHeader>
      <CodeBlockCode
        code={rows === undefined ? code : rows.map((row) => row.text).join("\n")}
        lines={lines}
        rows={rows?.map((row) => row.kind)}
      />
    </CodeBlock>
  );
}

function draftLink(url: string, children: ReactNode): ReactNode {
  return <DraftLink url={url}>{children}</DraftLink>;
}

function DraftLink({ url, children }: { url: string; children: ReactNode }): ReactNode {
  const openLink = useOpenLink();

  return (
    <TextLink href={url} words={undefined} onOpen={openLink}>
      {children}
    </TextLink>
  );
}

function DraftFence({ language, code }: { language: string | undefined; code: string }): ReactNode {
  const draft = draftKindOf(language ?? "");

  if (draft === undefined) return null;

  return (
    <DraftCard
      kind={draft}
      text={code}
      link={draftLink}
      copy={copyRichThroughShell}
      copyText={copyThroughShell}
    />
  );
}

export function TranscriptCodeBlock({
  className,
  node,
}: ComponentProps<"code"> & MarkdownNodeProps): ReactNode {
  const language = LANGUAGE_CLASS.exec(className ?? "")?.[1] ?? "";
  const code = blockText(node).replace(/\n$/u, "");

  if (draftKindOf(language) === undefined) return <CodeFence language={language} code={code} />;

  return <DraftFence language={language} code={code} />;
}

function TranscriptFence(props: ComponentProps<"code"> & MarkdownNodeProps): ReactNode {
  const openTail = useContext(OpenFenceTail);
  const language = LANGUAGE_CLASS.exec(props.className ?? "")?.[1] ?? "";
  const code = blockText(props.node).replace(/\n$/u, "");
  const source = <TranscriptCodeBlock {...props} />;
  const streaming = openTail !== undefined && openTail.endsWith(code.split("\n").at(-1) ?? "");

  if (language !== DIAGRAM_LANGUAGE || streaming) return source;

  return <DescriptionDiagram code={code} source={source} />;
}

export const TRANSCRIPT_CODE_AND_TABLE_COMPONENTS: MarkdownComponents = {
  code: TranscriptFence,
  inlineCode: ({ children }) => <InlineCode>{children}</InlineCode>,
  table: ({ children }) => <table>{children}</table>,
  thead: ({ children }) => <thead>{children}</thead>,
  tbody: ({ children }) => <tbody>{children}</tbody>,
  tr: ({ children }) => <tr>{children}</tr>,
  th: ({ children, style }) => <th style={style}>{children}</th>,
  td: ({ children, style }) => <td style={style}>{children}</td>,
};

export function TranscriptMarkdownSource({
  markdown,
  children,
}: {
  markdown: string;
  children: ReactNode;
}): ReactNode {
  const openTail = useMemo(() => openFenceTail(markdown), [markdown]);

  return <OpenFenceTail value={openTail}>{children}</OpenFenceTail>;
}
