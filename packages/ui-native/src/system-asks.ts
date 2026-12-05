import { Alert, Share } from "react-native";

const CANCEL = { LABEL: "Cancel", STYLE: "cancel" } as const;

export interface NameAsk {
  readonly title: string;
  readonly act: string;
  readonly name: string;
  readonly onName: (name: string) => void;
}

export const WORDS_KIND = {
  NAME: "name",
  EMAIL: "email",
  URL: "url",
} as const;

export type WordsKind = (typeof WORDS_KIND)[keyof typeof WORDS_KIND];

const KEYBOARD = {
  [WORDS_KIND.NAME]: "default",
  [WORDS_KIND.EMAIL]: "email-address",
  [WORDS_KIND.URL]: "url",
} as const satisfies Record<WordsKind, string>;

export interface WordsAct {
  readonly label: string;
  readonly onWords: (words: string) => void;
  readonly takesBlank?: boolean | undefined;
}

export interface WordsAsk {
  readonly title: string;
  readonly message?: string | undefined;
  readonly initial?: string | undefined;
  readonly kind: WordsKind;
  readonly acts: readonly WordsAct[];
  readonly onClosed?: (() => void) | undefined;
}

export function askForWords({
  title,
  message,
  initial = "",
  kind,
  acts,
  onClosed,
}: WordsAsk): void {
  Alert.prompt(
    title,
    message,
    [
      { text: CANCEL.LABEL, style: CANCEL.STYLE, onPress: () => onClosed?.() },
      ...acts.map((act, at) => ({
        text: act.label,
        isPreferred: at === acts.length - 1,
        onPress: (typed?: string) => {
          const kept = typed?.trim() ?? "";

          if (kept !== "" || act.takesBlank === true) act.onWords(kept);
          onClosed?.();
        },
      })),
    ],
    "plain-text",
    initial,
    KEYBOARD[kind],
  );
}

export function askForName({ title, act, name, onName }: NameAsk): void {
  askForWords({
    title,
    initial: name,
    kind: WORDS_KIND.NAME,
    acts: [
      {
        label: act,
        onWords: (typed) => {
          if (typed !== name.trim()) onName(typed);
        },
      },
    ],
  });
}

export interface ChoiceAct {
  readonly label: string;
  readonly onPress: () => void;
  readonly destructive?: boolean | undefined;
}

export interface ChoiceAsk {
  readonly title: string;
  readonly message?: string | undefined;
  readonly acts: readonly ChoiceAct[];
}

export function askToChoose({ title, message, acts }: ChoiceAsk): void {
  Alert.alert(title, message, [
    ...acts.map((act, at) => ({
      text: act.label,
      style: act.destructive === true ? ("destructive" as const) : ("default" as const),
      isPreferred: at === 0,
      onPress: act.onPress,
    })),
    { text: CANCEL.LABEL, style: CANCEL.STYLE },
  ]);
}

export function shareWords(message: string): Promise<void> {
  return Share.share({ message }).then(() => undefined);
}
