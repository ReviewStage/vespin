interface KeptFirst<Answer> {
  readonly kept: () => Promise<Answer>;
  readonly served: () => Promise<Answer>;
}

export async function* keptFirst<Answer extends object>({
  kept,
  served,
}: KeptFirst<Answer>): AsyncGenerator<Answer, void> {
  const held = await kept();
  const drawn = !("failure" in held);

  if (drawn) yield held;

  const answer = await served();

  if (drawn && "failure" in answer) {
    throw new Error("The service did not answer a read the device had an answer for.");
  }

  yield answer;
}
