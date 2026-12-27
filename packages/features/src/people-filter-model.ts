export const PEOPLE_FILTER_WORDS = {
  FILTER: "Filter",
  ME: "Me",
  FORMER: "Former members",
} as const;

export const FORMER_PEOPLE_KEY = "former";

interface FiledPerson {
  readonly key: string;
  readonly label: string;
}

function rankOf({ key, label }: FiledPerson): number {
  if (label === PEOPLE_FILTER_WORDS.ME) return 0;

  return key === FORMER_PEOPLE_KEY ? 2 : 1;
}

export function peopleCounted<Person extends FiledPerson>(
  filed: readonly Person[],
): readonly (Person & { readonly count: number })[] {
  const byKey = new Map<string, Person & { readonly count: number }>();

  for (const person of filed) {
    const known = byKey.get(person.key);
    byKey.set(
      person.key,
      known === undefined ? { ...person, count: 1 } : { ...known, count: known.count + 1 },
    );
  }

  return [...byKey.values()].sort(
    (one, other) => rankOf(one) - rankOf(other) || one.label.localeCompare(other.label),
  );
}
