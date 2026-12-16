import { Clock, Duration, Effect } from "effect";
import type { Kept } from "./github-fetch.js";
import { type GitHubHold, GitHubHoldStore } from "./github-hold-store.js";
import {
  type GitHubIdentity,
  type GitHubIdentityKind,
  type GitHubRateScope,
  IDENTITY_KIND,
} from "./github-identity.js";

const RATE = {
  MINIMUM_HOLD: Duration.minutes(1),
  MAXIMUM_HOLD: Duration.minutes(15),
  SHARED_READ_FOR: Duration.seconds(5),
} as const;

interface LocalHold {
  readonly until: number;
  readonly strikes: number;
}

export interface HoldState {
  readonly scope: GitHubRateScope;
  local: LocalHold | undefined;
  shared: { readonly readAt: number; readonly hold: LocalHold | undefined } | undefined;
}

interface RateHeaders {
  readonly resource: string | undefined;
  readonly limit: number;
  readonly remaining: number;
  readonly reset: number;
}

export interface IdentityState {
  readonly identity: GitHubIdentity;
  readonly own: HoldState;
  readonly secondary: HoldState;
  rate: RateHeaders | undefined;
  readonly kept: Kept;
}

export type AnswerHeaders = Readonly<Record<string, string | number | undefined>>;

export interface RouteOf {
  readonly method: string;
  readonly url: string;
}

function heldUntilText(until: number): string {
  const date = new Date(until);

  return Number.isNaN(date.getTime()) ? String(until) : date.toISOString();
}

export class HeldRequest extends Error {
  readonly held: { readonly identity: GitHubIdentityKind; readonly until: number };

  constructor(held: { readonly identity: GitHubIdentityKind; readonly until: number }) {
    super(
      `GitHub request failed: rate limited for the ${held.identity} identity until ${heldUntilText(held.until)}`,
    );
    this.name = "HeldRequest";
    this.held = held;
  }
}

export function holdStateOf(scope: GitHubRateScope): HoldState {
  return { scope, local: undefined, shared: undefined };
}

function loggedIdentity(identity: GitHubIdentity): Record<string, string | number> {
  return identity.kind === IDENTITY_KIND.INSTALLATION
    ? { identity: identity.kind, installationId: identity.installationId }
    : { identity: identity.kind };
}

function headerNumber(headers: AnswerHeaders, name: string): number {
  const value = headers[name];

  return value === undefined ? Number.NaN : Number(value);
}

function backoffFor(strikes: number): Duration.Duration {
  return Duration.min(Duration.times(RATE.MINIMUM_HOLD, 2 ** (strikes - 1)), RATE.MAXIMUM_HOLD);
}

function holdFor(stated: Duration.Duration | undefined, strikes: number): Duration.Duration {
  const floor = strikes === 1 ? Duration.zero : backoffFor(strikes);

  return Duration.max(stated ?? RATE.MINIMUM_HOLD, floor);
}

function waitsFor(stated: Duration.Duration | undefined): [number, ...number[]] {
  const waits: [number, ...number[]] = [Duration.toMillis(holdFor(stated, 1))];
  let strikes = 1;

  while (Duration.isLessThan(backoffFor(strikes), RATE.MAXIMUM_HOLD)) {
    strikes += 1;
    waits.push(Duration.toMillis(holdFor(stated, strikes)));
  }

  return waits;
}

function localOf(stored: GitHubHold): LocalHold {
  return { until: stored.heldUntil.getTime(), strikes: stored.strikes };
}

function unblocking<A, E>(
  statement: Effect.Effect<A, E>,
  failed: string,
): Effect.Effect<A | undefined> {
  return Effect.catch(statement, (error) =>
    Effect.as(Effect.logWarning(failed, { error: String(error) }), undefined),
  );
}

const sharedHold = Effect.fnUntraced(function* (state: HoldState, now: number) {
  const read = state.shared;

  if (read !== undefined && now - read.readAt < Duration.toMillis(RATE.SHARED_READ_FOR)) {
    return read.hold;
  }

  const store = yield* GitHubHoldStore;

  const stored = yield* unblocking(
    store.read(state.scope),
    "github: shared rate hold unread; sending",
  );

  const hold = stored === undefined ? undefined : localOf(stored);
  state.shared = { readAt: now, hold };

  return hold;
});

export const heldUntil = Effect.fnUntraced(function* (state: IdentityState) {
  const now = yield* Clock.currentTimeMillis;
  let until: number | undefined;

  for (const scope of new Set([state.own, state.secondary])) {
    const local = scope.local !== undefined && now < scope.local.until ? scope.local : undefined;
    const hold = local ?? (yield* sharedHold(scope, now));

    if (hold !== undefined && now < hold.until) until = Math.max(until ?? 0, hold.until);
  }

  return until;
});

export function recordRate(state: IdentityState, headers: AnswerHeaders): void {
  const limit = headerNumber(headers, "x-ratelimit-limit");

  if (Number.isNaN(limit)) return;
  const resource = headers["x-ratelimit-resource"];

  state.rate = {
    resource: resource === undefined ? undefined : String(resource),
    limit,
    remaining: headerNumber(headers, "x-ratelimit-remaining"),
    reset: headerNumber(headers, "x-ratelimit-reset"),
  };
}

export const refused = Effect.fnUntraced(function* (
  state: IdentityState,
  scope: HoldState,
  stated: Duration.Duration | undefined,
  route: RouteOf,
) {
  const now = yield* Clock.currentTimeMillis;
  const standing = scope.local;

  const remembered =
    standing !== undefined && standing.until + Duration.toMillis(RATE.MAXIMUM_HOLD) >= now
      ? standing
      : undefined;

  const holding = remembered !== undefined && now < remembered.until;
  const strikes = (remembered?.strikes ?? 0) + (holding ? 0 : 1);
  const until = Math.max(remembered?.until ?? 0, now + Duration.toMillis(holdFor(stated, strikes)));
  scope.local = { until, strikes };
  const store = yield* GitHubHoldStore;
  const forgottenBefore = new Date(now - Duration.toMillis(RATE.MAXIMUM_HOLD));

  const everywhere = yield* unblocking(
    store.hold(scope.scope, new Date(now), waitsFor(stated), forgottenBefore),
    "github: shared rate hold unwritten; holding this instance alone",
  );

  const shared = everywhere === undefined ? undefined : localOf(everywhere);

  if (shared !== undefined) scope.shared = { readAt: now, hold: shared };
  yield* Effect.logWarning("github: rate limited; holding requests", {
    ...loggedIdentity(state.identity),
    scope: scope.scope.kind,
    method: route.method,
    route: route.url,
    resource: state.rate?.resource,
    limit: state.rate?.limit,
    remaining: state.rate?.remaining,
    reset: state.rate?.reset,
    heldForSeconds: Math.ceil((Math.max(until, shared?.until ?? 0) - now) / 1000),
    strikes: shared?.strikes ?? strikes,
  });
});

const lifted = Effect.fnUntraced(function* (state: IdentityState, now: number) {
  for (const scope of new Set([state.own, state.secondary])) {
    if (scope.local !== undefined && now >= scope.local.until) scope.local = undefined;
    const shared = scope.shared?.hold;

    if (shared === undefined || now < shared.until) continue;
    scope.shared = { readAt: now, hold: undefined };
    const store = yield* GitHubHoldStore;
    yield* unblocking(
      store.lift(scope.scope, new Date(now)),
      "github: shared rate hold not lifted",
    );
  }
});

export const answered = Effect.fnUntraced(function* (state: IdentityState, headers: AnswerHeaders) {
  const now = yield* Clock.currentTimeMillis;
  recordRate(state, headers);
  yield* lifted(state, now);
});
