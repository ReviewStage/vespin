import { LINK_PAGE } from "@repo/features/link-home";
import { scheduleOnce } from "@repo/runtime/effect";
import {
  UPDATE_FAILURE,
  UPDATE_STATUS,
  type UpdateFailure,
  type UpdateProgress,
  type UpdateSnapshot,
  type UpdateStatus,
} from "@repo/settings/update";
import { Clock, type Context, Duration, Effect, type Fiber, Schedule, Scope } from "effect";

export const UPDATE_ENDPOINT = {
  UPDATE_FEED_URL: "https://github.com/ReviewStage/vespin/releases/latest/download/",
  LATEST_RELEASE_PAGE_URL: "https://github.com/ReviewStage/vespin/releases/latest",
  CHANGELOG_PAGE_URL: LINK_PAGE.CHANGELOG,
} as const;

const UPDATE_CHECK_DEFAULTS = {
  INTERVAL_MS: 4 * 60 * 60 * 1000,
  JUST_UPDATED_FIRST_CHECK_DELAY_MS: 10_000,
  INSTALL_GRACE_MS: 2 * 60 * 1000,
  IDLE_POLL_MS: 60 * 1000,
  IDLE_AFTER_MS: 15 * 60 * 1000,
  WAKE_CHECK_SPACING_MS: 30 * 60 * 1000,
} as const;

export const INSTALL_MODE = {
  ASKED: "asked",
  IDLE: "idle",
} as const;

export type InstallMode = (typeof INSTALL_MODE)[keyof typeof INSTALL_MODE];

export interface IdleRestartReading {
  readonly enabled: boolean;
  readonly windowFocused: boolean;
  readonly screenLocked: boolean;
  readonly idleMs: number;
  readonly atStake: boolean;
}

function idleRestartDue(reading: IdleRestartReading, idleAfterMs: number): boolean {
  if (!reading.enabled || reading.windowFocused || reading.atStake) return false;

  return reading.screenLocked || reading.idleMs >= idleAfterMs;
}

const SILENT_NETWORK_ERROR_PATTERNS = [
  "net::ERR_INTERNET_DISCONNECTED",
  "net::ERR_NETWORK_CHANGED",
  "net::ERR_CONNECTION_REFUSED",
  "net::ERR_NAME_NOT_RESOLVED",
  "net::ERR_CONNECTION_TIMED_OUT",
  "net::ERR_CONNECTION_RESET",
  "ENOTFOUND",
  "ETIMEDOUT",
  "ECONNREFUSED",
  "ECONNRESET",
] as const;

function isNetworkErrorMessage(message: string): boolean {
  return SILENT_NETWORK_ERROR_PATTERNS.some((pattern) => message.includes(pattern));
}

const UPDATE_FAILURE_PATTERNS: readonly (readonly [UpdateFailure, RegExp])[] = [
  [UPDATE_FAILURE.READ_ONLY_VOLUME, /read-only volume/u],
  [UPDATE_FAILURE.SIGNATURE, /Code signature|did not pass validation/u],
  [UPDATE_FAILURE.DISK_SPACE, /ENOSPC|No space left on device|out of space|enough space/iu],
  [UPDATE_FAILURE.CHECKSUM, /checksum mismatch|downloaded file (?:digest )?is/u],
  [
    UPDATE_FAILURE.HTTP,
    /^\d{3} |HttpError|HTTP error|Update (?:check|download) failed|download answered \d{3}/u,
  ],
  [
    UPDATE_FAILURE.NETWORK,
    /net::ERR_|socket hang up|EPIPE|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|timed out|aborted by the server/u,
  ],
  [UPDATE_FAILURE.EXTRACT, /ditto:|PKZip|ZIP file not provided|locate update bundle/u],
  [
    UPDATE_FAILURE.INSTALL,
    /App Still Running|Failed to copy bundle|move bundle contents|Permissions Error|Target bundle|create temporary|lower version number|No update filepath/u,
  ],
];

function updateFailureOf(message: string): UpdateFailure | undefined {
  return UPDATE_FAILURE_PATTERNS.find(([, pattern]) => pattern.test(message))?.[0];
}

type UpdateState =
  | Exclude<
      UpdateSnapshot,
      {
        status:
          | typeof UPDATE_STATUS.CHECKING
          | typeof UPDATE_STATUS.DOWNLOADING
          | typeof UPDATE_STATUS.READY;
      }
    >
  | (Extract<UpdateSnapshot, { status: typeof UPDATE_STATUS.CHECKING }> & { asked: boolean })
  | (Extract<UpdateSnapshot, { status: typeof UPDATE_STATUS.DOWNLOADING }> & { asked: boolean })
  | (Extract<UpdateSnapshot, { status: typeof UPDATE_STATUS.READY }> & {
      installing: boolean;
      refreshing: boolean;
    });

const UPDATE_EVENT = {
  CHECK: "check",
  JOIN: "join",
  CHECKING: "checking",
  AVAILABLE: "available",
  NOT_AVAILABLE: "not-available",
  PROGRESS: "progress",
  DOWNLOADED: "downloaded",
  FAILED: "failed",
  INSTALL: "install",
  INSTALL_LAPSED: "install-lapsed",
  UPDATED: "updated",
} as const;

type UpdateEventKind = (typeof UPDATE_EVENT)[keyof typeof UPDATE_EVENT];

type UpdateEvent =
  | { kind: typeof UPDATE_EVENT.CHECK; asked: boolean }
  | { kind: typeof UPDATE_EVENT.JOIN }
  | { kind: typeof UPDATE_EVENT.CHECKING }
  | { kind: typeof UPDATE_EVENT.AVAILABLE; version: string }
  | { kind: typeof UPDATE_EVENT.NOT_AVAILABLE }
  | { kind: typeof UPDATE_EVENT.PROGRESS; progress: UpdateProgress }
  | { kind: typeof UPDATE_EVENT.DOWNLOADED; version: string }
  | { kind: typeof UPDATE_EVENT.FAILED; message: string }
  | { kind: typeof UPDATE_EVENT.INSTALL }
  | { kind: typeof UPDATE_EVENT.INSTALL_LAPSED }
  | { kind: typeof UPDATE_EVENT.UPDATED; previousVersion: string };

const UPDATE_MOVES = {
  [UPDATE_STATUS.IDLE]: [
    UPDATE_EVENT.CHECK,
    UPDATE_EVENT.CHECKING,
    UPDATE_EVENT.AVAILABLE,
    UPDATE_EVENT.DOWNLOADED,
    UPDATE_EVENT.UPDATED,
  ],
  [UPDATE_STATUS.CHECKING]: [
    UPDATE_EVENT.JOIN,
    UPDATE_EVENT.CHECKING,
    UPDATE_EVENT.AVAILABLE,
    UPDATE_EVENT.NOT_AVAILABLE,
    UPDATE_EVENT.DOWNLOADED,
    UPDATE_EVENT.FAILED,
  ],
  [UPDATE_STATUS.DOWNLOADING]: [
    UPDATE_EVENT.JOIN,
    UPDATE_EVENT.AVAILABLE,
    UPDATE_EVENT.PROGRESS,
    UPDATE_EVENT.DOWNLOADED,
    UPDATE_EVENT.FAILED,
  ],
  [UPDATE_STATUS.READY]: [
    UPDATE_EVENT.CHECK,
    UPDATE_EVENT.CHECKING,
    UPDATE_EVENT.AVAILABLE,
    UPDATE_EVENT.NOT_AVAILABLE,
    UPDATE_EVENT.DOWNLOADED,
    UPDATE_EVENT.FAILED,
    UPDATE_EVENT.INSTALL,
    UPDATE_EVENT.INSTALL_LAPSED,
  ],
  [UPDATE_STATUS.UPDATED]: [UPDATE_EVENT.CHECK, UPDATE_EVENT.CHECKING],
  [UPDATE_STATUS.ERROR]: [
    UPDATE_EVENT.CHECK,
    UPDATE_EVENT.CHECKING,
    UPDATE_EVENT.AVAILABLE,
    UPDATE_EVENT.DOWNLOADED,
  ],
} as const satisfies Record<UpdateStatus, readonly UpdateEventKind[]>;

const QUIET_EVENTS: ReadonlySet<UpdateEventKind> = new Set([
  UPDATE_EVENT.JOIN,
  UPDATE_EVENT.INSTALL,
  UPDATE_EVENT.INSTALL_LAPSED,
]);

function standingOf(state: UpdateState) {
  return { currentVersion: state.currentVersion, installSupported: state.installSupported };
}

function askedOf(state: UpdateState): boolean {
  return (
    (state.status === UPDATE_STATUS.CHECKING || state.status === UPDATE_STATUS.DOWNLOADING) &&
    state.asked
  );
}

function readyUnchanged(previous: UpdateState, next: UpdateState): boolean {
  return (
    previous.status === UPDATE_STATUS.READY &&
    next.status === UPDATE_STATUS.READY &&
    previous.latestVersion === next.latestVersion
  );
}

function transition(state: UpdateState, event: UpdateEvent): UpdateState | undefined {
  const moves: readonly UpdateEventKind[] = UPDATE_MOVES[state.status];

  if (!moves.includes(event.kind)) return undefined;
  const standing = standingOf(state);

  switch (event.kind) {
    case UPDATE_EVENT.CHECK:
      if (state.status === UPDATE_STATUS.READY)
        return state.installing || state.refreshing ? undefined : { ...state, refreshing: true };

      return { status: UPDATE_STATUS.CHECKING, ...standing, asked: event.asked };
    case UPDATE_EVENT.JOIN:
      return (state.status === UPDATE_STATUS.CHECKING ||
        state.status === UPDATE_STATUS.DOWNLOADING) &&
        !state.asked
        ? { ...state, asked: true }
        : undefined;
    case UPDATE_EVENT.CHECKING:
      if (state.status === UPDATE_STATUS.READY) return state;

      return { status: UPDATE_STATUS.CHECKING, ...standing, asked: askedOf(state) };
    case UPDATE_EVENT.AVAILABLE:
      if (state.status === UPDATE_STATUS.READY) return state;

      return {
        status: UPDATE_STATUS.DOWNLOADING,
        ...standing,
        asked: askedOf(state),
        latestVersion: event.version,
      };
    case UPDATE_EVENT.NOT_AVAILABLE:
      if (state.status === UPDATE_STATUS.READY) return { ...state, refreshing: false };

      return { status: UPDATE_STATUS.IDLE, ...standing, upToDate: true };
    case UPDATE_EVENT.PROGRESS:
      return state.status === UPDATE_STATUS.DOWNLOADING
        ? { ...state, progress: event.progress }
        : undefined;
    case UPDATE_EVENT.DOWNLOADED:
      if (state.status === UPDATE_STATUS.READY)
        return { ...state, latestVersion: event.version, refreshing: false };

      return {
        status: UPDATE_STATUS.READY,
        ...standing,
        latestVersion: event.version,
        installing: false,
        refreshing: false,
      };
    case UPDATE_EVENT.FAILED: {
      if (state.status === UPDATE_STATUS.READY && state.refreshing)
        return { ...state, refreshing: false };

      if (isNetworkErrorMessage(event.message)) {
        const idle = { status: UPDATE_STATUS.IDLE, ...standing, upToDate: false };

        return askedOf(state) ? { ...idle, unreachable: true } : idle;
      }

      const latestVersion = "latestVersion" in state ? state.latestVersion : undefined;
      const failure = updateFailureOf(event.message);

      return {
        status: UPDATE_STATUS.ERROR,
        ...standing,
        ...(latestVersion === undefined ? undefined : { latestVersion }),
        ...(failure === undefined ? undefined : { failure }),
      };
    }

    case UPDATE_EVENT.INSTALL:
      return state.status === UPDATE_STATUS.READY && !state.installing
        ? { ...state, installing: true }
        : undefined;
    case UPDATE_EVENT.INSTALL_LAPSED:
      return state.status === UPDATE_STATUS.READY && state.installing
        ? { ...state, installing: false }
        : undefined;
    case UPDATE_EVENT.UPDATED:
      return { status: UPDATE_STATUS.UPDATED, ...standing, previousVersion: event.previousVersion };
    default: {
      const unhandled: never = event;
      throw new Error(`Unhandled update event: ${JSON.stringify(unhandled)}`);
    }
  }
}

function snapshotOf(state: UpdateState): UpdateSnapshot {
  switch (state.status) {
    case UPDATE_STATUS.CHECKING:
    case UPDATE_STATUS.DOWNLOADING: {
      const { asked: _asked, ...snapshot } = state;

      return snapshot;
    }

    case UPDATE_STATUS.READY: {
      const { installing: _installing, refreshing: _refreshing, ...snapshot } = state;

      return snapshot;
    }

    default:
      return state;
  }
}

const SERVICE_LIFE = {
  UNSTARTED: "unstarted",
  STARTED: "started",
  STOPPED: "stopped",
} as const;

type ServiceLife = (typeof SERVICE_LIFE)[keyof typeof SERVICE_LIFE];

export interface UpdaterEngineEvents {
  onChecking: () => void;
  onAvailable: (version: string) => void;
  onNotAvailable: () => void;
  onProgress: (progress: UpdateProgress) => void;
  onDownloaded: (version: string) => void;
  onError: (message: string) => void;
}

export interface UpdaterEngine {
  wire(events: UpdaterEngineEvents): void;
  checkForUpdates(): Promise<void>;
  quitAndInstall(mode: InstallMode): void;
  clearCachedUpdate(): Promise<void>;
}

export function idleUpdateSnapshot(
  currentVersion: string,
  installSupported: boolean,
): Extract<UpdateSnapshot, { status: typeof UPDATE_STATUS.IDLE }> {
  return { status: UPDATE_STATUS.IDLE, currentVersion, installSupported, upToDate: false };
}

interface LastRunVersionStore {
  read(): string | undefined;
  write(version: string): void;
}

interface UpdateServiceOptions {
  currentVersion: string;
  onChange: (update: UpdateSnapshot) => void;
  engine?: UpdaterEngine | undefined;
  lastRunVersion?: LastRunVersionStore;
  intervalMs?: number;
  justUpdatedFirstCheckDelayMs?: number;
  installGraceMs?: number;
  idleRestart?: { read: () => IdleRestartReading } | undefined;
  idlePollMs?: number;
  idleAfterMs?: number;
  wakeCheckSpacingMs?: number;
  report: (line: string) => void;
}

export class UpdateService {
  static make(options: UpdateServiceOptions): Effect.Effect<UpdateService, never, Scope.Scope> {
    return Effect.gen(function* () {
      const scope = yield* Effect.scope;
      const services = yield* Effect.context<never>();

      return new UpdateService(options, scope, services);
    });
  }

  readonly #currentVersion: string;
  readonly #onChange: (update: UpdateSnapshot) => void;
  readonly #engine: UpdaterEngine | undefined;
  readonly #lastRunVersion: LastRunVersionStore | undefined;
  readonly #intervalMs: number;
  readonly #justUpdatedFirstCheckDelayMs: number;
  readonly #installGraceMs: number;
  readonly #idleRestart: { read: () => IdleRestartReading } | undefined;
  readonly #idlePollMs: number;
  readonly #idleAfterMs: number;
  readonly #wakeCheckSpacingMs: number;
  readonly #report: (line: string) => void;
  readonly #services: Context.Context<never>;
  readonly #scope: Scope.Scope;
  #state: UpdateState;
  #snapshot: UpdateSnapshot;
  #life: ServiceLife = SERVICE_LIFE.UNSTARTED;
  #repeatingCheck: Fiber.Fiber<unknown> | undefined;
  #firstCheck: Fiber.Fiber<unknown> | undefined;
  #installLapse: Fiber.Fiber<unknown> | undefined;
  #idleWatch: Fiber.Fiber<unknown> | undefined;
  #idleTriedVersion: string | undefined;
  #lastCheckAt: number | undefined;

  private constructor(
    options: UpdateServiceOptions,
    scope: Scope.Scope,
    services: Context.Context<never>,
  ) {
    this.#currentVersion = options.currentVersion;
    this.#onChange = options.onChange;
    this.#engine = options.engine;
    this.#lastRunVersion = options.lastRunVersion;
    this.#services = services;
    this.#scope = scope;
    this.#intervalMs = options.intervalMs ?? UPDATE_CHECK_DEFAULTS.INTERVAL_MS;
    this.#justUpdatedFirstCheckDelayMs =
      options.justUpdatedFirstCheckDelayMs ??
      UPDATE_CHECK_DEFAULTS.JUST_UPDATED_FIRST_CHECK_DELAY_MS;
    this.#installGraceMs = options.installGraceMs ?? UPDATE_CHECK_DEFAULTS.INSTALL_GRACE_MS;
    this.#idleRestart = options.idleRestart;
    this.#idlePollMs = options.idlePollMs ?? UPDATE_CHECK_DEFAULTS.IDLE_POLL_MS;
    this.#idleAfterMs = options.idleAfterMs ?? UPDATE_CHECK_DEFAULTS.IDLE_AFTER_MS;
    this.#wakeCheckSpacingMs =
      options.wakeCheckSpacingMs ?? UPDATE_CHECK_DEFAULTS.WAKE_CHECK_SPACING_MS;
    this.#report = options.report;
    this.#state = idleUpdateSnapshot(this.#currentVersion, this.#engine !== undefined);
    this.#snapshot = this.#state;
    this.#engine?.wire({
      onChecking: () => this.#send({ kind: UPDATE_EVENT.CHECKING }),
      onAvailable: (version) => this.#send({ kind: UPDATE_EVENT.AVAILABLE, version }),
      onNotAvailable: () => this.#send({ kind: UPDATE_EVENT.NOT_AVAILABLE }),
      onProgress: (progress) => this.#send({ kind: UPDATE_EVENT.PROGRESS, progress }),
      onDownloaded: (version) => this.#send({ kind: UPDATE_EVENT.DOWNLOADED, version }),
      onError: (message) => this.#fail(message),
    });
  }

  snapshot(): UpdateSnapshot {
    return this.#snapshot;
  }

  async check({ asked = false }: { asked?: boolean } = {}): Promise<UpdateSnapshot> {
    const engine = this.#engine;

    if (!engine) return this.#snapshot;

    if (asked && this.#send({ kind: UPDATE_EVENT.JOIN })) return this.#snapshot;

    if (!this.#send({ kind: UPDATE_EVENT.CHECK, asked })) return this.#snapshot;
    this.#lastCheckAt = this.#now();

    try {
      await engine.checkForUpdates();
    } catch (error) {
      this.#fail(error instanceof Error ? error.message : String(error));
    }

    return this.#snapshot;
  }

  install(mode: InstallMode = INSTALL_MODE.ASKED): void {
    const engine = this.#engine;

    if (!engine || !this.#send({ kind: UPDATE_EVENT.INSTALL })) return;
    engine.quitAndInstall(mode);

    const lapse = Effect.sync(() => {
      if (!this.#send({ kind: UPDATE_EVENT.INSTALL_LAPSED })) return;
      this.#report("Update install did not restart the app; the restart is offered again");
    });

    this.#installLapse?.interruptUnsafe();
    this.#installLapse = Effect.runSyncWith(this.#services)(
      Effect.provideService(scheduleOnce(this.#installGraceMs, lapse), Scope.Scope, this.#scope),
    );
  }

  start(): void {
    if (this.#life !== SERVICE_LIFE.UNSTARTED || !this.#engine) return;
    this.#life = SERVICE_LIFE.STARTED;
    const previous = this.#lastRunVersion?.read();
    const justUpdated = previous !== undefined && previous !== this.#currentVersion;

    if (previous !== this.#currentVersion) this.#lastRunVersion?.write(this.#currentVersion);

    if (justUpdated && this.#send({ kind: UPDATE_EVENT.UPDATED, previousVersion: previous })) {
      this.#report(`Updated: ${previous} -> ${this.#currentVersion}`);
    }

    const runSync = Effect.runSyncWith(this.#services);
    const work = Effect.sync(() => void this.check());
    this.#repeatingCheck = runSync(
      Effect.provideService(
        Effect.forkScoped(
          Effect.delay(
            Effect.repeat(work, Schedule.spaced(Duration.millis(this.#intervalMs))),
            Duration.millis(this.#intervalMs),
          ),
        ),
        Scope.Scope,
        this.#scope,
      ),
    );
    this.#firstCheck = runSync(
      Effect.provideService(
        scheduleOnce(justUpdated ? this.#justUpdatedFirstCheckDelayMs : 0, work),
        Scope.Scope,
        this.#scope,
      ),
    );
  }

  stop(): void {
    if (this.#life === SERVICE_LIFE.STOPPED) return;
    this.#life = SERVICE_LIFE.STOPPED;
    this.#repeatingCheck?.interruptUnsafe();
    this.#firstCheck?.interruptUnsafe();
    this.#followIdle();
  }

  woke(): void {
    if (this.#life !== SERVICE_LIFE.STARTED) return;
    const last = this.#lastCheckAt;

    if (last !== undefined && this.#now() - last < this.#wakeCheckSpacingMs) return;
    void this.check();
  }

  #now(): number {
    return Effect.runSyncWith(this.#services)(Clock.currentTimeMillis);
  }

  #idleRestartWanted(): boolean {
    const state = this.#state;

    return (
      this.#idleRestart !== undefined &&
      this.#life !== SERVICE_LIFE.STOPPED &&
      state.status === UPDATE_STATUS.READY &&
      !state.installing &&
      state.latestVersion !== this.#idleTriedVersion
    );
  }

  #followIdle(): void {
    if (!this.#idleRestartWanted()) {
      this.#idleWatch?.interruptUnsafe();
      this.#idleWatch = undefined;

      return;
    }

    if (this.#idleWatch !== undefined) return;
    const poll = Duration.millis(this.#idlePollMs);
    const look = Effect.sync(() => this.#lookIdle());
    this.#idleWatch = Effect.runSyncWith(this.#services)(
      Effect.provideService(
        Effect.forkScoped(Effect.delay(Effect.repeat(look, Schedule.spaced(poll)), poll)),
        Scope.Scope,
        this.#scope,
      ),
    );
  }

  #lookIdle(): void {
    const state = this.#state;

    if (!this.#idleRestartWanted() || state.status !== UPDATE_STATUS.READY) return;
    const reading = this.#idleRestart?.read();

    if (reading === undefined || !idleRestartDue(reading, this.#idleAfterMs)) return;
    this.#idleTriedVersion = state.latestVersion;
    this.#report(`Installing ${state.latestVersion} while the Mac is idle`);
    this.install(INSTALL_MODE.IDLE);
  }

  #fail(message: string): void {
    const failed = this.#send({ kind: UPDATE_EVENT.FAILED, message });

    if (!failed) return;

    if (this.#state.status !== UPDATE_STATUS.ERROR) {
      this.#report(`Update check could not reach the feed: ${message}`);

      return;
    }

    this.#report(`Update failed: ${message}`);
    void this.#engine?.clearCachedUpdate().catch(() => undefined);
  }

  #send(event: UpdateEvent): boolean {
    const next = transition(this.#state, event);

    if (next === undefined) return false;

    const previous = this.#state;
    this.#state = next;
    this.#followIdle();

    if (QUIET_EVENTS.has(event.kind) || readyUnchanged(previous, next)) return true;
    this.#snapshot = snapshotOf(next);

    try {
      this.#onChange(this.#snapshot);
    } catch {}

    return true;
  }
}
