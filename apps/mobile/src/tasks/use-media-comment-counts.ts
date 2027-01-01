import { ACT_KIND } from "@repo/host/acts";
import { useEffect, useState } from "react";
import { useHostActs } from "../host/host-provider.js";
import { countBatches, type OpenCounts } from "./media-comments-model.js";

const NO_COUNTS: OpenCounts = {};

async function readCounts(
  acts: ReturnType<typeof useHostActs>,
  ids: readonly string[],
): Promise<OpenCounts> {
  const answers = await Promise.all(
    countBatches(ids).map((batch) => acts[ACT_KIND.TASKS_MEDIA_COMMENT_COUNTS]({ ids: batch })),
  );

  return Object.fromEntries(
    answers.flatMap((answer) =>
      "failure" in answer
        ? []
        : Object.entries(answer.counts).map(([id, { open }]) => [id, open] as const),
    ),
  );
}

export function useMediaCommentCounts(
  ids: readonly string[],
  followed: { readonly id: string; readonly open: number } | undefined,
): OpenCounts {
  const acts = useHostActs();
  const [asked] = useState(ids);
  const [counts, setCounts] = useState(NO_COUNTS);
  const followedId = followed?.id;
  const open = followed?.open;

  useEffect(() => {
    readCounts(acts, asked)
      .then((read) => setCounts((was) => ({ ...read, ...was })))
      .catch((cause: unknown) => console.error("The comment counts were not read.", cause));
  }, [acts, asked]);

  if (followedId !== undefined && open !== undefined && counts[followedId] !== open) {
    setCounts({ ...counts, [followedId]: open });
  }

  return counts;
}
