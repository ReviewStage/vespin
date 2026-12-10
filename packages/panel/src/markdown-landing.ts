import { loadMarkdown } from "@repo/ui/markdown-load";

const DRAWS_MARKDOWN_ON_LANDING =
  /^\/[^/]+\/(?:task|agent|inbox|automations?|person|settings)(?:\/|$)/u;

export function startMarkdownForLanding(pathname: string): void {
  if (DRAWS_MARKDOWN_ON_LANDING.test(pathname)) void loadMarkdown();
}
