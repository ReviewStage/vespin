function ok<Value>(value: Value, message?: string): asserts value {
  if (!value) throw new Error(message ?? "assertion failed");
}

const same = <Value>(left: Value, right: Value) => JSON.stringify(left) === JSON.stringify(right);

export const equal = <Value>(left: Value, right: Value, message?: string) =>
  ok(left === right, message);

export const deepEqual = <Value>(left: Value, right: Value, message?: string) =>
  ok(same(left, right), message);

export const fail = (message?: string) => {
  throw new Error(message);
};

export { deepEqual as deepStrictEqual, equal as strictEqual, ok };

export default Object.assign(ok, { ok, equal, deepEqual, fail });
