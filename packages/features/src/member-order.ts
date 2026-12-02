export function readerFirst<Member extends { readonly userId: string; readonly name: string }>(
  members: readonly Member[],
  readerId: string | undefined,
): readonly Member[] {
  return [...members].sort(
    (one, other) =>
      Number(other.userId === readerId) - Number(one.userId === readerId) ||
      one.name.localeCompare(other.name),
  );
}
