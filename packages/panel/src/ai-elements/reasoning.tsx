import { THOUGHT_LINE } from "@repo/features/agent-parts";
import {
  GLYPH_INK,
  GlyphSlot,
  LineSummary,
  TEXT_ELEMENT,
  TEXT_VARIANT,
  Text,
  useDisclosurePreviewShown,
} from "@repo/ui";
import { REPLAY_PRIVATE, ReplayPrivate } from "@repo/ui/session-replay-marks";
import { BrainIcon } from "lucide-react";
import type { ReactNode } from "react";
import { FIND_DETAIL, FindDetailFolds } from "../find-in-tab.js";
import { Fold, FoldBody, type FoldProps } from "./fold.js";

export const REASONING_BODY_CLASS = `${REPLAY_PRIVATE} mt-tight-gap mr-0 mb-0 ml-transcript-gutter text-muted-foreground`;

export const REASONING_WORDS_CLASS = "m-0 whitespace-pre-wrap wrap-anywhere";

export type ReasoningProps = Omit<FoldProps, "className">;

export function Reasoning({ children, ...props }: ReasoningProps): ReactNode {
  return (
    <FindDetailFolds>
      <Fold className="reasoning text-caption-inline" {...FIND_DETAIL} {...props}>
        {children}
      </Fold>
    </FindDetailFolds>
  );
}

export interface ReasoningTriggerProps {
  preview?: string;
}

export function ReasoningTrigger({ preview = "" }: ReasoningTriggerProps): ReactNode {
  const previewed = useDisclosurePreviewShown(true);

  return (
    <LineSummary brightens>
      <GlyphSlot ink={GLYPH_INK.INHERIT}>
        <BrainIcon />
      </GlyphSlot>
      <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.INHERIT} truncate className="flex-1">
        <span className="text-foreground">{THOUGHT_LINE}</span>
        {previewed && preview !== "" ? <ReplayPrivate>{` ${preview}`}</ReplayPrivate> : null}
      </Text>
    </LineSummary>
  );
}

export function ReasoningContent({ text }: { text: string }): ReactNode {
  return (
    <FoldBody className={REASONING_BODY_CLASS}>
      <p className={REASONING_WORDS_CLASS}>{text}</p>
    </FoldBody>
  );
}
