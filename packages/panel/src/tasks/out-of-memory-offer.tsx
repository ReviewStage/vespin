import type { OutOfMemory } from "@repo/features/out-of-memory-wire";
import {
  OUT_OF_MEMORY_OFFER,
  outOfMemoryOffer,
  sandboxMemoryGb,
} from "@repo/features/sandbox-size";
import { managesWorkspace } from "@repo/features/workspace-role";
import { sandboxSizable } from "@repo/features/workspace-sandbox-size-wire";
import { BANNER_GLYPH, BUTTON_VARIANT, Button, NoticeCard, STATUS_TONE } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { actFailureWords } from "../act.js";
import { sandboxSizeQuery, useChooseSandboxSize } from "../workspace-sandbox-size.js";
import { useMentionDoors } from "./task-mentions.js";
import { useWordsWorkspace } from "./use-link-standing.js";

const OUT_OF_MEMORY_WORDS = {
  KILLED: "The sandbox ran out of memory.",
  USING: "Using…",
} as const;

function captionOf(offer: ReturnType<typeof outOfMemoryOffer>, standingGb: number): string {
  return offer.kind === OUT_OF_MEMORY_OFFER.RAISED
    ? `This workspace now uses ${offer.memoryGb} GB.`
    : `This workspace's sandboxes have ${standingGb} GB.`;
}

export function OutOfMemoryOffer({ outOfMemory }: { outOfMemory: OutOfMemory }): ReactNode {
  const doors = useMentionDoors();

  const workspace = useWordsWorkspace({
    taskId: doors.holder?.taskId,
    workspace: doors.place.workspace,
  });

  const manages = workspace !== undefined && managesWorkspace(workspace);
  const workspaceId = workspace?.id ?? "";
  const { data: size } = useQuery({ ...sandboxSizeQuery(workspaceId), enabled: manages });
  const choose = useChooseSandboxSize(workspaceId);

  if (!manages || size === undefined || !sandboxSizable(size)) return null;
  const offer = outOfMemoryOffer(outOfMemory.memoryGb, size.vcpus);

  if (offer.kind === OUT_OF_MEMORY_OFFER.NONE) return null;

  const action =
    offer.kind === OUT_OF_MEMORY_OFFER.RAISE ? (
      <Button
        variant={BUTTON_VARIANT.OUTLINE}
        {...(choose.isPending ? { busy: true, busyLabel: OUT_OF_MEMORY_WORDS.USING } : undefined)}
        disabled={choose.isPending}
        onClick={() => choose.mutate(offer.vcpus)}
      >
        {`Use ${offer.memoryGb} GB for this workspace`}
      </Button>
    ) : undefined;

  return (
    <div className="mt-list-gap mr-0 mb-item-gap ml-transcript-gutter" data-out-of-memory-offer="">
      <NoticeCard
        tone={STATUS_TONE.DANGER}
        glyph={<GLYPH.FAILED />}
        glyphLook={BANNER_GLYPH.MARK}
        actions={action}
        title={OUT_OF_MEMORY_WORDS.KILLED}
        line={
          <>
            {captionOf(offer, sandboxMemoryGb(size.vcpus))}
            {choose.isError ? ` ${actFailureWords(choose.error)}` : null}
          </>
        }
      />
    </div>
  );
}
