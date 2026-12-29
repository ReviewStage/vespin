interface KeptFirst<Answer> {
  readonly kept: () => Promise<Answer>;
  readonly served: () => Promise<Answer>;
}

export async function* keptFirst<Answer extends object>({
  kept,
  served,
}: KeptFirst<Answer>): AsyncGenerator<Answer, void> {
  const holding = kept();
  const serving = served();
  const first = await Promise.race([holding, serving]);
  const held = "failure" in first ? await holding : first;
  const drawn = !("failure" in held);

  if (drawn) yield held;

  const answer = await serving;

  if (drawn && answer === held) return;

  if (drawn && "failure" in answer) {
    throw new Error("The service did not answer a read the device had an answer for.");
  }

  yield answer;
}
