import { Option, Schema } from "effect";
import { type LineWatcher, lineWatcher } from "./line-watcher";

const HELPER_LINE_KIND = {
  SETTINGS: "settings",
  SYMBOLS: "symbols",
  OWNERS: "owners",
} as const;

const SCREEN_RECT = Schema.Struct({
  x: Schema.Finite,
  y: Schema.Finite,
  width: Schema.Finite,
  height: Schema.Finite,
});

export type ScreenRect = typeof SCREEN_RECT.Type;

const SETTINGS_WINDOW = Schema.Struct({
  x: Schema.Finite,
  y: Schema.Finite,
  width: Schema.Finite,
  height: Schema.Finite,
  front: Schema.Boolean,
  pressed: Schema.Boolean,
  list: Schema.optionalKey(Schema.NullOr(SCREEN_RECT)),
});

export type SettingsWindow = typeof SETTINGS_WINDOW.Type;

interface Watched {
  readonly settings: SettingsWindow | null;
  readonly running: boolean;
  readonly banner: ScreenRect | null;
  readonly releases: number;
}

const NOTHING_WATCHED: Watched = { settings: null, running: false, banner: null, releases: 0 };

const RESTART_AFTER_MS = 1000;

const HELPER_LINE = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal(HELPER_LINE_KIND.SETTINGS),
    window: Schema.NullOr(SETTINGS_WINDOW),
    banner: Schema.optionalKey(Schema.NullOr(SCREEN_RECT)),
    releases: Schema.optionalKey(Schema.Finite),
    running: Schema.optionalKey(Schema.Boolean),
  }),
  Schema.Struct({
    kind: Schema.Literal(HELPER_LINE_KIND.SYMBOLS),
    symbols: Schema.Record(Schema.String, Schema.String),
  }),
  Schema.Struct({
    kind: Schema.Literal(HELPER_LINE_KIND.OWNERS),
    owners: Schema.Record(Schema.String, Schema.String),
  }),
]);

type HelperLine = typeof HELPER_LINE.Type;

const NO_OWNERS: ReadonlyMap<number, string> = new Map();

function ownersOf(owners: Readonly<Record<string, string>>): ReadonlyMap<number, string> {
  return new Map(
    Object.entries(owners).flatMap(([window, owner]) => {
      const number = Number(window);

      return Number.isSafeInteger(number) ? [[number, owner] as const] : [];
    }),
  );
}

const decodeLine = Schema.decodeUnknownOption(Schema.fromJsonString(HELPER_LINE));

export interface PermissionGuideHelper {
  watch(listener: (watched: Watched) => void): () => void;
  hint(from: { x: number; y: number }, to: { x: number; y: number }, bundle: string): void;
  unhint(): void;
  symbols(edge: number, names: readonly string[]): Promise<Readonly<Record<string, string>>>;
  owners(windows: readonly number[]): Promise<ReadonlyMap<number, string>>;
  stop(): void;
}

export function permissionGuideHelper(): PermissionGuideHelper {
  const watching = new Set<(watched: Watched) => void>();
  const awaitingSymbols: ((symbols: Readonly<Record<string, string>>) => void)[] = [];
  const awaitingOwners: ((owners: ReadonlyMap<number, string>) => void)[] = [];
  let running: LineWatcher | undefined;
  let stopped = false;

  const heard = (line: HelperLine): void => {
    if (line.kind === HELPER_LINE_KIND.SETTINGS) {
      const watched = {
        settings: line.window,
        banner: line.banner ?? null,
        releases: line.releases ?? 0,
        running: line.running ?? line.window !== null,
      };

      for (const listener of watching) listener(watched);

      return;
    }

    if (line.kind === HELPER_LINE_KIND.OWNERS) {
      awaitingOwners.shift()?.(ownersOf(line.owners));

      return;
    }

    awaitingSymbols.shift()?.(line.symbols);
  };

  const ended = (): void => {
    running = undefined;

    for (const resolve of awaitingSymbols.splice(0)) resolve({});

    for (const resolve of awaitingOwners.splice(0)) resolve(NO_OWNERS);

    for (const listener of watching) listener(NOTHING_WATCHED);

    if (watching.size > 0 && !stopped) {
      setTimeout(() => {
        if (watching.size > 0) started()?.send("watch");
      }, RESTART_AFTER_MS);
    }
  };

  const started = (): LineWatcher | undefined => {
    if (stopped) return undefined;

    if (running === undefined) {
      const helper = lineWatcher<HelperLine>({
        binary: "mac-permission-guide",
        input: "pipe",
        parse: (line) => Option.getOrUndefined(decodeLine(line)),
        onState: heard,
        onUnavailable: ended,
      });

      running = helper;

      if (!helper.start()) return undefined;
    }

    return running;
  };

  return {
    watch(listener) {
      watching.add(listener);
      started()?.send("watch");

      return () => {
        if (!watching.delete(listener) || watching.size > 0) return;
        running?.send("unwatch");
      };
    },
    hint(from, to, bundle) {
      const at = [from.x, from.y, to.x, to.y].map((value) => Math.round(value));
      started()?.send(`hint ${at.join(" ")} ${bundle}`);
    },
    unhint() {
      running?.send("unhint");
    },
    symbols(edge, names) {
      return new Promise((resolve) => {
        awaitingSymbols.push(resolve);

        if (started()?.send(`symbols ${edge} ${names.join(" ")}`) !== true) {
          awaitingSymbols.splice(awaitingSymbols.indexOf(resolve), 1);
          resolve({});
        }
      });
    },
    owners(windows) {
      if (windows.length === 0) return Promise.resolve(NO_OWNERS);

      return new Promise((resolve) => {
        awaitingOwners.push(resolve);

        if (started()?.send(`owners ${windows.join(" ")}`) !== true) {
          awaitingOwners.splice(awaitingOwners.indexOf(resolve), 1);
          resolve(NO_OWNERS);
        }
      });
    },
    stop() {
      stopped = true;
      running?.stop();
      running = undefined;
    },
  };
}
