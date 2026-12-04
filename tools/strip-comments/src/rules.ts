import { matchesGlob } from "node:path/posix";

export const KEPT_COMMENT_MARKERS: readonly RegExp[] = [
  /^#!/,
  /^\/\/\/\s*<reference\b/,
  /@ts-(expect-error|ignore|nocheck|check)\b/,
  /\b(oxlint|eslint)-(disable|enable)/,
  /\bbiome-ignore/,
  /\bprettier-ignore\b/,
  /@vitest-environment\b/,
  /[@#]__PURE__/,
  /@__NO_SIDE_EFFECTS__/,
  /@vite-ignore\b/,
  /\bwebpack[A-Z]\w*\s*:/,
  /[#@]\s*sourceMappingURL=/,
  /@jsx(ImportSource|Runtime|Frag)?\b/,
  /^#\s*shellcheck\s+\w+=/,
  /\bswiftlint:(disable|enable)\b/,
  /^#\s*syntax=/,
  /^#\s*yaml-language-server:/,
  /\bSAFETY:/,
  /\bCopyright\b|@license\b|SPDX-License-Identifier|\bLICENSE\b/,
  /^#\s*v\d+(\.\d+)*\s*$/,
  /^#\s*turnstile:/,
  /^\/\/\s*swift-tools-version:/,
  /^<!--\s*\/?boot-frame\b/,
];

export const JSDOC_TYPE_TAG =
  /@(type|param|returns?|typedef|template|satisfies|callback|property|import)\b/;

export const KNIP_TAG = /@(public|internal|beta|alpha)\b/;

export const EXCLUDED_PATHS: readonly string[] = [
  "**/node_modules/**",
  "tools/oxlint/anti-slop/**",
  "patches/**",
  "packages/database/migrations/**",
  "**/*.md",
  "**/*.mdx",
  "**/*.snap",
  "**/*.jsonl",
  "**/fixtures/**",
  "**/__fixtures__/**",
  "**/*.golden.json",
  "pnpm-lock.yaml",
  "skills-lock.json",
  "**/Podfile.lock",
  "packages/agent-runner/src/codex-protocol/**",
  "packages/brand/src/generated/**",
  "packages/features/src/generated/**",
  "packages/credentials/src/generated/**",
  "packages/features/src/slack-emoji-names.ts",
];

const GENERATED_HEADER = /@generated\b|\bdo not edit\b/i;
const HEADER_LINES = 5;

export const isKeptComment = (text: string): boolean =>
  KEPT_COMMENT_MARKERS.some((marker) => marker.test(text));

export const isExcludedPath = (path: string): boolean =>
  EXCLUDED_PATHS.some((pattern) => matchesGlob(path, pattern));

export const isGeneratedSource = (source: string): boolean =>
  GENERATED_HEADER.test(source.split("\n", HEADER_LINES).join("\n"));
