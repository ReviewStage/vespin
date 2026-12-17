export interface SearchedTask {
  readonly name: string;
  readonly repository: string | null;
}

const WORD_BREAK = /[^\p{L}\p{N}]+/u;

function wordsIn(text: string): readonly string[] {
  return text.toLowerCase().split(WORD_BREAK).filter(Boolean);
}

export function taskSearchWordsOf(asked: string): readonly string[] | undefined {
  const lowered = asked.trim().toLowerCase();

  if (lowered === "") return undefined;
  const words = wordsIn(lowered);

  return words.length === 0 ? [lowered] : words;
}

export function taskHoldsEachWord(task: SearchedTask, words: readonly string[]): boolean {
  const name = task.name.toLowerCase();
  const repository = task.repository?.toLowerCase() ?? "";
  const held = new Set([...wordsIn(name), ...wordsIn(repository)]);

  return words.every(
    (word) =>
      held.has(word) ||
      (wordsIn(word).length === 0 && (name.includes(word) || repository.includes(word))),
  );
}
