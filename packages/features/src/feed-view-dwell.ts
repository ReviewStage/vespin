/**
 * feed-view-dwell.ts -- when an Inbox feed card has been viewed, as Slack's Threads reads a thread: once it has stood in view for a second while the reader looks at the window, told once each stay.
 *
 * Every client's feed reads a card as the reader views it, and each learns
 * on its own when a card stands in view (the panel's intersection observer,
 * the phone's geometry) and whether the reader looks at the window (focus
 * and visibility, the app's being active). What they share is here: a card
 * is viewed once it has stood in view `VIEW_DWELL_MS` while looked at; time
 * away from the window never counts, so a look away starts each card's
 * second over (`restart`). A card is told viewed once each stay in view, and
 * again only once it has left and come back, or once something new
 * happened on it, its activity past the one it was told at: so a card the
 * reader marks unread while it stands stays unread until they scroll it
 * away and back.
 */

/** How long a card stands in view before it reads as viewed, in milliseconds. */
export const VIEW_DWELL_MS = 1_000;

/** How much of a card must stand in view for it to count as viewed. */
export const VIEW_SHARE = 0.5;

/** The cards in view of one feed, and when each is viewed. */
export interface FeedViewDwell {
  /** Tells it the card of `key` came into view, or left it, at `now`. */
  readonly seen: (key: string, inView: boolean, now: number) => void;
  /** Starts every card in view's second over at `now`, as the reader looks back at the window. */
  readonly restart: (now: number) => void;
  /** The cards viewed by `now`, each told once a stay, or again once its activity (`activityOf`) moved past the one it was told at; it tells them as it answers. */
  readonly viewed: (now: number, activityOf: (key: string) => number | undefined) => string[];
  /** Whether any card stands in view, so a client ticks only while one does. */
  readonly watching: () => boolean;
}

/** A feed's view dwell (the module's head), empty. */
export function feedViewDwell(): FeedViewDwell {
  // When each card in view came into view, or the reader last looked back.
  const since = new Map<string, number>();
  // The activity each card stood at as it was last told viewed, in its stay in view.
  const told = new Map<string, number | undefined>();

  return {
    seen: (key, inView, now) => {
      if (inView) {
        if (!since.has(key)) since.set(key, now);

        return;
      }

      since.delete(key);
      told.delete(key);
    },
    restart: (now) => {
      for (const key of since.keys()) since.set(key, now);
    },
    viewed: (now, activityOf) =>
      [...since].flatMap(([key, at]) => {
        if (now - at < VIEW_DWELL_MS) return [];
        const activity = activityOf(key);

        if (told.has(key) && (activity ?? 0) <= (told.get(key) ?? 0)) return [];
        told.set(key, activity);

        return [key];
      }),
    watching: () => since.size > 0,
  };
}

/** Whether a box stands in view, half of it at least, of a window `viewport` tall, by its top `y` and `height` in the window's coordinates. */
export function standsInView(y: number, height: number, viewport: number): boolean {
  if (height <= 0) return false;
  const shown = Math.min(y + height, viewport) - Math.max(y, 0);

  return shown >= height * VIEW_SHARE;
}
