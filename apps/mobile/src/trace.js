const SIZE = 1 << 19;
const at = new Float64Array(SIZE);
const what = new Int32Array(SIZE);
const names = [];
const byName = new Map();
const byComponent = new WeakMap();
let next = 0;
const now = () => (globalThis.performance === undefined ? 0 : globalThis.performance.now());
const idOf = (name) => {
  let id = byName.get(name);
  if (id === undefined) {
    id = names.length;
    names.push(name);
    byName.set(name, id);
  }
  return id;
};
globalThis.__trN = idOf;
globalThis.__trC = (component) => {
  let id = byComponent.get(component);
  if (id === undefined) {
    id = idOf(`<${component.displayName || component.name || "?"}>`);
    byComponent.set(component, id);
  }
  return id;
};
const put = (value) => {
  const slot = next & (SIZE - 1);
  at[slot] = now();
  what[slot] = value;
  next += 1;
};
// Who set the state: the fiber's component, and the stack once per caller.
globalThis.__trS = (fiber, how) => {
  const type = fiber.type;
  const name = type?.displayName ?? type?.name ?? type?.type?.name ?? "?";
  const stack = (new Error().stack ?? "")
    .split("\n")
    .slice(3, 9)
    .map((line) => line.trim().replace(/\(.*[/:](\d+:\d+)\)/u, "$1"));
  return idOf(`${how}:${name}|${stack.join(" < ")}`);
};
globalThis.__trB = put;
globalThis.__trE = () => put(-1);
globalThis.__trI = (name) => put(-2 - idOf(name));
globalThis.__trW = (name, call) => {
  const id = idOf(name);
  return (...given) => {
    put(id);
    try {
      return call(...given);
    } finally {
      put(-1);
    }
  };
};
globalThis.__trDump = (from, extra) => {
  const events = [];
  const end = next;
  for (let index = Math.max(0, end - SIZE); index < end; index += 1) {
    const slot = index & (SIZE - 1);
    if (at[slot] >= from) events.push(Math.round((at[slot] - from) * 1000), what[slot]);
  }
  let gc;
  try {
    gc = HermesInternal.getInstrumentedStats();
  } catch {}
  return JSON.stringify({ ...extra, from, gc, names, events });
};
