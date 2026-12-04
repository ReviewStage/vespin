import { Option, Schema } from "effect";
import { lineWatcher } from "./line-watcher";

const HELPER_LINE_KIND = {
  SETTINGS: "settings",
  SYMBOLS: "symbols",
} as const;

const SETTINGS_WINDOW = Schema.Struct({
  x: Schema.Finite,
  y: Schema.Finite,
  width: Schema.Finite,
  height: Schema.Finite,
  front: Schema.Boolean,
});

export type SettingsWindow = typeof SETTINGS_WINDOW.Type;

const HELPER_LINE = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal(HELPER_LINE_KIND.SETTINGS),
    window: Schema.NullOr(SETTINGS_WINDOW),
  }),
  Schema.Struct({
    kind: Schema.Literal(HELPER_LINE_KIND.SYMBOLS),
    symbols: Schema.Record(Schema.String, Schema.String),
  }),
]);

type HelperLine = typeof HELPER_LINE.Type;

const decodeLine = Schema.decodeUnknownOption(Schema.fromJsonString(HELPER_LINE));

export interface PermissionGuideHelper {
  watch(onSettings: (window: SettingsWindow | null) => void): void;
  unwatch(): void;
  symbols(edge: number, names: readonly string[]): Promise<Readonly<Record<string, string>>>;
  stop(): void;
}

export function permissionGuideHelper(): PermissionGuideHelper {
  let watching: ((window: SettingsWindow | null) => void) | undefined;
  const awaitingSymbols: ((symbols: Readonly<Record<string, string>>) => void)[] = [];

  const heard = (line: HelperLine): void => {
    if (line.kind === HELPER_LINE_KIND.SETTINGS) {
      watching?.(line.window);

      return;
    }

    awaitingSymbols.shift()?.(line.symbols);
  };

  const helper = lineWatcher<HelperLine>({
    binary: "mac-permission-guide",
    input: "pipe",
    parse: (line) => Option.getOrUndefined(decodeLine(line)),
    onState: heard,
    onUnavailable: () => {
      for (const resolve of awaitingSymbols.splice(0)) resolve({});
      watching?.(null);
    },
  });

  let started = false;

  const send = (line: string): boolean => {
    if (!started) {
      started = true;
      helper.start();
    }

    return helper.send(line);
  };

  return {
    watch(onSettings) {
      watching = onSettings;
      send("watch");
    },
    unwatch() {
      watching = undefined;
      send("unwatch");
    },
    symbols(edge, names) {
      return new Promise((resolve) => {
        awaitingSymbols.push(resolve);

        if (!send(`symbols ${edge} ${names.join(" ")}`)) {
          awaitingSymbols.pop();
          resolve({});
        }
      });
    },
    stop() {
      helper.stop();
    },
  };
}
