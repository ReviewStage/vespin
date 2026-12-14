import { doctypeEnd } from "./page-find.js";
import { PAGE_OUTLINE_SCRIPT } from "./page-outline.js";
import { PAGE_PICK_SCRIPT, PAGE_PICK_TYPE } from "./page-pick.js";
import { PAGE_THEME_SCRIPT, type PageTheme, pageThemeMessage } from "./page-theme.js";

export const SEALED_PAGE_CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "script-src 'unsafe-inline' 'unsafe-eval'",
  "style-src 'unsafe-inline'",
  "img-src data: blob:",
  "font-src data:",
  "media-src data: blob:",
  "worker-src blob:",
  "connect-src 'none'",
  "frame-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
].join("; ");

const DEVICE_VIEWPORT = `<meta name="viewport" content="width=device-width, initial-scale=1">`;

const PAGE_PICK_BRIDGE_SCRIPT = `(() => {
  "use strict";
  addEventListener("message", (event) => {
    const said = event.data;
    if (event.source !== window || said === null || typeof said !== "object" || said.type !== ${JSON.stringify(PAGE_PICK_TYPE)} || "act" in said) return;
    window.ReactNativeWebView?.postMessage(JSON.stringify(said));
  });
})();`;

export interface SealedPageOptions {
  readonly picks?: boolean | undefined;
}

function scriptJson(value: ReturnType<typeof pageThemeMessage>): string {
  return JSON.stringify(value).replaceAll("<", "\\u003c");
}

export function sealedPageDocument(
  html: string,
  theme: PageTheme,
  { picks = false }: SealedPageOptions = {},
): string {
  const end = doctypeEnd(html);
  const policy = `<meta http-equiv="Content-Security-Policy" content="${SEALED_PAGE_CONTENT_SECURITY_POLICY}">${DEVICE_VIEWPORT}`;

  const pick = picks
    ? `<script>${PAGE_PICK_SCRIPT}</script><script>${PAGE_PICK_BRIDGE_SCRIPT}</script>`
    : "";

  const scripts = `<script>${PAGE_THEME_SCRIPT}</script><script>postMessage(${scriptJson(pageThemeMessage(theme))}, "*");</script><script>${PAGE_OUTLINE_SCRIPT}</script>${pick}`;

  return `${html.slice(0, end)}${policy}${scripts}${html.slice(end)}`;
}
