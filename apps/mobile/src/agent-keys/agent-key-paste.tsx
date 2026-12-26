import {
  CREDENTIAL_WORDS,
  type CredentialProvider,
  HARNESS_INFO,
  keyRejectionWords,
  pastedKeyRejectionWords,
} from "@repo/features/agent-credentials-model";
import { PRODUCT_SURFACE_EVENT } from "@repo/features/analytics";
import {
  CREDENTIAL_SAVE_KIND,
  KEY_REJECTION_STAGE,
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  validatePastedKey,
} from "@repo/features/provider-key-wire";
import { ACT_KIND } from "@repo/host/acts";
import {
  footerToneOf,
  ListSection,
  PUSH_ROW_GOES,
  PushRow,
  Screen,
  SettingsForm,
  useAsyncAction,
  useColors,
  WORDS_LOOK,
  WordsField,
} from "@repo/ui-native";
import { openBrowserAsync } from "expo-web-browser";
import { useRef, useState } from "react";
import { useCloseSheet } from "../close-sheet.js";
import { useHostActs, useHostCount } from "../host/host-provider.js";
import { SheetBar } from "../sheet-bar.js";
import { useTasksWorkspace } from "../tasks/tasks-workspace.js";
import { useWrite } from "../use-write.js";

const WORDS = {
  KEY_TITLE: (provider: CredentialProvider) => `${HARNESS_INFO[provider].keyName} API key`,
  KEY_FOOTER: (provider: CredentialProvider) =>
    `Make one on ${HARNESS_INFO[provider].keySite}, then copy it.`,
  SAVE: "Save",
} as const;

const SECRET_FIELD_ID = "agent-key-field";

export function AgentKeyPaste({ provider }: { readonly provider: CredentialProvider }) {
  const colors = useColors();
  const acts = useHostActs();
  const count = useHostCount();
  const write = useWrite();
  const close = useCloseSheet();
  const [pasted, setPasted] = useState("");
  const failedWords = CREDENTIAL_WORDS.SAVE_KEY_FAILED;
  const save = useAsyncAction<string>(() => failedWords);
  const sentAtOnce = useRef(false);
  const workspaceId = useTasksWorkspace()?.id;

  const note =
    provider === PROVIDER_KEY_PROVIDER.ANTHROPIC ? CREDENTIAL_WORDS.ANTHROPIC_KEY_CHECK : undefined;

  const send = () => {
    const trimmed = pasted.trim();

    if (trimmed === "" || workspaceId === undefined) return;

    const checked = validatePastedKey(trimmed, { provider, kind: PROVIDER_KEY_KIND.API_KEY });

    if (!checked.ok) {
      count(PRODUCT_SURFACE_EVENT.PROVIDER_KEY_CLIENT_REJECT, {
        provider,
        credential_kind: CREDENTIAL_SAVE_KIND.API_KEY,
        rejection_stage: KEY_REJECTION_STAGE.CLIENT_FORMAT_CHECK,
        rejection_reason: checked.reason,
      });
      save.refuse(pastedKeyRejectionWords(provider, checked));

      return;
    }

    const sent = () =>
      acts[ACT_KIND.PROVIDER_KEYS_SAVE]({ provider, key: checked.key, workspaceId });

    const refusedIn = (answer: Awaited<ReturnType<typeof sent>>) =>
      "failure" in answer
        ? failedWords
        : answer.rejected === undefined
          ? undefined
          : keyRejectionWords(provider, answer.rejected);

    if (sentAtOnce.current) return;
    sentAtOnce.current = true;
    close();
    void write(sent, { refused: refusedIn, unanswered: failedWords });
  };

  return (
    <>
      <SheetBar
        title={WORDS.KEY_TITLE(provider)}
        act={{ words: WORDS.SAVE, disabled: pasted.trim() === "", onPress: send }}
        onCancel={close}
      />
      <Screen>
        <SettingsForm>
          <ListSection footer={WORDS.KEY_FOOTER(provider)}>
            <PushRow
              label={CREDENTIAL_WORDS.CREATE_KEY}
              goes={PUSH_ROW_GOES.OUT}
              onPress={() =>
                void openBrowserAsync(HARNESS_INFO[provider].keyUrl, {
                  controlsColor: colors.ACCENT,
                }).catch((cause: unknown) =>
                  console.error("The provider's key page did not open.", cause),
                )
              }
            />
          </ListSection>
          <ListSection
            title={CREDENTIAL_WORDS.PASTE_KEY}
            footer={save.refusal ?? note}
            footerTone={footerToneOf(save.refusal)}
          >
            <WordsField
              look={WORDS_LOOK.SECRET}
              placeholder={HARNESS_INFO[provider].keyExample}
              onWords={(words) => {
                setPasted(words);
                save.clear();
              }}
              autoFocus
              testId={SECRET_FIELD_ID}
            />
          </ListSection>
        </SettingsForm>
      </Screen>
    </>
  );
}
