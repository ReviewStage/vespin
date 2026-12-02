import { PRODUCT_NAME } from "@repo/features/product-name";
import type { UnparsedWireValue } from "@repo/wire";
import { Schema } from "effect";

export const PULL_REQUEST_OPEN = {
  APP: "app",
  GITHUB: "github",
} as const;

export type PullRequestOpen = (typeof PULL_REQUEST_OPEN)[keyof typeof PULL_REQUEST_OPEN];

export const PULL_REQUEST_OPEN_LIST: readonly PullRequestOpen[] = [
  PULL_REQUEST_OPEN.APP,
  PULL_REQUEST_OPEN.GITHUB,
];

export const PULL_REQUEST_OPEN_DEFAULT = PULL_REQUEST_OPEN.APP;

export const PULL_REQUEST_OPEN_LABEL = {
  [PULL_REQUEST_OPEN.APP]: PRODUCT_NAME,
  [PULL_REQUEST_OPEN.GITHUB]: "GitHub",
} as const satisfies Record<PullRequestOpen, string>;

const readsPullRequestOpen = Schema.is(Schema.Literals(PULL_REQUEST_OPEN_LIST));

export function isPullRequestOpen(value: UnparsedWireValue): value is PullRequestOpen {
  return readsPullRequestOpen(value);
}
