export function personalNameOf(typed: string): string | null {
  return typed.trim() || null;
}

export function personalNameChange(
  typed: string | undefined,
  standing: string | null | undefined,
): string | null | undefined {
  if (typed === undefined) return undefined;
  const next = personalNameOf(typed);

  return next === (standing ?? null) ? undefined : next;
}
