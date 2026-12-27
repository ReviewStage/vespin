import type { QueryClient } from "@tanstack/react-query";
import { File, Paths } from "expo-file-system";
import { appStateQuery } from "../host/app-state-query.js";
import { hostStateRootIn } from "../host/expo-file-system.js";

const WINDOW_MS = 60_000;

const RIG_FILE = `file://${hostStateRootIn(Paths.document.uri)}/rig/agent-load.json`;

const held = {
  longTasks: 0,
  longTaskMs: 0,
  longestMs: 0,
  pageDraws: 0,
  composerDraws: 0,
  changes: 0,
};

let opened = false;

export type AgentPart = "page" | "composer";

export function countAgentDraw(part: AgentPart): void {
  if (part === "page") held.pageDraws += 1;
  else held.composerDraws += 1;
}

export function measureAgentLoad(client: QueryClient): void {
  if (opened) return;
  opened = true;

  const watch = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      held.longTasks += 1;
      held.longTaskMs += entry.duration;
      held.longestMs = Math.max(held.longestMs, entry.duration);
    }
  });

  watch.observe({ type: "longtask" });
  const [key] = appStateQuery.queryKey;

  const heard = client.getQueryCache().subscribe((event) => {
    if (event.type === "updated" && event.query.queryKey[0] === key) held.changes += 1;
  });

  setTimeout(() => {
    watch.disconnect();
    heard();
    const file = new File(RIG_FILE);
    file.parentDirectory.create({ intermediates: true, idempotent: true });
    file.writeSync(JSON.stringify({ windowMs: WINDOW_MS, ...held }));
  }, WINDOW_MS);
}
