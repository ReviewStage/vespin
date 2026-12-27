import { ACT_UNREACHED_WORDS } from "@repo/features/words";
import {
  INVITATION_BATCH_MAX,
  INVITATION_ROLE,
  inviteesOf,
  WORKSPACE_INVITE_REFUSAL,
} from "@repo/features/workspace-invitation-wire";
import { WORKSPACE_ROLE_WORDS } from "@repo/features/workspace-role";
import {
  INVITATION_ROLE_DETAIL,
  INVITATION_ROLES,
  INVITATION_WORDS,
  INVITE_ADMIN_OWNER_ONLY,
  workspaceInviteBatchRefusalWords,
} from "@repo/features/workspace-settings-words";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { selectWorkspaces } from "@repo/host/app-state-reads";
import {
  BUZZ,
  ConfirmAsk,
  FOOTER_TONE,
  ListSection,
  PickRows,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
  useAsyncAction,
  WordsField,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { Array as Arr } from "effect";
import { Redirect, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { useCloseSheet } from "../../../close-sheet.js";
import { appStateQuery } from "../../../host/app-state-query.js";
import { useHostActs } from "../../../host/host-provider.js";
import { SheetBar } from "../../../sheet-bar.js";
import { DISCARD_WORDS, useKeptWords } from "../../../use-kept-words.js";
import { useWrite } from "../../../use-write.js";
import { ROLE_LABEL } from "../../../workspace-people.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

const EMAILS_FIELD_ID = "invite-emails";

const TOO_MANY = `Invite up to ${INVITATION_BATCH_MAX} addresses at once.`;

type Said = { words?: string };

export default function InvitePeopleRoute() {
  const { workspaceId } = useLocalSearchParams<{ workspaceId?: string }>();
  const { data: workspaces } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const workspace = workspaces?.find((each) => each.id === workspaceId);

  if (workspaces === undefined) return null;

  if (workspace === undefined) return <Redirect href="/" />;

  return <InviteSheet workspace={workspace} />;
}

function InviteSheet({ workspace }: { readonly workspace: Workspace }) {
  const acts = useHostActs();
  const write = useWrite();
  const invite = useAsyncAction(() => ACT_UNREACHED_WORDS);
  const [typed, setTyped] = useState("");
  const [picked, setPicked] = useState<(typeof INVITATION_ROLES)[number]>(INVITATION_ROLE.MEMBER);
  const kept = useKeptWords(typed.trim() !== "");
  const close = useCloseSheet(kept);
  const owner = workspace.role === WORKSPACE_ROLE.OWNER;
  const role = owner ? picked : INVITATION_ROLE.MEMBER;
  const invitees = inviteesOf(typed);

  const send = () => {
    const bad = invitees.filter((one) => !one.invitable);

    if (bad.length > 0) {
      invite.refuse(
        workspaceInviteBatchRefusalWords(
          bad.map(({ email }) => ({ email, reason: WORKSPACE_INVITE_REFUSAL.INVALID_EMAIL })),
          invitees.length,
        ),
      );

      return;
    }

    if (invitees.length > INVITATION_BATCH_MAX) {
      invite.refuse(TOO_MANY);

      return;
    }

    const emails = invitees.map((one) => one.email);

    if (!Arr.isReadonlyArrayNonEmpty(emails)) return;
    const said: Said = {};

    void invite
      .run(() =>
        write(
          () => acts[ACT_KIND.WORKSPACE_INVITE_BATCH]({ workspaceId: workspace.id, emails, role }),
          {
            refused: ({ refused }) => {
              if (refused.length === 0) return undefined;
              setTyped(refused.map((one) => one.email).join("\n"));

              return workspaceInviteBatchRefusalWords(refused, emails.length);
            },
            inPlace: (words) => {
              said.words = words;
            },
            went: BUZZ.SUCCESS,
          },
        ).then(() => said.words),
      )
      .then((went) => {
        if (!went) return;
        kept.release();
        close();
      });
  };

  return (
    <>
      <SheetBar
        title={INVITATION_WORDS.INVITE_TITLE(workspace.name)}
        act={{
          words: invite.running ? INVITATION_WORDS.INVITING : INVITATION_WORDS.SEND,
          disabled: invitees.length === 0 || invite.running,
          onPress: send,
        }}
        onCancel={close}
      />
      <ConfirmAsk
        title={DISCARD_WORDS.QUESTION}
        act={DISCARD_WORDS.DISCARD}
        destructive
        presented={kept.asking}
        onAct={kept.discard}
        onDismiss={kept.stay}
      />
      <Screen ground={SCREEN_GROUND.GROUPED}>
        <SettingsForm privateContent>
          <ListSection
            title={INVITATION_WORDS.EMAILS}
            footer={invite.refusal}
            footerTone={FOOTER_TONE.FAILURE}
          >
            <WordsField
              placeholder={INVITATION_WORDS.EMAIL_PLACEHOLDER}
              label={INVITATION_WORDS.EMAILS}
              words={typed}
              onWords={(words) => {
                if (words === typed) return;
                setTyped(words);
                invite.clear();
              }}
              autoFocus
              verbatim
              email
              disabled={invite.running}
              testId={EMAILS_FIELD_ID}
            />
          </ListSection>
          <ListSection title={ROLE_LABEL}>
            <PickRows
              options={INVITATION_ROLES.map((one) => {
                const ownerOnly = one === INVITATION_ROLE.ADMIN && !owner;

                return {
                  id: one,
                  label: WORKSPACE_ROLE_WORDS[one],
                  hint: ownerOnly ? INVITE_ADMIN_OWNER_ONLY : INVITATION_ROLE_DETAIL[one],
                  disabled: ownerOnly || invite.running,
                };
              })}
              picked={role}
              onPick={(id) => setPicked(INVITATION_ROLES.find((one) => one === id) ?? picked)}
            />
          </ListSection>
        </SettingsForm>
      </Screen>
    </>
  );
}
