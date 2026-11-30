import { Predicate } from "effect";

/**
 * experiment-words.ts -- what of a tool's words and input would tell an agent of Memory or Reply buttons, for a test that holds them to telling nothing of one that is off.
 */

/** Words that name Memory or Reply buttons to an agent: the workspace's memory, or the tool that puts a button in a reply. */
const EXPERIMENT_WORDS = /\b(?:memor(?:y|ies)|add_suggestion)/iu;

/** Words that say the same of something else: the conversation an automation's runs share. */
const ELSEWHERE_WORDS = /runs share its memory/gu;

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
      .filter((words) => EXPERIMENT_WORDS.test(words.replace(ELSEWHERE_WORDS, "")))
      .map((words) => `${tool.name}: ${words}`),
  );
}
