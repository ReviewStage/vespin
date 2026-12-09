import { selectInboxReader } from "@repo/host/app-state-reads";
import { POOL_INDEX, POOL_KIND, type PoolKindRows } from "@repo/host/pool-rows";
import { WINDOW_READ } from "@repo/host/read-window";

import { usePoolRows } from "../pool-rows.js";
import { useAppStateSlice } from "../use-app-state.js";

type DescriptionDraft = PoolKindRows[typeof POOL_KIND.DESCRIPTION_DRAFT];

const draftsByTask = new WeakMap<readonly DescriptionDraft[], Map<string, DescriptionDraft>>();

function byTask(drafts: readonly DescriptionDraft[]): Map<string, DescriptionDraft> {
  const known = draftsByTask.get(drafts);

  if (known !== undefined) return known;
  const built = new Map(drafts.map((draft) => [draft.id, draft]));
  draftsByTask.set(drafts, built);

  return built;
}

export function useDescriptionDraft(taskId: string): DescriptionDraft | undefined {
  const readerId = useAppStateSlice(selectInboxReader);
  const drafts = usePoolRows(POOL_KIND.DESCRIPTION_DRAFT, POOL_INDEX.WHOLE, readerId);

  return drafts.status === WINDOW_READ.ROWS ? byTask(drafts.rows).get(taskId) : undefined;
}
