export const TASK_ITEM_BOX = /\[([ \txX])\]/u;

const TASK_ITEM = String.raw`(?:[-*+]|\d{1,9}[.)])[ \t]+${TASK_ITEM_BOX.source}`;

export const TASK_ITEM_OPENING = new RegExp(`^${TASK_ITEM}`, "u");

export const TASK_ITEM_ANYWHERE = new RegExp(TASK_ITEM, "u");
