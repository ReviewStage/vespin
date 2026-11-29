/**
 * slack-layout.ts -- whether the window stands in the prototype's chat-app layout (`slack-frame.tsx`), asked for by `?layout=slack`.
 *
 * A module of its own, so the sidebar's parts read it without reaching the
 * frame that draws them.
 */

/** The query parameter that asks for the layout. */
const LAYOUT_PARAMETER = "layout";

/** The layouts the prototype knows: the chat app's throughout (round 1), and the chat app's around today's sidebar, kept as it stands (round 2). */
export const PROTOTYPE_LAYOUT = {
  SLACK: "slack",
  SLACK_SIDEBAR_KEPT: "slack-sidebar",
} as const;

export type PrototypeLayout = (typeof PROTOTYPE_LAYOUT)[keyof typeof PROTOTYPE_LAYOUT];

/**
 * Whether the address the window loaded at asked for the chat app's layout.
 * Note that it is read as the module loads, before the router's first move
 * drops the query, so the layout holds across the window's moves until a
 * reload of an address without it.
 */
const ASKED: PrototypeLayout | undefined = (() => {
  if (typeof window === "undefined") return undefined;
  const asked = new URLSearchParams(window.location.search).get(LAYOUT_PARAMETER);

  return Object.values(PROTOTYPE_LAYOUT).find((layout) => layout === asked);
})();

/** The prototype layout the window stands in, none for the app's own. */
export function prototypeLayout(): PrototypeLayout | undefined {
  return ASKED;
}

/** Whether the window stands in the chat app's layout throughout, its sidebar remade too (round 1). */
export function slackLayoutOn(): boolean {
  return ASKED === PROTOTYPE_LAYOUT.SLACK;
}

/** Whether the work's header is drawn as the chat app's conversation header: today's sidebar kept, and the rest following the chat app (round 2 on). */
export function slackHeaderOn(): boolean {
  return ASKED === PROTOTYPE_LAYOUT.SLACK_SIDEBAR_KEPT;
}
