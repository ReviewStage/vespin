import { readdir } from "node:fs/promises";
import { join } from "node:path";
import {
  PULL_REQUEST_CHAPTERS_READ,
  REPOSITORY_PULL_REQUEST_CHAPTERS_READ,
} from "@repo/features/pull-request-chapters-live";
import { Predicate } from "effect";
import type { BoundLiveRead } from "../live/live-read-binding.js";

const READS_FOLDER = join(import.meta.dirname, "../live/reads");

export const RETIRED_LIVE_READS: readonly string[] = [
  PULL_REQUEST_CHAPTERS_READ.name,
  REPOSITORY_PULL_REQUEST_CHAPTERS_READ.name,
];

function isBoundRead(value: unknown): value is BoundLiveRead {
  return (
    Predicate.hasProperty(value, "declaration") &&
    Predicate.hasProperty(value, "reads") &&
    Predicate.hasProperty(value, "statements")
  );
}

export async function boundLiveReads(): Promise<readonly BoundLiveRead[]> {
  const files = (await readdir(READS_FOLDER)).filter(
    (file) => file.endsWith(".ts") && !file.endsWith(".test.ts"),
  );

  const modules: readonly object[] = await Promise.all(
    files.map((file) => import(join(READS_FOLDER, file))),
  );

  return modules.flatMap((module) => Object.values(module).filter(isBoundRead));
}
