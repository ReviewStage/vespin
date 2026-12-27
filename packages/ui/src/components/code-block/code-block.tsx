import { Predicate } from "effect";
import { type ComponentProps, type ReactNode, useId, useState } from "react";
import type { CodeLines, CodeToken } from "../../code-lines.js";
import { cssCustomProperties } from "../../css.js";
import { ChevronDownIcon } from "../../icons/lucide-glyphs.js";
import {
  CodeBlockContent,
  CodeBlockFooter,
  CodeBlockLine,
  CodeBlockTitle as ShadcnCodeBlockTitle,
} from "../../shadcn/code-block.js";
import { useUntilFound } from "../../use-until-found.js";
import { CopyButton } from "../copy-button/copy-button.js";
import { OneLine } from "../one-line/one-line.js";
import { TextButton } from "../text-button/text-button.js";

export {
  CodeBlock,
  CodeBlockActions,
  CodeBlockFooter,
  CodeBlockHeader,
} from "../../shadcn/code-block.js";

type CodeBlockRow = NonNullable<ComponentProps<typeof CodeBlockLine>["variant"]>;

const CUT_LINES = 40;

const CUT_LABEL = {
  CUT: "Show all",
  WHOLE: "Show less",
} as const;

const PICKER =
  "group/picker flex min-w-0 items-center m-0 p-0 [border:0] rounded-ui-6 bg-transparent text-inherit [font:inherit] cursor-press transition-colors duration-(--ui-duration-hover) ease-plain hover:text-foreground focus-visible:text-foreground aria-expanded:text-foreground";

const PICKER_CHEVRON =
  "ms-0.5 inline-flex flex-none opacity-0 transition-opacity duration-(--ui-duration-hover) ease-plain group-hover/picker:opacity-100 group-focus-visible/picker:opacity-100 group-aria-expanded/picker:opacity-100 [&>svg]:size-caption-glyph";

function runColors({ color, lightColor }: CodeToken): React.CSSProperties | undefined {
  if (color === undefined && lightColor === undefined) return undefined;
  const colors: Record<string, string> = {};

  if (color !== undefined) colors["--ui-code-run-dark"] = color;

  if (lightColor !== undefined) colors["--ui-code-run-light"] = lightColor;

  return cssCustomProperties(colors);
}

function lineRuns(tokens: CodeLines[number]): ReactNode {
  return tokens.map((token, at) => (
    <span key={at} style={runColors(token)}>
      {token.text}
    </span>
  ));
}

export function drawnLine(text: string, tokens: CodeLines[number] | undefined): ReactNode {
  const spelled = tokens?.map((token) => token.text).join("") === text;

  return spelled && tokens !== undefined ? lineRuns(tokens) : text;
}

function TitleWords({
  icon,
  children,
}: {
  icon?: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <>
      {icon === undefined ? null : (
        <span className="mr-icon-gap inline-flex flex-none [&>svg]:size-icon-16">{icon}</span>
      )}
      {Predicate.isString(children) ? <OneLine>{children}</OneLine> : children}
    </>
  );
}

export function CodeBlockTitle({
  icon,
  mono = false,
  children,
}: {
  icon?: ReactNode;
  mono?: boolean | undefined;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <ShadcnCodeBlockTitle className={mono ? "font-mono" : "font-label text-foreground"}>
      <TitleWords icon={icon}>{children}</TitleWords>
    </ShadcnCodeBlockTitle>
  );
}

export function CodeBlockTitlePicker({
  icon,
  label,
  open,
  menuId,
  onPress,
  menu,
  children,
}: {
  icon?: ReactNode;
  label: string;
  open: boolean;
  menuId: string;
  onPress: () => void;
  menu: ReactNode;
  children: string;
}): React.JSX.Element {
  return (
    <span className="relative flex min-w-0 items-center">
      <button
        type="button"
        className={PICKER}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={onPress}
      >
        <TitleWords icon={icon}>{children}</TitleWords>
        <span className={PICKER_CHEVRON} aria-hidden="true">
          <ChevronDownIcon />
        </span>
      </button>
      {menu}
    </span>
  );
}

export function CodeBlockCopyButton({
  value,
  copy,
}: {
  value: string;
  copy: (text: string) => Promise<void>;
}): React.JSX.Element {
  return <CopyButton text={value} what="code" copy={copy} />;
}

export function CodeBlockCode({
  code,
  lines,
  rows,
  wrap,
}: {
  code: string;
  lines?: CodeLines | undefined;
  rows?: readonly CodeBlockRow[] | undefined;
  wrap?: boolean | undefined;
}): React.JSX.Element {
  const contentId = useId();
  const [whole, setWhole] = useState(false);
  const text = (rows === undefined ? code.replace(/\n$/u, "") : code).split("\n");
  const cut = text.length > CUT_LINES;
  const rest = useUntilFound<HTMLSpanElement>(cut && !whole, () => setWhole(true));
  const lead = cut ? CUT_LINES : text.length;

  const drawLines = (from: number, to: number): ReactNode => {
    if (rows === undefined && lines === undefined)
      return `${text.slice(from, to).join("\n")}${to < text.length ? "\n" : ""}` || "\n";

    return text.slice(from, to).map((words, at) => {
      const tokens = lines?.[from + at];

      return (
        <CodeBlockLine key={at} variant={rows?.[from + at]}>
          {words === "" ? "\n" : tokens === undefined ? words : lineRuns(tokens)}
        </CodeBlockLine>
      );
    });
  };

  return (
    <>
      <CodeBlockContent id={contentId} wrap={wrap}>
        {drawLines(0, lead)}
        {cut ? (
          <span ref={rest} className="block">
            {drawLines(lead, text.length)}
          </span>
        ) : null}
      </CodeBlockContent>
      {cut ? (
        <CodeBlockFooter>
          <TextButton
            aria-expanded={whole}
            aria-controls={contentId}
            onClick={() => setWhole((was) => !was)}
          >
            {whole ? CUT_LABEL.WHOLE : CUT_LABEL.CUT}
          </TextButton>
        </CodeBlockFooter>
      ) : null}
    </>
  );
}
