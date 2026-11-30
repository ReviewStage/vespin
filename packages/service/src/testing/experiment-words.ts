import { Predicate } from "effect";

/**
 * experiment-words.ts -- what of a tool's words and input would tell an agent of Reply buttons, for a test that holds them to telling nothing of it while it is off.
 */

/** Words that name Reply buttons to an agent: the tool that puts a button in a reply. */
const EXPERIMENT_WORDS = /\badd_suggestion/iu;

/** Every string a value holds: a tool's description, and each description and string its JSON Schema names, keys aside. */
function wordsIn<Value>(value: Value): readonly string[] {
  if (Predicate.isString(value)) return [value];

  if (Array.isArray(value)) return value.flatMap(wordsIn);

  if (Predicate.isObjectOrArray(value)) return Object.values(value).flatMap(wordsIn);

  return [];
}

/** Each of the tools' words that names an experiment, as `<tool>: <words>`; none where none does. */
export function experimentWordsIn(
  tools: readonly {
    readonly name: string;
    readonly description?: string | undefined;
    readonly inputSchema: unknown;
  }[],
): readonly string[] {
  return tools.flatMap((tool) =>
    wordsIn({ description: tool.description, input: tool.inputSchema })
      .filter((words) => EXPERIMENT_WORDS.test(words))
      .map((words) => `${tool.name}: ${words}`),
  );
}
