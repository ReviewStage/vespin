// polyfills-core.ts -- what every JavaScript entry of the iOS app needs on Hermes, the app's and its share extension's alike: the Intl APIs Hermes lacks but dates, Web Crypto's random values and digest, the copying array methods, and the disposal symbols.

import "@formatjs/intl-getcanonicallocales/polyfill.js";
import "@formatjs/intl-locale/polyfill.js";
import "@formatjs/intl-pluralrules/polyfill.js";
import "@formatjs/intl-pluralrules/locale-data/en.js";
import "@formatjs/intl-numberformat/polyfill.js";
import "@formatjs/intl-numberformat/locale-data/en.js";
import "@formatjs/intl-listformat/polyfill.js";
import "@formatjs/intl-listformat/locale-data/en.js";
import * as Predicate from "effect/Predicate";
import { CryptoDigestAlgorithm, digest, getRandomValues, randomUUID } from "expo-crypto";

if (!("Segmenter" in Intl)) {
  Object.defineProperty(Intl, "Segmenter", {
    configurable: true,
    get: () => {
      require("@formatjs/intl-segmenter/polyfill-force.js");

      return Intl.Segmenter;
    },
  });
}

const DIGEST_ALGORITHM: ReadonlyMap<string, CryptoDigestAlgorithm> = new Map([
  ["SHA-1", CryptoDigestAlgorithm.SHA1],
  ["SHA-256", CryptoDigestAlgorithm.SHA256],
  ["SHA-384", CryptoDigestAlgorithm.SHA384],
  ["SHA-512", CryptoDigestAlgorithm.SHA512],
]);

function algorithmNamed(algorithm: AlgorithmIdentifier): CryptoDigestAlgorithm {
  const name = Predicate.isString(algorithm) ? algorithm : algorithm.name;
  const named = DIGEST_ALGORITHM.get(name.toUpperCase());

  if (named === undefined) throw new Error(`Unrecognized digest algorithm: ${name}`);

  return named;
}

if (globalThis.crypto === undefined) {
  const subtle: Pick<SubtleCrypto, "digest"> = {
    digest: (algorithm, data) => digest(algorithmNamed(algorithm), data),
  };

  // SAFETY: the host calls `getRandomValues`, `randomUUID`, and `subtle.digest` alone of `Crypto`.
  globalThis.crypto = { getRandomValues, randomUUID, subtle } as Crypto;
}

function indexWithin(length: number, index: number): number | undefined {
  const at = index < 0 ? length + index : index;

  return at >= 0 && at < length ? at : undefined;
}

if (!Predicate.isFunction(Array.prototype.toSorted)) {
  const copying = {
    toSorted<Item>(this: readonly Item[], compare?: (a: Item, b: Item) => number) {
      return [...this].sort(compare);
    },
    toReversed() {
      return [...this].reverse();
    },
    toSpliced(start: number, deleteCount?: number, ...items: unknown[]) {
      const copy = [...this];

      if (deleteCount === undefined) copy.splice(start);
      else copy.splice(start, deleteCount, ...items);

      return copy;
    },
    with<Item>(this: readonly Item[], index: number, value: Item) {
      const at = indexWithin(this.length, index);

      if (at === undefined) throw new RangeError(`Invalid index : ${index}`);
      const copy = [...this];
      copy[at] = value;

      return copy;
    },
  } satisfies Record<string, (this: readonly unknown[], ...args: never[]) => unknown[]>;

  for (const [name, method] of Object.entries(copying)) {
    Object.defineProperty(Array.prototype, name, {
      value: method,
      writable: true,
      configurable: true,
    });
  }
}

// SAFETY: the two are read-only in the lib's declaration and absent in the runtime; this writes them once.
const symbols = Symbol as Record<"dispose" | "asyncDispose", symbol | undefined>;

symbols.dispose ??= Symbol.for("Symbol.dispose");

symbols.asyncDispose ??= Symbol.for("Symbol.asyncDispose");
