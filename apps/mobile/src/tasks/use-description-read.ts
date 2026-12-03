import {
  DESCRIPTION_HEAD_MOST,
  type DescriptionBlock,
  descriptionBlocks,
  descriptionBlocksIn,
  descriptionHeadBlocks,
} from "@repo/features/description-blocks";
import {
  joinedMarkdownTree,
  markdownSliceStarts,
  markdownSliceTree,
} from "@repo/features/markdown-slices";
import { keepMarkdownTree, markdownTreeKept } from "@repo/features/markdown-tree";
import { useEffect, useMemo, useState } from "react";

const TURN_MOST_MS = 24;

const DRAW_EVERY_MS = 150;

type SliceTree = ReturnType<typeof markdownSliceTree>;

const NO_SLICES: readonly SliceTree[] = [];

interface Landed {
  readonly body: string;
  readonly slices: readonly SliceTree[];
}

export interface DescriptionRead {
  readonly blocks: readonly DescriptionBlock[];
  readonly whole: boolean;
}

export function useDescriptionRead(body: string): DescriptionRead {
  const [landed, setLanded] = useState<Landed | undefined>(undefined);
  const short = body.length <= DESCRIPTION_HEAD_MOST || markdownTreeKept(body);
  const starts = useMemo(() => (short ? [0] : markdownSliceStarts(body)), [body, short]);
  const slices = landed?.body === body ? landed.slices : NO_SLICES;
  const whole = short || slices.length === starts.length;

  const blocks = useMemo(() => {
    if (whole) return descriptionBlocks(body);

    if (slices.length === 0) return descriptionHeadBlocks(body);

    const landedText = body.slice(0, starts[slices.length]);

    return descriptionBlocksIn(landedText, joinedMarkdownTree(slices, landedText));
  }, [body, whole, slices, starts]);

  useEffect(() => {
    if (whole) return;
    const parsed = [...slices];
    const began = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;

    const turn = () => {
      const turnBegan = Date.now();

      while (parsed.length < starts.length && Date.now() - turnBegan < TURN_MOST_MS) {
        const from = starts[parsed.length] ?? body.length;
        parsed.push(markdownSliceTree(body, from, starts[parsed.length + 1] ?? body.length));
      }

      if (parsed.length === starts.length) {
        keepMarkdownTree(body, joinedMarkdownTree(parsed, body));
        setLanded({ body, slices: parsed });
      } else if (Date.now() - began >= DRAW_EVERY_MS) {
        setLanded({ body, slices: parsed });
      } else {
        timer = setTimeout(turn, 0);
      }
    };

    timer = setTimeout(turn, 0);

    return () => clearTimeout(timer);
  }, [body, whole, slices, starts]);

  return { blocks, whole };
}
