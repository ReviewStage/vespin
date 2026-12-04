export type ComposerSend = (words: string) => boolean;

export type ComposerSendLater = (words: string) => boolean | Promise<boolean>;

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
  act: ComposerSendLater,
): Promise<void> {
  const pressedOverWords = drawnWords.trim() !== "";
  const taken = await field.take();

  if (taken.words === "" && pressedOverWords) return;

  if (!(await act(taken.words))) taken.giveBack();
}
