import { Option, Schema } from "effect";

export function readKeptOption<A>(key: string, schema: Schema.Codec<A, string>): Option.Option<A> {
  try {
    return Schema.decodeUnknownOption(schema)(window.localStorage.getItem(key));
  } catch {
    return Option.none();
  }
}

export function readKeptText(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function readKept<A>(key: string, schema: Schema.Codec<A, string>, fallback: A): A {
  return Option.getOrElse(readKeptOption(key, schema), () => fallback);
}

export function writeKept<A>(key: string, schema: Schema.Codec<A, string>, value: A): boolean {
  try {
    window.localStorage.setItem(key, Schema.encodeSync(schema)(value));

    return true;
  } catch {
    return false;
  }
}

export function writeKeptText(key: string, text: string): boolean {
  try {
    window.localStorage.setItem(key, text);

    return true;
  } catch {
    return false;
  }
}

export function forgetKept(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {}
}
