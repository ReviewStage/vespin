import { expect, it, vi } from "vitest";
import type { AppStateSnapshot } from "./app-state.js";
import { appStateSlices, appStateStore } from "./app-state-slices.js";

const at = (version: number, updateNeeded = false): AppStateSnapshot =>
  // SAFETY: the store and these selections read only the version, the run, and the network.
  ({ version, run: { fixtureMode: false }, network: { updateNeeded } }) as AppStateSnapshot;

const selectVersion = (state: AppStateSnapshot) => state.version;
const selectNetwork = (state: AppStateSnapshot) => ({ needed: state.network.updateNeeded });

function store() {
  const waiting: (() => void)[] = [];
  const state = appStateStore((tell) => waiting.push(tell));

  return {
    state,
    waiting,
    tell: () => {
      for (const told of waiting.splice(0)) told();
    },
  };
}

it("cuts one slice for every reader of a selection, and wakes them only when it moves", () => {
  const { state, tell } = store();
  state.write(at(1));
  const slice = state.slice(selectNetwork);
  expect(state.slice(selectNetwork)).toBe(slice);

  const heard = vi.fn<() => void>();
  slice.subscribe(heard);
  const first = slice.now();
  tell();
  state.write(at(2));
  tell();
  expect(slice.now()).toBe(first);
  expect(heard).not.toHaveBeenCalled();

  state.write(at(3, true));
  tell();
  expect(slice.now()).toEqual({ needed: true });
  expect(heard).toHaveBeenCalledTimes(1);
});

it("tells a burst of writes once, with the last of them", () => {
  const { state, waiting, tell } = store();
  const slice = state.slice(selectVersion);
  const heard = vi.fn<() => void>();
  slice.subscribe(heard);
  state.write(at(1));
  state.write(at(2));
  expect(waiting).toHaveLength(1);
  tell();
  expect(heard).toHaveBeenCalledTimes(1);
  expect(slice.now()).toBe(2);
});

it("wakes a reader that drew an answer which moved back before it was told", () => {
  const { state, tell } = store();
  state.write(at(1));
  tell();
  const slice = state.slice(selectVersion);
  const heard = vi.fn<() => void>();
  slice.subscribe(heard);
  state.write(at(2));
  expect(slice.now()).toBe(2);
  state.write(at(1));
  tell();
  expect(heard).toHaveBeenCalledTimes(1);
  expect(slice.now()).toBe(1);
});

it("stops waking a reader that left, and answers nothing once the state is let go", () => {
  const { state, tell } = store();
  state.write(at(1));
  const slice = state.slice(selectVersion);
  const left = vi.fn<() => void>();
  const stayed = vi.fn<() => void>();
  const leave = slice.subscribe(left);
  slice.subscribe(stayed);
  leave();
  state.write(undefined);
  tell();
  expect(left).not.toHaveBeenCalled();
  expect(stayed).toHaveBeenCalledTimes(1);
  expect(slice.now()).toBeUndefined();
});

it("wakes every reader when one selection throws, and throws it to that selection's own reader", () => {
  const { state, tell } = store();
  state.write(at(1));

  const failing = state.slice(({ version }) => {
    if (version === 2) throw new Error("no such version");

    return version;
  });

  const other = state.slice(selectVersion);
  const heardFailing = vi.fn<() => void>();
  const heardOther = vi.fn<() => void>();
  failing.subscribe(heardFailing);
  other.subscribe(heardOther);
  tell();
  heardFailing.mockClear();
  heardOther.mockClear();

  state.write(at(2));
  tell();
  expect(heardOther).toHaveBeenCalledTimes(1);
  expect(heardFailing).toHaveBeenCalledTimes(1);
  expect(() => failing.now()).toThrow("no such version");
});

it("cuts a slice again only when an entry its selection read has moved", () => {
  const { state, tell } = store();
  state.write(at(1));
  const select = vi.fn(selectNetwork);
  const slice = state.slice(select);
  slice.subscribe(vi.fn<() => void>());
  expect(select).toHaveBeenCalledTimes(1);

  state.write(at(2));
  tell();
  expect(select).toHaveBeenCalledTimes(1);

  state.write(at(3, true));
  tell();
  expect(select).toHaveBeenCalledTimes(2);
  expect(slice.now()).toEqual({ needed: true });
});

it("cuts a fixture run's slice again at each write, for a selection that reads the stage", () => {
  const { state, tell } = store();
  const staged = { name: "first" };

  const fixture = (version: number): AppStateSnapshot => ({
    ...at(version),
    run: { ...at(version).run, fixtureMode: true },
  });

  state.write(fixture(1));
  const slice = state.slice((read) => (read.run.fixtureMode ? staged.name : undefined));
  slice.subscribe(vi.fn<() => void>());
  staged.name = "second";
  state.write(fixture(2));
  tell();
  expect(slice.now()).toBe("second");
});

it("cuts a slice again at each write, for a selection that read nothing of the document it was handed", () => {
  const { state, tell } = store();
  state.write(at(1));
  const slice = state.slice(() => state.now()?.version);
  const heard = vi.fn<() => void>();
  slice.subscribe(heard);
  state.write(at(2));
  tell();
  expect(slice.now()).toBe(2);
  expect(heard).toHaveBeenCalledTimes(1);
});

it("tells a write to no slice whose entries it left alone, however many are followed", () => {
  const networkRead = vi.fn<() => void>();

  const counted = (version: number, network: AppStateSnapshot["network"]): AppStateSnapshot =>
    Object.defineProperty(at(version), "network", {
      enumerable: true,
      get: () => {
        networkRead();

        return network;
      },
    });

  const online = at(1).network;
  let state = counted(1, online);
  const hearing = new Set<(state: AppStateSnapshot | undefined) => void>();

  const slices = appStateSlices({
    now: () => state,
    hear: (heard) => {
      hearing.add(heard);

      return () => hearing.delete(heard);
    },
  });

  const write = (next: AppStateSnapshot) => {
    state = next;

    for (const heard of [...hearing]) heard(next);
  };

  const heardNetwork = vi.fn<() => void>();
  const heardVersion = vi.fn<() => void>();

  for (let at = 0; at < 50; at += 1) {
    slices((read) => read.network.updateNeeded).subscribe(heardNetwork);
  }

  slices(selectVersion).subscribe(heardVersion);
  write(counted(2, online));
  write(counted(3, online));
  networkRead.mockClear();
  heardVersion.mockClear();

  write(counted(4, online));
  expect(heardVersion).toHaveBeenCalledTimes(1);
  expect(heardNetwork).not.toHaveBeenCalled();
  expect(networkRead.mock.calls.length).toBeLessThanOrEqual(2);

  const updating = at(5, true).network;
  write(counted(5, updating));
  expect(heardNetwork).toHaveBeenCalledTimes(50);

  networkRead.mockClear();
  write(counted(6, updating));
  expect(heardNetwork).toHaveBeenCalledTimes(50);
  expect(networkRead.mock.calls.length).toBeLessThanOrEqual(2);
});

it("wakes a reader by the entry its selection reads now, not the one it read first", () => {
  const { state, tell } = store();
  state.write(at(1));

  const slice = state.slice((read) =>
    read.network.updateNeeded === true ? read.version : undefined,
  );

  const heard = vi.fn<() => void>();
  slice.subscribe(heard);
  tell();

  for (const [version, updateNeeded, wakes] of [
    [2, false, 0],
    [3, true, 1],
    [4, true, 2],
    [5, false, 3],
    [6, false, 3],
  ] as const) {
    state.write(at(version, updateNeeded));
    tell();
    expect(heard).toHaveBeenCalledTimes(wakes);
  }
});

it("wakes a reader once its selection stops throwing, though nothing it read before moved", () => {
  const { state, tell } = store();
  state.write(at(1));

  const slice = state.slice((read) => {
    if (read.network.updateNeeded === true && read.version < 4) throw new Error("not yet");

    return read.network.updateNeeded;
  });

  const heard = vi.fn<() => void>();
  slice.subscribe(heard);
  tell();
  state.write(at(2, true));
  tell();
  state.write(at(3, true));
  tell();
  heard.mockClear();
  state.write(at(4, true));
  tell();
  expect(heard).toHaveBeenCalledTimes(1);
  expect(slice.now()).toBe(true);
});

it("tells the next write to the slices a throwing reader kept the last one from", () => {
  const { state, tell } = store();
  state.write(at(1));

  const throwing = vi.fn<() => void>(() => {
    throw new Error("reader failed");
  });

  const heard = vi.fn<() => void>();
  state.slice((read) => read.network.updateNeeded).subscribe(throwing);
  state.slice(selectNetwork).subscribe(heard);
  tell();

  state.write(at(2, true));
  expect(tell).toThrow("reader failed");
  expect(heard).not.toHaveBeenCalled();

  state.write(at(3, true));
  tell();
  expect(heard).toHaveBeenCalledTimes(1);
});

it("walks an entry once, when it moves, and not again at writes that hand over the same one", () => {
  const { state } = store();
  const reads = vi.fn<() => void>();

  const network = (reachable: boolean) => {
    const read = { online: true, reachable, hosts: { first: "up" } };

    Object.defineProperty(read.hosts, "first", {
      enumerable: true,
      get: () => {
        reads();

        return "up";
      },
    });

    return read;
  };

  state.write({ ...at(1), network: network(false) });
  const moved = { ...at(2), network: network(true) };
  state.write(moved);
  const held = state.now()?.network;
  expect(held).not.toBe(moved.network);
  expect(reads).toHaveBeenCalled();
  reads.mockClear();

  state.write({ ...moved, version: 3 });
  expect(state.now()?.version).toBe(3);
  expect(state.now()?.network).toBe(held);
  expect(reads).not.toHaveBeenCalled();

  const { network: _gone, ...without } = moved;
  // SAFETY: a delivery may take an entry out of the document.
  state.write({ ...without, version: 4 } as AppStateSnapshot);
  expect(state.now()).not.toHaveProperty("network");
});
