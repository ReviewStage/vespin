import type { CodeLines } from "@repo/features/tasks-view";
import type { ReactNode } from "react";
import { lineRuns } from "./code-card.js";

export const CODE_PREVIEW_LINES = 3;

const PREVIEW =
  "ui-code-preview ph-no-capture m-0 block min-w-0 font-mono text-caption leading-reading text-code [tab-size:2] [&_span]:text-code-run data-[more=true]:[mask-image:linear-gradient(to_bottom,black_calc(100%-1lh),transparent)]";

const PREVIEW_LINE =
  "ui-code-preview-line block overflow-hidden whitespace-pre [mask-image:linear-gradient(to_left,transparent,#000_var(--ui-label-fade))]";

function drawnLine(text: string, tokens: CodeLines[number] | undefined): ReactNode {
  const spelled = tokens?.map((token) => token.text).join("") === text;

  return spelled && tokens !== undefined ? lineRuns(tokens) : text;
}

export function CodePreview({
  code,
  lines,
  shown = CODE_PREVIEW_LINES,
}: {
  code: string;
  lines?: CodeLines | undefined;
  shown?: number | undefined;
}): React.JSX.Element {
  const all = code.split("\n");
  const drawn = all.slice(0, Math.max(1, shown));

  return (
    <code className={PREVIEW} data-more={all.length > drawn.length || undefined}>
      {drawn.map((text, at) => (
        <span key={at} className={PREVIEW_LINE}>
          {text === "" ? "​" : drawnLine(text, lines?.[at])}
        </span>
      ))}
    </code>
  );
}
