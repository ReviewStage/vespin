export const INVALIDATION_SOURCE = { SYNC: "sync", OPTIMISTIC: "optimistic" } as const;

export type InvalidationSource = (typeof INVALIDATION_SOURCE)[keyof typeof INVALIDATION_SOURCE];

export const EVERY_SCOPE = "all";

export interface InvalidationEvent {
  readonly kind: object;
  readonly scopes: ReadonlySet<string> | typeof EVERY_SCOPE;
  readonly keys: readonly string[];
  readonly source: InvalidationSource;
}

export interface InvalidationScope {
  readonly kind: object;
  readonly scopeId: string;
}

export interface Invalidations {
  readonly subscribe: (
    scopes: readonly InvalidationScope[],
    listener: (event: InvalidationEvent) => void,
  ) => () => void;
}

export interface InvalidationBus extends Invalidations {
  readonly emit: (event: InvalidationEvent) => void;
}

export interface InvalidationBusOptions {
  readonly onError?: (cause: unknown, event: InvalidationEvent) => void;
}

interface Subscription {
  readonly scopes: readonly InvalidationScope[];
  readonly listener: (event: InvalidationEvent) => void;
}

function reaches({ kind, scopes }: InvalidationEvent, scope: InvalidationScope): boolean {
  return scope.kind === kind && (scopes === EVERY_SCOPE || scopes.has(scope.scopeId));
}

function logged(cause: unknown): void {
  console.error("An invalidation listener failed.", cause);
}

export function invalidationBus({
  onError = logged,
}: InvalidationBusOptions = {}): InvalidationBus {
  const subscriptions = new Set<Subscription>();

  return {
    subscribe: (scopes, listener) => {
      const subscription = { scopes, listener };
      subscriptions.add(subscription);

      return () => {
        subscriptions.delete(subscription);
      };
    },
    emit: (event) => {
      for (const subscription of [...subscriptions]) {
        if (!subscriptions.has(subscription)) continue;
        const { scopes, listener } = subscription;

        if (!scopes.some((scope) => reaches(event, scope))) continue;

        try {
          listener(event);
        } catch (cause) {
          onError(cause, event);
        }
      }
    },
  };
}
