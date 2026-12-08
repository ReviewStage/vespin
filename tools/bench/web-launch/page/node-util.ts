export const isDeepStrictEqual = <Value>(left: Value, right: Value) =>
  JSON.stringify(left) === JSON.stringify(right);

export const inspect = <Value>(value: Value) => String(value);

export default { isDeepStrictEqual, inspect };
