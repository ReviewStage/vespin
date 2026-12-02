export const ACCOUNT_LIFECYCLE = {
  IDLE: "idle",
  SIGNING_IN: "signing-in",
  SIGNING_IN_AGAIN: "signing-in-again",
  SIGNING_OUT: "signing-out",
} as const;

export type AccountLifecycleKind = (typeof ACCOUNT_LIFECYCLE)[keyof typeof ACCOUNT_LIFECYCLE];

export const ACCOUNT_LIFECYCLE_MOVES = {
  [ACCOUNT_LIFECYCLE.IDLE]: [
    ACCOUNT_LIFECYCLE.SIGNING_IN,
    ACCOUNT_LIFECYCLE.SIGNING_IN_AGAIN,
    ACCOUNT_LIFECYCLE.SIGNING_OUT,
  ],
  [ACCOUNT_LIFECYCLE.SIGNING_IN]: [ACCOUNT_LIFECYCLE.IDLE, ACCOUNT_LIFECYCLE.SIGNING_OUT],
  [ACCOUNT_LIFECYCLE.SIGNING_IN_AGAIN]: [ACCOUNT_LIFECYCLE.IDLE, ACCOUNT_LIFECYCLE.SIGNING_OUT],
  [ACCOUNT_LIFECYCLE.SIGNING_OUT]: [ACCOUNT_LIFECYCLE.IDLE, ACCOUNT_LIFECYCLE.SIGNING_OUT],
} as const satisfies Record<AccountLifecycleKind, readonly AccountLifecycleKind[]>;

export type AccountLifecycle<Payloads extends Record<AccountLifecycleKind, object>> = {
  [Kind in AccountLifecycleKind]: { readonly kind: Kind } & Payloads[Kind];
}[AccountLifecycleKind];

export function moveAccountLifecycle<Next extends { readonly kind: AccountLifecycleKind }>(
  from: { readonly kind: AccountLifecycleKind },
  next: Next,
): Next {
  const allowed: readonly AccountLifecycleKind[] = ACCOUNT_LIFECYCLE_MOVES[from.kind];

  if (!allowed.includes(next.kind)) {
    throw new Error(`Account lifecycle cannot move from ${from.kind} to ${next.kind}`);
  }

  return next;
}
