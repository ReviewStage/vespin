import {
  GITHUB_TOKEN_CREATE_URL,
  GITHUB_TOKEN_REJECTION,
  pastedTokenFits,
} from "@repo/features/github-token-wire";
import {
  GITHUB_TOKEN_WORDS,
  githubTokenRejectionWords,
  githubTokenSaveRefusedWords,
} from "@repo/features/github-token-words";
import { ACT_KIND } from "@repo/host/acts";
import {
  footerToneOf,
  ListSection,
  PUSH_ROW_GOES,
  PushRow,
  Screen,
  SettingsForm,
  useColors,
  WORDS_LOOK,
  WordsField,
} from "@repo/ui-native";
import { openBrowserAsync } from "expo-web-browser";
import { useRef, useState } from "react";
import { useCloseSheet } from "../close-sheet.js";
import { useHostActs } from "../host/host-provider.js";
import { SheetBar } from "../sheet-bar.js";
import { useWrite } from "../use-write.js";

const SAVE = "Save";

const TOKEN_FIELD_ID = "github-token-field";

export function GitHubTokenPaste() {
  const colors = useColors();
  const acts = useHostActs();
  const write = useWrite();
  const close = useCloseSheet();
  const [pasted, setPasted] = useState("");
  const [refusal, setRefusal] = useState<string | undefined>(undefined);
  const sentAtOnce = useRef(false);
  const token = pasted.trim();

  const openGitHub = () =>
    void openBrowserAsync(GITHUB_TOKEN_CREATE_URL, { controlsColor: colors.ACCENT }).catch(
      (cause: unknown) => console.error("GitHub's token page did not open.", cause),
    );

  const save = () => {
    if (token === "" || sentAtOnce.current) return;

    if (!pastedTokenFits(token)) {
      setRefusal(githubTokenRejectionWords(GITHUB_TOKEN_REJECTION.INVALID));

      return;
    }

    sentAtOnce.current = true;
    close();
    void write(() => acts[ACT_KIND.GITHUB_TOKEN_SAVE]({ token }), {
      refused: githubTokenSaveRefusedWords,
      unanswered: GITHUB_TOKEN_WORDS.SAVE_FAILED,
    });
  };

  return (
    <>
      <SheetBar
        title={GITHUB_TOKEN_WORDS.TITLE}
        act={{ words: SAVE, disabled: token === "", onPress: save }}
        onCancel={close}
      />
      <Screen>
        <SettingsForm privateContent>
          <ListSection>
            <PushRow
              label={GITHUB_TOKEN_WORDS.CREATE}
              goes={PUSH_ROW_GOES.OUT}
              onPress={openGitHub}
            />
          </ListSection>
          <ListSection
            title={GITHUB_TOKEN_WORDS.PASTE}
            footer={refusal}
            footerTone={footerToneOf(refusal)}
          >
            <WordsField
              look={WORDS_LOOK.SECRET}
              placeholder={GITHUB_TOKEN_WORDS.EXAMPLE}
              label={GITHUB_TOKEN_WORDS.PASTE}
              onWords={(words) => {
                setPasted(words);
                setRefusal(undefined);
              }}
              autoFocus
              testId={TOKEN_FIELD_ID}
            />
          </ListSection>
        </SettingsForm>
      </Screen>
    </>
  );
}
