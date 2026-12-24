import type { AgentPendingApproval } from "@repo/features/agent-approval-wire";
import { type AgentChangedFile, CHANGED_FILE_STATUS } from "@repo/features/agent-wire";
import { TASK_SECTION_ICON_KIND } from "@repo/features/task-section-wire";
import type { WorkspaceSandboxSetupAnswer } from "@repo/features/workspace-sandbox-setup-wire";
import { livedInAgentId, livedInTaskId } from "./ids.js";
import { LIVED_IN_REPOSITORY } from "./workspace.js";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const STORY = 33;

const STARTED_AT = Date.now() - 6 * HOUR;

export const PICTURE_COMMENTS = {
  STORY,
  TASK_ID: livedInTaskId(STORY),
  AGENT_ID: livedInAgentId(STORY),
  AGENT_TITLE: "Comment on any picture",
  STARTED_AT,
  TEST_COMMAND: "pnpm exec vitest run packages/panel/src/comments",
  TEST_WORDS: "Run the comment tests",
} as const;

export const PICTURE_COMMENTS_PATH = {
  WIRE: "packages/features/src/comment-wire.ts",
  THREADS: "packages/panel/src/comments/use-comment-threads.ts",
  REGION: "packages/panel/src/comments/picture-region.tsx",
  REGION_TEST: "packages/panel/src/comments/picture-region.test.tsx",
  PACKAGE: "packages/panel/package.json",
} as const;

const WIRE_LINES: readonly string[] = [
  'import { Schema } from "effect";',
  "",
  "export const regionSchema = Schema.Struct({",
  "  x: Schema.Number,",
  "  y: Schema.Number,",
  "  width: Schema.Number,",
  "  height: Schema.Number,",
  "});",
  "",
  "export type Region = typeof regionSchema.Type;",
  "",
  "export const commentAnchorSchema = Schema.Union([",
  "  Schema.Struct({ pageId: Schema.String }),",
  "  Schema.Struct({ attachmentId: Schema.String, region: regionSchema }),",
  "]);",
  "",
  "export type CommentAnchor = typeof commentAnchorSchema.Type;",
];

const THREADS_LINES: readonly string[] = [
  'import type { CommentAnchor } from "@repo/features/comment-wire";',
  'import { useQuery } from "@tanstack/react-query";',
  'import { commentThreadsQuery } from "./comment-queries.js";',
  "",
  "export function anchorId(anchor: CommentAnchor): string {",
  '  return "pageId" in anchor ? anchor.pageId : anchor.attachmentId;',
  "}",
  "",
  "export function useCommentThreads(anchor: CommentAnchor) {",
  "  return useQuery(commentThreadsQuery(anchorId(anchor)));",
  "}",
];

const REGION_LINES: readonly string[] = [
  'import type { Region } from "@repo/features/comment-wire";',
  'import { RegionPicker } from "@repo/ui/region-picker";',
  "",
  "type Point = { readonly x: number; readonly y: number };",
  "",
  "const inside = (at: number) => Math.min(1, Math.max(0, at));",
  "",
  "export function regionOf(from: Point, to: Point): Region {",
  "  const left = inside(Math.min(from.x, to.x));",
  "  const top = inside(Math.min(from.y, to.y));",
  "",
  "  return {",
  "    x: left,",
  "    y: top,",
  "    width: inside(Math.max(from.x, to.x)) - left,",
  "    height: inside(Math.max(from.y, to.y)) - top,",
  "  };",
  "}",
  "",
  "export function PictureRegion(props: { readonly onPick: (region: Region) => void }) {",
  "  return <RegionPicker onDrag={(from, to) => props.onPick(regionOf(from, to))} />;",
  "}",
];

const REGION_TEST_LINES: readonly string[] = [
  'import { expect, it } from "vitest";',
  'import { regionOf } from "./picture-region.js";',
  "",
  'it("keeps a drag that leaves the picture inside it", () => {',
  "  expect(regionOf({ x: 0.5, y: 0.5 }, { x: 1.4, y: -0.2 })).toEqual({",
  "    x: 0.5,",
  "    y: 0,",
  "    width: 0.5,",
  "    height: 0.5,",
  "  });",
  "});",
];

const PACKAGE_LINES: readonly string[] = [
  "{",
  '  "name": "@repo/panel",',
  '  "private": true,',
  '  "type": "module",',
  '  "scripts": { "typecheck": "tsc --project tsconfig.json" }',
  "}",
];

export const PICTURE_COMMENTS_FILES: ReadonlyMap<string, readonly string[]> = new Map([
  [PICTURE_COMMENTS_PATH.WIRE, WIRE_LINES],
  [PICTURE_COMMENTS_PATH.PACKAGE, PACKAGE_LINES],
  [PICTURE_COMMENTS_PATH.REGION_TEST, REGION_TEST_LINES],
  [PICTURE_COMMENTS_PATH.REGION, REGION_LINES],
  [PICTURE_COMMENTS_PATH.THREADS, THREADS_LINES],
]);

export function addedPatch(lines: readonly string[]): string {
  return [`@@ -0,0 +1,${lines.length} @@`, ...lines.map((line) => `+${line}`)].join("\n");
}

function changedFile(
  path: string,
  status: AgentChangedFile["status"],
  patch: string,
): AgentChangedFile {
  const lines = patch.split("\n").slice(1);

  return {
    path,
    previousPath: null,
    status,
    additions: lines.filter((line) => line.startsWith("+")).length,
    deletions: lines.filter((line) => line.startsWith("-")).length,
    patch,
    omitted: null,
  };
}

const CHANGED_FILES: readonly AgentChangedFile[] = [
  changedFile(
    PICTURE_COMMENTS_PATH.WIRE,
    CHANGED_FILE_STATUS.MODIFIED,
    [
      "@@ -9,6 +9,9 @@ export const regionSchema = Schema.Struct({",
      " ",
      " export type Region = typeof regionSchema.Type;",
      " ",
      "-export const commentAnchorSchema = Schema.Struct({ pageId: Schema.String });",
      "+export const commentAnchorSchema = Schema.Union([",
      "+  Schema.Struct({ pageId: Schema.String }),",
      "+  Schema.Struct({ attachmentId: Schema.String, region: regionSchema }),",
      "+]);",
      " ",
      " export type CommentAnchor = typeof commentAnchorSchema.Type;",
    ].join("\n"),
  ),
  changedFile(
    PICTURE_COMMENTS_PATH.THREADS,
    CHANGED_FILE_STATUS.MODIFIED,
    [
      "@@ -1,7 +1,11 @@",
      '+import type { CommentAnchor } from "@repo/features/comment-wire";',
      ' import { useQuery } from "@tanstack/react-query";',
      ' import { commentThreadsQuery } from "./comment-queries.js";',
      " ",
      "-export function useCommentThreads(pageId: string) {",
      "-  return useQuery(commentThreadsQuery(pageId));",
      "+export function anchorId(anchor: CommentAnchor): string {",
      '+  return "pageId" in anchor ? anchor.pageId : anchor.attachmentId;',
      "+}",
      "+",
      "+export function useCommentThreads(anchor: CommentAnchor) {",
      "+  return useQuery(commentThreadsQuery(anchorId(anchor)));",
      " }",
    ].join("\n"),
  ),
  changedFile(PICTURE_COMMENTS_PATH.REGION, CHANGED_FILE_STATUS.ADDED, addedPatch(REGION_LINES)),
  changedFile(
    PICTURE_COMMENTS_PATH.REGION_TEST,
    CHANGED_FILE_STATUS.ADDED,
    addedPatch(REGION_TEST_LINES),
  ),
];

const NUMBER = 15190;

export const PICTURE_COMMENTS_PULL_REQUEST = {
  number: NUMBER,
  title: "feat(panel,host): comment on any picture",
  url: `https://github.com/${LIVED_IN_REPOSITORY.VESPIN}/pull/${NUMBER}`,
  head: "agent/picture-comments",
  base: "main",
  headSha: "3f9a1c7e5b2d4f6a8c0e1b3d5f7a9c1e3b5d7f9a",
  baseSha: "8b2d4f6a0c1e3b5d7f9a1c3e5b7d9f1a3c5e7b9d",
  files: CHANGED_FILES,
  additions: CHANGED_FILES.reduce((sum, file) => sum + file.additions, 0),
  deletions: CHANGED_FILES.reduce((sum, file) => sum + file.deletions, 0),
} as const;

export const PICTURE_COMMENTS_ASKED_AT = Date.now() - 2 * MINUTE;

export const PICTURE_COMMENTS_APPROVAL: AgentPendingApproval = {
  id: "5b7d9f1a-3c5e-4a7c-9e1b-3d5f7a9c1e3b",
  toolUseId: "fixture-approval-comment-tests",
  toolName: "Bash",
  title: `Run ${PICTURE_COMMENTS.TEST_COMMAND}`,
  description: PICTURE_COMMENTS.TEST_WORDS,
  input: { command: PICTURE_COMMENTS.TEST_COMMAND, description: PICTURE_COMMENTS.TEST_WORDS },
  askedAt: PICTURE_COMMENTS_ASKED_AT + MINUTE,
  commandPrefix: ["pnpm", "exec", "vitest"],
};

export const PICTURE_COMMENTS_PORTS = [
  { port: 4983, label: "drizzle-kit studio" },
  { port: 5173, label: "vite" },
] as const;

export const PICTURE_COMMENTS_SANDBOX_SETUP: WorkspaceSandboxSetupAnswer = {
  install: null,
  setups: [],
  archives: [],
  runActions: [
    {
      repository: LIVED_IN_REPOSITORY.VESPIN,
      updatedAt: STARTED_AT,
      actions: [
        {
          id: "dev-server",
          label: "Dev server",
          command: "pnpm dev",
          icon: { kind: TASK_SECTION_ICON_KIND.GLYPH, glyph: "rocket" },
          isDefault: true,
        },
        {
          id: "tests",
          label: "Tests",
          command: "pnpm test",
          icon: { kind: TASK_SECTION_ICON_KIND.GLYPH, glyph: "flask" },
        },
        {
          id: "web-fixture",
          label: "Web fixture",
          command: "pnpm see lived-in",
          icon: { kind: TASK_SECTION_ICON_KIND.GLYPH, glyph: "layers" },
        },
        {
          id: "database-studio",
          label: "Database studio",
          command: "pnpm db:studio",
          icon: { kind: TASK_SECTION_ICON_KIND.GLYPH, glyph: "zap" },
        },
      ],
    },
  ],
};
