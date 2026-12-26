import { existsSync, realpathSync, statSync } from "node:fs";
import path from "node:path";

const LABEL = /^[\w-]+$/;

export const CONTENT_TYPES = new Map([
  [".html", "text/html"],
  [".js", "text/javascript"],
  [".css", "text/css"],
  [".wasm", "application/wasm"],
  [".map", "application/json"],
  [".json", "application/json"],
  [".svg", "image/svg+xml"],
  [".woff2", "font/woff2"],
]);

export function labeled(flags: readonly string[] | undefined): Map<string, string> {
  return new Map(
    (flags ?? []).map((flag) => {
      const at = flag.indexOf("=");

      const label = flag.slice(0, at);

      if (at < 1 || !LABEL.test(label)) {
        throw new Error(
          `expected label=value with a label of letters, digits, _ and -, got ${flag}`,
        );
      }

      return [label, flag.slice(at + 1)];
    }),
  );
}

export function say(line: string): void {
  process.stdout.write(`${line}\n`);
}

export function servedFile(dist: string, asked: string): string | undefined {
  const file = path.join(dist, asked);

  if (!existsSync(file) || !statSync(file).isFile()) return undefined;
  const real = realpathSync(file);

  return real.startsWith(`${realpathSync(dist)}${path.sep}`) ? real : undefined;
}

export function percentile(numbers: readonly number[], fraction: number): number {
  const sorted = [...numbers].sort((left, right) => left - right);

  return sorted[Math.max(0, Math.ceil(sorted.length * fraction) - 1)] ?? Number.NaN;
}
