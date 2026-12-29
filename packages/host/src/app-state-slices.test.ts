import { expect, it, vi } from "vitest";
import type { AppStateSnapshot } from "./app-state.js";
import { appStateStore } from "./app-state-slices.js";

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
