/**
 * slack-layout.ts -- whether the window stands in the prototype's chat-app layout (`slack-frame.tsx`), asked for by `?layout=slack`.
 *
 * A module of its own, so the sidebar's parts read it without reaching the
 * frame that draws them.
 */

/** The query parameter that asks for the layout. */
const LAYOUT_PARAMETER = "layout";

/** The layouts the prototype knows. */
export const PROTOTYPE_LAYOUT = {
  SLACK: "slack",
} as const;

/**
 * Whether the address the window loaded at asked for the chat app's layout.
 * Note that it is read as the module loads, before the router's first move
 * drops the query, so the layout holds across the window's moves until a
 * reload of an address without it.
 */
const SLACK_ASKED =
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).get(LAYOUT_PARAMETER) === PROTOTYPE_LAYOUT.SLACK;

/** Whether the window stands in the chat app's layout. */
export function slackLayoutOn(): boolean {
  return SLACK_ASKED;
}
