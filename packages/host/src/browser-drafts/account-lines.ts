import { createStore, type ReadonlyStore, Store } from "@tanstack/store";
import { Equal, Option, Schema } from "effect";
import type { ComposerDrafts } from "../composer-drafts.js";
import { readText, writeText } from "./browser-text.js";

type Owner = string | null;

const NO_LINES: readonly never[] = [];

export interface AccountLines<Line> {
  readonly store: ReadonlyStore<readonly Line[]>;
  readonly set: (next: (now: readonly Line[]) => readonly Line[]) => void;
}

export function accountLines(drafts: ComposerDrafts) {
  const keptRevision = new Store(0);

  const reread = () => keptRevision.setState((was) => was + 1);

  function heldLines<Line>(): AccountLines<Line> {
    const all = new Store<ReadonlyMap<Owner, readonly Line[]>>(new Map());
    drafts.beside({
      adopt: (address, accountId) =>
        all.setState((lines) => {
          const theirs = lines.get(address);

          if (theirs === undefined) return lines;
          const moved = new Map(lines).set(accountId, [...(lines.get(accountId) ?? []), ...theirs]);
          moved.delete(address);

          return moved;
        }),
      forget: () => all.setState(() => new Map()),
    });
    const store = createStore((): readonly Line[] => all.state.get(drafts.owner.state) ?? NO_LINES);

    return {
      store,
      set: (next) => {
        const owner = drafts.owner.state;
        all.setState((lines) => new Map(lines).set(owner, next(lines.get(owner) ?? NO_LINES)));
      },
    };
  }

  function keptLines<Line, Kept>(spec: {
    readonly key: string;
    readonly kept: Schema.Codec<Kept, Kept>;
    readonly toKept: (line: Line) => Kept;
    readonly fromKept: (kept: Kept) => Line;
    readonly idOf: (kept: Kept) => string;
  }): AccountLines<Line> {
    const stored = Schema.fromJsonString(
      Schema.Array(Schema.Struct({ accountId: Schema.String, line: spec.kept })),
    );

    const decode = Schema.decodeUnknownOption(stored);
    const encode = Schema.encodeSync(stored);

    const decoded = (text: string | null) => ({
      text,
      entries: text === null ? [] : Option.getOrElse(decode(text), () => []),
    });

    let lastRead = decoded(null);

    const readEntries = () => {
      const text = readText(spec.key);

      if (text !== lastRead.text) lastRead = decoded(text);

      return lastRead.entries;
    };

    const writeEntries = (entries: typeof stored.Type) => {
      const text = encode(entries);

      if (writeText(spec.key, text)) lastRead = { text, entries };
    };

    const idOf = (line: Line) => spec.idOf(spec.toKept(line));
    const held = new Store<ReadonlyMap<string, Line>>(new Map());
    const unowned = new Store<readonly Line[]>(NO_LINES);
    drafts.beside({
      adopt: () => undefined,
      forget: () => {
        held.setState(() => new Map());
        unowned.setState(() => NO_LINES);
      },
    });

    const read = (owner: Owner, lines: ReadonlyMap<string, Line>): readonly Line[] =>
      owner === null
        ? unowned.state
        : readEntries()
            .filter((entry) => entry.accountId === owner)
            .map(({ line: kept }) => {
              const was = lines.get(spec.idOf(kept));

              return was !== undefined && Equal.equals(spec.toKept(was), kept)
                ? was
                : spec.fromKept(kept);
            });

    let last: readonly Line[] = NO_LINES;

    const store = createStore((): readonly Line[] => {
      void keptRevision.state;
      const next = read(drafts.owner.state, held.state);

      if (next.length === last.length && next.every((line, at) => line === last[at])) return last;
      last = next;

      return next;
    });

    const set = (change: (now: readonly Line[]) => readonly Line[]): void => {
      const owner = drafts.owner.state;

      if (owner === null) {
        unowned.setState(change);

        return;
      }

      const now = store.state;
      const next = change(now);
      const was = new Set(now.map(idOf));
      const changed = new Map(next.map((line) => [idOf(line), line]));
      const all = readEntries();

      const standing = all.flatMap((entry) => {
        if (entry.accountId !== owner) return [entry];
        const id = spec.idOf(entry.line);
        const line = changed.get(id);

        if (line !== undefined) return [{ accountId: owner, line: spec.toKept(line) }];

        return was.has(id) ? [] : [entry];
      });

      const kept = new Set(
        standing.flatMap((entry) => (entry.accountId === owner ? [spec.idOf(entry.line)] : [])),
      );

      const added = next
        .filter((line) => !was.has(idOf(line)) && !kept.has(idOf(line)))
        .map((line) => ({ accountId: owner, line: spec.toKept(line) }));

      writeEntries([...standing, ...added]);
      held.setState((lines) => new Map([...lines, ...changed]));
      reread();
    };

    return { store, set };
  }

  return { heldLines, keptLines, reread };
}
