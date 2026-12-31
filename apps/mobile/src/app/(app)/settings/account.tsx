import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { LINK_PAGE } from "@repo/features/link-home";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { SOCIAL_PROVIDER_LABEL } from "@repo/features/sign-in-provider";
import { TASKS_READ } from "@repo/features/tasks-view";
import { ACT_UNREACHED_WORDS, IRREVERSIBLE_WORDS, VERB } from "@repo/features/words";
import { ACT_KIND, accountDeleteRefusalWords, accountDeleteWorkspacesWords } from "@repo/host/acts";
import {
  selectAccount,
  selectSupportAccessInputs,
  selectTaskListStatus,
  selectWorkspaces,
  supportAccessStanding,
} from "@repo/host/app-state-reads";
import {
  AccountHead,
  ActionRow,
  ConfirmAsk,
  FOOTER_TONE,
  footerToneOf,
  ListSection,
  ROW_GROUND,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
  ToggleRow,
  useAsyncAction,
  WORDS_KIND,
} from "@repo/ui-native";

import { useState } from "react";
import { useHostActs } from "../../../host/host-provider.js";
import { useAppState } from "../../../host/use-app-state.js";
import { clearAccountNotifications } from "../../../notifications.js";
import { useSignOut } from "../../../sign-out.js";
import { useUsageDataSwitch } from "../../../usage-data-switch.js";
import { refusalOf, useWrite } from "../../../use-write.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

const DELETE_ACCOUNT = "Delete account";

const PRIVACY_NOTE = `What ${PRODUCT_NAME} collects, and why, is in its`;

type Said = { words?: string };

export default function AccountScreen() {
  const acts = useHostActs();
  const write = useWrite();
  const account = useAppState(selectAccount);
  const workspaces = useAppState(selectWorkspaces);
  const listStatus = useAppState(selectTaskListStatus);

  const access = useAppState(selectSupportAccessInputs);
  const support = access === undefined ? undefined : supportAccessStanding(access, Date.now());

  const signOutAccount = useSignOut();
  const signOut = useAsyncAction(() => ACT_UNREACHED_WORDS);
  const deletion = useAsyncAction(accountDeleteRefusalWords);
  const supportPress = useAsyncAction(() => ACT_UNREACHED_WORDS);
  const usage = useUsageDataSwitch(support === undefined ? undefined : ROW_GROUND.RAISED);
  const [asking, setAsking] = useState(false);
  const [supportRound, setSupportRound] = useState(0);

  if (account?.status !== ACCOUNT_STATUS.SIGNED_IN) return null;

  const signOutNow = () =>
    void signOut.run(() => {
      const said: Said = {};

      return signOutAccount({
        inPlace: (words) => {
          said.words = words;
        },
      }).then(() => said.words);
    });

  const turnSupport = (grant: boolean) =>
    void supportPress
      .run(() => refusalOf(write, () => acts[ACT_KIND.ACCOUNT_SUPPORT_ACCESS]({ grant })))
      .then((landed) => {
        if (!landed) setSupportRound((last) => last + 1);
      });

  const deleteNow = () =>
    void deletion.run(() =>
      acts[ACT_KIND.ACCOUNT_DELETE]().then(() => clearAccountNotifications()),
    );

  const goneWith = accountDeleteWorkspacesWords(workspaces, listStatus === TASKS_READ.READY);

  return (
    <>
      <Screen ground={SCREEN_GROUND.GROUPED}>
        <SettingsForm>
          <ListSection>
            <AccountHead
              name={account.name ?? account.email}
              email={account.email}
              picture={account.pictureUrl}
              detail={`Signed in with ${SOCIAL_PROVIDER_LABEL[account.provider]}`}
            />
          </ListSection>
          <ListSection
            title="Privacy"
            footer={usage.refusal ?? supportPress.refusal ?? support?.words ?? PRIVACY_NOTE}
            footerTone={footerToneOf(usage.refusal ?? supportPress.refusal)}
            footerLink={{ label: "Privacy policy", address: LINK_PAGE.PRIVACY }}
          >
            {usage.row}
            {support === undefined ? null : (
              <ToggleRow
                key={supportRound}
                label="Support access"
                on={support.granted}
                disabled={!support.granted && !support.grantable}
                onChange={turnSupport}
              />
            )}
          </ListSection>
          <ListSection footer={signOut.refusal} footerTone={FOOTER_TONE.FAILURE}>
            <ActionRow label={VERB.SIGN_OUT} destructive centered onPress={signOutNow} />
          </ListSection>
          <ListSection footer={deletion.refusal} footerTone={FOOTER_TONE.FAILURE}>
            <ActionRow
              label={DELETE_ACCOUNT}
              destructive
              centered
              onPress={() => setAsking(true)}
            />
          </ListSection>
        </SettingsForm>
      </Screen>
      <ConfirmAsk
        title={`Delete the account ${account.email}?`}
        message={goneWith === undefined ? IRREVERSIBLE_WORDS : `${IRREVERSIBLE_WORDS} ${goneWith}`}
        act={DELETE_ACCOUNT}
        destructive
        gate={account.email}
        gateKind={WORDS_KIND.EMAIL}
        presented={asking}
        onAct={() => {
          setAsking(false);
          deleteNow();
        }}
        onDismiss={() => setAsking(false)}
      />
    </>
  );
}
