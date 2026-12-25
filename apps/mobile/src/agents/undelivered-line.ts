import type { UndeliveredLine } from "@repo/ui-native";
import type { RefObject } from "react";
import type { UndeliveredActs } from "./use-agent-composer.js";

export function undeliveredLine({
  lineId,
  why,
  whole,
  composerStands,
  acts,
}: {
  readonly lineId: string;
  readonly why: string;
  readonly whole: boolean;
  readonly composerStands: boolean;
  readonly acts: RefObject<UndeliveredActs | undefined>;
}): UndeliveredLine {
  if (!composerStands) return { why, newThread: false };

  return {
    why,
    newThread: false,
    onRetry: whole ? () => acts.current?.retry(lineId) : undefined,
    onEdit: () => acts.current?.edit(lineId),
    onDelete: () => acts.current?.drop(lineId),
  };
}
