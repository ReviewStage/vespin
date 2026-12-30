import { existsSync } from "node:fs";
import path from "node:path";

import { ARCHIVE_ALLOWED } from "../shared/archive-write-guard.ts";
import { ARROW_KEY_BASELINE, ARROW_KEY_EXEMPTIONS } from "../shared/arrow-key-guard.ts";
import { HOST_DATA_BASELINE, readHostDataBaseline } from "../shared/host-data-guard.ts";
import { HOST_READ_BASELINE, HOST_READ_BASELINE_FILE } from "../shared/host-read-guard.ts";
import { KEPT_STORAGE_BASELINE, NOT_VIEW_STORAGE } from "../shared/kept-guard.ts";
import { isDoorFile, LUCIDE_BASELINE } from "../shared/lucide-guard.ts";
import { BOX_BUILDERS } from "../shared/message-box-guard.ts";
import { OVERLAY_BASELINE } from "../shared/overlay-guard.ts";
import { PRESS_LISTENER_BASELINE } from "../shared/press-listener-guard.ts";
import { RETIRED } from "../shared/retired.ts";
import { ROW_DRAWERS } from "../shared/row-behavior-guard.ts";
import { SANDBOX_DELETERS } from "../shared/sandbox-delete-guard.ts";
import { WRITE_MUTATION_BASELINE } from "../shared/write-mutation-guard.ts";
import type { RepositoryGuard } from "./guard.ts";

interface NamedList {
  readonly name: string;
  readonly paths: readonly string[];
}

async function antiSlopListProblems(root: string): Promise<readonly string[]> {
  const lucide = { name: "lucide-baseline.json", paths: Object.keys(LUCIDE_BASELINE) };
  const keptBaseline = {
    name: "kept-storage-baseline.json",
    paths: Object.keys(KEPT_STORAGE_BASELINE),
  };
  const keptAllowed = { name: "kept-storage-allowed.json", paths: Object.keys(NOT_VIEW_STORAGE) };
  const lists: NamedList[] = [
    lucide,
    keptBaseline,
    keptAllowed,
    { name: "press-listener-baseline.json", paths: Object.keys(PRESS_LISTENER_BASELINE) },
    { name: "write-mutation-baseline.json", paths: Object.keys(WRITE_MUTATION_BASELINE) },
    { name: HOST_READ_BASELINE_FILE, paths: Object.keys(HOST_READ_BASELINE) },
    { name: "overlay-baseline.json", paths: Object.keys(OVERLAY_BASELINE) },
    ...Object.values(HOST_DATA_BASELINE).map((name) => ({
      name,
      paths: Object.keys(readHostDataBaseline(name)),
    })),
    { name: "arrow-keys.json's baseline", paths: Object.keys(ARROW_KEY_BASELINE) },
    { name: "arrow-keys.json's exemptions", paths: ARROW_KEY_EXEMPTIONS },
    { name: "row-behavior.json's drawers", paths: Object.keys(ROW_DRAWERS) },
    { name: "archive-writes.json's allowed", paths: Object.keys(ARCHIVE_ALLOWED) },
    { name: "message-box.json's builders", paths: Object.keys(BOX_BUILDERS) },
    { name: "sandbox-deletes.json's deleters", paths: Object.keys(SANDBOX_DELETERS) },
    ...RETIRED.map((retirement) => ({
      name: `retired/${retirement.file}'s baseline`,
      paths: Object.keys(retirement.baseline),
    })),
  ];
  const missing = lists.flatMap(({ name, paths }) =>
    paths
      .filter((file) => !existsSync(path.join(root, file)))
      .map((file) => `${name}: ${file} does not exist; delete its row`),
  );
  const shared = keptBaseline.paths
    .filter((file) => keptAllowed.paths.includes(file))
    .map((file) => `${file} is on both ${keptBaseline.name} and ${keptAllowed.name}`);
  const doors = lucide.paths
    .filter(isDoorFile)
    .map((file) => `lucide-baseline.json: ${file} is a door file, which imports Lucide uncounted`);
  return [...missing, ...shared, ...doors];
}

export const antiSlopListsGuard: RepositoryGuard = {
  holds:
    "tools/oxlint/vespin's baselines and exemptions name only files that exist, each on one list",
  problems: antiSlopListProblems,
};
