/**
 * task-item-box.ts -- one rule for a task-list item's box, as GFM reads one.
 *
 * A box is `[`, a space, a tab, or an `x` of either case, then `]`; only an
 * `x` is ticked. Each reader composes it into its own line pattern through
 * `.source`, so the box is spelled once.
 */

/** A task item's box, its mark the first group. */
export const TASK_ITEM_BOX = /\[([ \txX])\]/u;

/** A task item from its list marker to its box. */
const TASK_ITEM = String.raw`(?:[-*+]|\d{1,9}[.)])[ \t]+${TASK_ITEM_BOX.source}`;

/** A task item's opening at the start of the words, its mark the first group. */
export const TASK_ITEM_OPENING = new RegExp(`^${TASK_ITEM}`, "u");

/** A task item anywhere in the words. */
export const TASK_ITEM_ANYWHERE = new RegExp(TASK_ITEM, "u");
