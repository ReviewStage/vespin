import { scheduleOnce } from "@repo/runtime/effect";
import { positiveInteger } from "@repo/wire";
import { Duration, Effect, type Layer, Schedule, type Scope, Semaphore } from "effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import type * as HttpClient from "effect/http/HttpClient";
import { CALL_FAULT, type CallCredential, resolvedCredential } from "../account-call.js";
import { askHosted, type HostedClient, HostedUnanswered, hostedClient } from "../hosted-link.js";
import {
  PRODUCT_EVENT,
  PRODUCT_EVENT_BATCH_LIMIT,
  PRODUCT_EVENT_BUILD_FIELD,
  type ProductClientPlatform,
  type ProductEvent,
  type ProductEventBuild,
  type ProductEventMachine,
  type ProductEventName,
  type ProductEventPropertiesFor,
  productEventFromWire,
} from "./product-events.js";

const PRODUCT_EVENT_DEFAULTS = {
  FLUSH_INTERVAL_MS: 60_000,
  QUEUE_LIMIT: 200,
} as const;

const DAY_ACTIVE_KEY = "day";

const UNNAMED_ACCOUNT = "";

const UNKEPT_DAYS: RecordedDayStore = {
  lastRecordedDay: () => Effect.succeed(undefined),
  keepRecordedDay: () => Effect.void,
};

function utcDay(at: number): string {
  return new Date(at).toISOString().slice(0, 10);
}

export interface RecordedDay {
  readonly name: ProductEventName;
  readonly discriminator: string;
  readonly account: string;
  readonly day: string;
}

export interface RecordedDayStore {
  readonly lastRecordedDay: (
    name: ProductEventName,
    discriminator: string,
    account: string,
  ) => Effect.Effect<string | undefined>;
  readonly keepRecordedDay: (recorded: RecordedDay) => Effect.Effect<void>;
}

interface QueuedEvent {
  readonly event: ProductEvent;
  readonly account?: string | undefined;
  readonly workspaceId?: string | undefined;
  readonly recorded?: RecordedDay;
  readonly retried?: boolean;
}

export interface ProductEventSenderOptions {
  credential: CallCredential;
  confirmAccount?: (() => Effect.Effect<void>) | undefined;
  serviceBaseUrl: string;
  appVersion: string;
  packaged: boolean;
  platform: ProductClientPlatform;
  machine?: ProductEventMachine | undefined;
  workspaceId?: (() => string | undefined) | undefined;
  sends: boolean;
  capture?: ((event: ProductEvent) => void) | undefined;
  httpClient?: Layer.Layer<HttpClient.HttpClient>;
  recordedDays?: RecordedDayStore;
  now?: () => number;
  flushIntervalMs?: number;
}

export class ProductEventSender {
  readonly #hosted: HostedClient;
  readonly #client: Layer.Layer<HttpClient.HttpClient>;
  readonly #appVersion: string;
  readonly #build: ProductEventBuild;
  readonly #workspaceId: () => string | undefined;
  readonly #sends: boolean;
  readonly #capture: ((event: ProductEvent) => void) | undefined;
  readonly #now: () => number;
  readonly #flushIntervalMs: number;
  readonly #readHolder: () => Effect.Effect<string | undefined>;
  readonly #confirmAccount: () => Effect.Effect<void>;
  readonly #keptDays: RecordedDayStore;
  readonly #queue: QueuedEvent[] = [];
  #knownHolder: string | undefined;
  readonly #recordedDays = new Map<string, string>();
  #armed = false;
  readonly #gate = Semaphore.makeUnsafe(1);

  readonly #tick: Effect.Effect<void> = Effect.suspend(() =>
    Effect.andThen(this.markDayActive(), this.flush),
  );

  readonly flush: Effect.Effect<void> = Effect.suspend(() =>
    this.#gate.withPermits(1)(Effect.provide(this.#flushEffect(), this.#client)),
  );

  readonly drop: Effect.Effect<void> = Effect.sync(() => {
    this.#queue.length = 0;
  });

  private constructor(options: ProductEventSenderOptions) {
    this.#hosted = hostedClient({
      baseUrl: options.serviceBaseUrl,
      credential: options.credential,
    });
    this.#client = options.httpClient ?? FetchHttpClient.layer;
    this.#appVersion = options.appVersion;
    this.#build = {
      ...(options.appVersion === ""
        ? undefined
        : { [PRODUCT_EVENT_BUILD_FIELD.APP_VERSION]: options.appVersion }),
      [PRODUCT_EVENT_BUILD_FIELD.PACKAGED]: options.packaged,
      [PRODUCT_EVENT_BUILD_FIELD.PLATFORM]: options.platform,
      ...options.machine,
    };
    this.#workspaceId = options.workspaceId ?? (() => undefined);
    this.#sends = options.sends;
    this.#capture = options.capture;
    this.#now = options.now ?? Date.now;
    const credential = resolvedCredential(options.credential);
    this.#readHolder = () =>
      Effect.flatMap(credential, (current) =>
        current.holder === undefined ? Effect.succeed(UNNAMED_ACCOUNT) : current.holder(),
      );
    this.#confirmAccount = options.confirmAccount ?? (() => Effect.void);
    this.#keptDays = options.recordedDays ?? UNKEPT_DAYS;
    this.#flushIntervalMs = positiveInteger(
      options.flushIntervalMs,
      PRODUCT_EVENT_DEFAULTS.FLUSH_INTERVAL_MS,
    );
  }

  static make(
    options: ProductEventSenderOptions,
  ): Effect.Effect<ProductEventSender, never, Scope.Scope> {
    return Effect.gen(function* () {
      const sender = new ProductEventSender(options);

      if (options.sends) {
        yield* scheduleOnce(
          sender.#flushIntervalMs,
          Effect.repeat(sender.#tick, Schedule.spaced(Duration.millis(sender.#flushIntervalMs))),
        );
      }

      return sender;
    });
  }

  get appVersion(): string {
    return this.#appVersion;
  }

  record<Name extends ProductEventName>(
    name: Name,
    properties: ProductEventPropertiesFor<Name>,
  ): void {
    this.#enqueue(name, properties, undefined);
  }

  markDayActive(): Effect.Effect<void> {
    const name = PRODUCT_EVENT.APP_DAY_ACTIVE;
    const discriminator = DAY_ACTIVE_KEY;

    return Effect.gen({ self: this }, function* () {
      if (!this.#allowed()) return;
      const account = yield* this.#readHolder();
      this.#knownHolder = account;

      if (account === undefined) return;
      const day = utcDay(this.#now());

      if (this.#recordedDays.get(account) === day) return;
      const kept = yield* this.#keptDays.lastRecordedDay(name, discriminator, account);

      if (this.#recordedDays.get(account) === day) return;
      this.#recordedDays.set(account, day);

      if (kept === day) return;
      const recorded = { name, discriminator, account, day };
      this.#enqueue(name, { app_version: this.#appVersion }, recorded);

      if (this.#capture !== undefined) yield* this.#keptDays.keepRecordedDay(recorded);
    });
  }

  arm(): void {
    this.#armed = true;
  }

  disarm(): void {
    this.#armed = false;
    this.#queue.length = 0;
    this.#recordedDays.clear();
  }

  #allowed(): boolean {
    return this.#sends && this.#armed;
  }

  #enqueue<Name extends ProductEventName>(
    name: Name,
    properties: ProductEventPropertiesFor<Name>,
    recorded: RecordedDay | undefined,
  ): void {
    if (!this.#allowed()) return;
    const event = productEventFromWire({ name, at: this.#now(), properties });

    if (!event) return;

    if (this.#capture !== undefined) {
      this.#capture(event);

      return;
    }

    const account = recorded?.account ?? this.#knownHolder;
    this.#queue.push({
      event,
      account,
      workspaceId: this.#workspaceId(),
      ...(recorded ? { recorded } : undefined),
    });
    this.#trimQueue();
  }

  #flushEffect(): Effect.Effect<void, never, HttpClient.HttpClient> {
    return Effect.gen({ self: this }, function* () {
      if (this.#queue.length === 0) return;
      yield* this.#confirmAccount();
      const holder = yield* this.#readHolder();
      this.#holdUnder(holder);
      const queued = this.#ownCounts(this.#queue.splice(0, PRODUCT_EVENT_BATCH_LIMIT), holder);

      const shown = this.#workspaceId();
      const workspaceOf = (event: QueuedEvent) => event.workspaceId ?? shown;

      for (const workspaceId of new Set(queued.map(workspaceOf))) {
        yield* this.#send(
          queued.filter((event) => workspaceOf(event) === workspaceId),
          workspaceId,
        );
      }
    });
  }

  #holdUnder(holder: string | undefined): void {
    this.#knownHolder = holder;

    if (holder === undefined) return;

    for (const [index, queued] of this.#queue.entries()) {
      if (queued.account === undefined) this.#queue[index] = { ...queued, account: holder };
    }
  }

  #ownCounts(queued: QueuedEvent[], holder: string | undefined): QueuedEvent[] {
    if (holder === undefined) return queued;

    return queued.filter(({ account, recorded }) => {
      if (account === undefined || account === holder) return true;

      if (recorded) this.#recordedDays.delete(recorded.account);

      return false;
    });
  }

  #send(
    queued: QueuedEvent[],
    workspaceId: string | undefined,
  ): Effect.Effect<void, never, HttpClient.HttpClient> {
    return Effect.suspend(() =>
      Effect.flatMap(
        Effect.match(
          askHosted(this.#hosted.events.record, {
            events: queued.map(({ event }) => event),
            build: this.#build,
            ...(workspaceId === undefined ? undefined : { workspaceId }),
          }),
          {
            onFailure: (failure) =>
              failure instanceof HostedUnanswered ? failure.fault : undefined,
            onSuccess: () => undefined,
          },
        ),
        (fault) => {
          if (fault === undefined) return this.#keepRecordedDays(queued);

          if (fault === CALL_FAULT.NO_CREDENTIAL) {
            this.#queue.unshift(...queued);
            this.#trimQueue();

            return Effect.void;
          }

          if (fault !== CALL_FAULT.NETWORK) return Effect.void;

          this.#queue.unshift(
            ...queued.flatMap((queuedEvent) =>
              queuedEvent.retried === true ? [] : [{ ...queuedEvent, retried: true }],
            ),
          );
          this.#trimQueue();

          return Effect.void;
        },
      ),
    );
  }

  #keepRecordedDays(queued: readonly QueuedEvent[]): Effect.Effect<void> {
    return Effect.forEach(
      queued,
      ({ recorded }) => (recorded ? this.#keptDays.keepRecordedDay(recorded) : Effect.void),
      { discard: true },
    );
  }

  #trimQueue(): void {
    const over = this.#queue.length - PRODUCT_EVENT_DEFAULTS.QUEUE_LIMIT;

    if (over > 0) this.#queue.splice(0, over);
  }
}
