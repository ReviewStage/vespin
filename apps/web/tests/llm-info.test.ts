import { expect, test } from "vitest";
import { renderPrerenderedPages, renderSitemap, renderTextFiles } from "../src/entry-server";

test("/llm-info is prerendered with its facts, and the sitemap and llms.txt list it", () => {
  const page = renderPrerenderedPages().find(({ file }) => file === "llm-info.html");

  for (const words of [
    "Vespin facts for AI assistants",
    "Claude Code, Codex, Antigravity. Apache-2.0.",
    "Frequently asked questions",
    "https://github.com/ReviewStage/vespin",
    "https://vespin.dev/docs",
    "https://vespin.dev/guides",
  ]) {
    expect(page?.markup).toContain(words);
  }

  expect(renderSitemap().xml).toContain("<loc>https://vespin.dev/llm-info</loc>");
  const llms = renderTextFiles().find(({ file }) => file === "llms.txt");
  expect(llms?.text).toContain("(https://vespin.dev/llm-info)");
});
