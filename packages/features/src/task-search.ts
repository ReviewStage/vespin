export interface SearchedTask {
  readonly name: string;
  readonly repository: string | null;
}

export function taskSearchWordsOf(asked: string): readonly string[] | undefined {
  const lowered = asked.trim().toLowerCase();

  if (lowered === "") return undefined;
  const words = lowered.split(/[^\p{L}\p{N}]+/u).filter(Boolean);

  return words.length === 0 ? [lowered] : words;
}

export function taskHoldsEachWord(task: SearchedTask, words: readonly string[]): boolean {
  const name = task.name.toLowerCase();
  const repository = task.repository?.toLowerCase();

  return words.every((word) => name.includes(word) || (repository?.includes(word) ?? false));
}
