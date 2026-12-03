export type ComposerSend = (words: string) => boolean;

export interface TakenWords {
  readonly words: string;
  readonly giveBack: () => void;
}

export interface TakingField {
  readonly take: () => Promise<TakenWords>;
}

export async function pressSend(
  field: TakingField,
  drawnWords: string,
  act: ComposerSend,
): Promise<void> {
  const pressedOverWords = drawnWords.trim() !== "";
  const taken = await field.take();

  if (taken.words === "" && pressedOverWords) return;

  if (!act(taken.words)) taken.giveBack();
}
