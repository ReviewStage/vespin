/**
 * status-tone.ts -- the seven tones a status is drawn in, the one list `@repo/ui` and `@repo/ui-native` both read, so a status reads in one color on the Mac, the web, and the iPhone alike.
 *
 * Each design system sets each tone's colors once, beside its own copy of
 * the palette: `@repo/ui`'s `tokens/status-tone.css` and `@repo/ui-native`'s
 * `tokens/colors.ts`. Where the app shows GitHub's own states, a pull
 * request's or an issue's, it takes GitHub's colors (merged, a closed pull
 * request's danger), because people already know them; nothing of ours is
 * merged.
 */

/** Where something stands, as its color says it. */
export const STATUS_TONE = {
  /** At rest, or ended with nothing to say: backlog, todo, draft, stopped, canceled, off. */
  NEUTRAL: "neutral",
  /** Still going, with nothing to do yet: a task in progress, running checks, the merge queue. */
  WORKING: "working",
  /** On its way up, ready in a moment: a sandbox booting. */
  STARTING: "starting",
  /** Needs a person: needs you, a review asked for, a sign-in expired. */
  ATTENTION: "attention",
  /** Finished well: a task done, an agent finished, a check passed, connected. */
  COMPLETE: "complete",
  /** GitHub's shipped: a merged pull request, an issue closed as completed. */
  MERGED: "merged",
  /** Failed, or can't go on: failed, couldn't start, conflicts, checks failing. */
  DANGER: "danger",
} as const;

export type StatusTone = (typeof STATUS_TONE)[keyof typeof STATUS_TONE];
