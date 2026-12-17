export interface SearchedTask {
  readonly name: string;
  readonly repository: string | null;
}

const WORD_BREAK = /[^\p{L}\p{N}]+/u;

const SHORTEST_SINGULAR = 2;

const TAKES_ES = /(?:s|x|z|ch|sh)$/u;

function pluralsOf(word: string): readonly string[] {
  if (word.length < SHORTEST_SINGULAR) return [];

  return TAKES_ES.test(word) ? [`${word}s`, `${word}es`] : [`${word}s`];
}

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
  const taskWords = new Set([...wordsIn(name), ...wordsIn(repository)]);
  const held = new Set([...taskWords].flatMap((word) => [word, ...pluralsOf(word)]));

  return words.every(
    (word) =>
      held.has(word) ||
      pluralsOf(word).some((plural) => taskWords.has(plural)) ||
      (wordsIn(word).length === 0 && (name.includes(word) || repository.includes(word))),
  );
}
