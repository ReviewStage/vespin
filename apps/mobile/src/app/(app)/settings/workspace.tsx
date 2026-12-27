import { signedInAccountId } from "@repo/credentials/snapshot";
import { INTEGRATION_NAME, INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { LINK_DESTINATION, linkOf, linkWorkspaceStep } from "@repo/features/link-grammar";
import { LINK_HOME } from "@repo/features/link-home";
import { LIVE_READ } from "@repo/features/live-wire";
import { readerFirst } from "@repo/features/member-order";
import { ACT_UNREACHED_WORDS, loadingWords } from "@repo/features/words";
import {
  linearReachable,
  type WorkspaceIntegrations,
} from "@repo/features/workspace-integrations-live";
import { INVITATION_ROLE } from "@repo/features/workspace-invitation-wire";
import { managesWorkspace, WORKSPACE_ROLE_WORDS } from "@repo/features/workspace-role";
import {
  INVITATION_ROLES,
  INVITATION_WORDS,
  LEAVE_WORDS,
  MEMBER_WORDS,
  PHOTO_WORDS,
  TRANSFER_WORDS,
  transferQuestionTitle,
  WORKSPACE_DELETE_WORDS,
  WORKSPACE_READ_FAILED,
  WORKSPACE_URL_WORDS,
} from "@repo/features/workspace-settings-words";
import {
  WORKSPACE_ROLE,
  type Workspace,
  type WorkspaceMember,
} from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectAccount, selectWorkspaces } from "@repo/host/app-state-reads";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { SETTINGS_VIEW, WORKSPACE_CONNECTIONS_HEADING } from "@repo/settings/settings-views";
import {
  ActionRow,
  askForName,
  askForWords,
  ConfirmAsk,
  ConnectionRow,
  EmptyState,
  FOOTER_TONE,
  footerToneOf,
  GLYPH,
  INTEGRATION_MARK_ASSET,
  ListSection,
  LoadingRow,
  MemberRow,
  MenuPickRow,
  MenuRow,
  PUSH_ROW_GOES,
  PushRow,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
  useAsyncAction,
  ValueRow,
  WORDS_KIND,
  WorkspaceRow,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { useChosenWorkspace } from "../../../chosen-workspace.js";
import { GitHubPageRow } from "../../../github/github-connection.js";
import { appStateQuery } from "../../../host/app-state-query.js";
import { useHostActs } from "../../../host/host-provider.js";
import { useLiveFollow } from "../../../host/live-follow.js";
import { useHeld } from "../../../host/use-held.js";
import { openInSafari } from "../../../open-link.js";
import { SETTINGS_ROUTE } from "../../../settings-button.js";
import { refusalOf, useLatestWrites, useWrite } from "../../../use-write.js";
import { heldInvitations, heldMembers } from "../../../workspace-people.js";
import { pickWorkspacePhoto } from "../../../workspace-photo.js";
import { selectPhotos, switcherWorkspace } from "../../../workspace-switcher.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

const RENAME_WORDS = {
  ROW: "Rename",
  TITLE: "Rename workspace",
} as const;

const ASKING = {
  LEAVE: "leave",
  TRANSFER: "transfer",
  DELETE: "delete",
  PHOTO_REMOVE: "photo-remove",
} as const;

type Asking =
  | { readonly kind: typeof ASKING.LEAVE }
  | { readonly kind: typeof ASKING.TRANSFER; readonly member: WorkspaceMember }
  | { readonly kind: typeof ASKING.DELETE }
  | { readonly kind: typeof ASKING.PHOTO_REMOVE };

function leaveMessage(workspace: Workspace): string {
  return [
    LEAVE_WORDS.LINE,
    LEAVE_WORDS.TASKS(workspace.name),
    LEAVE_WORDS.AGENTS,
    LEAVE_WORDS.AUTOMATIONS,
    ...(workspace.role === WORKSPACE_ROLE.ADMIN ? [LEAVE_WORDS.INVITATIONS] : []),
  ].join(" ");
}

const DELETE_MESSAGE = [
  WORKSPACE_DELETE_WORDS.LINE,
  WORKSPACE_DELETE_WORDS.GONE,
  WORKSPACE_DELETE_WORDS.AGENTS,
  WORKSPACE_DELETE_WORDS.INSTALLED,
].join(" ");

const OUTSIDE_SERVICES = [
  INTEGRATION_PROVIDER.SLACK,
  INTEGRATION_PROVIDER.SENTRY,
  INTEGRATION_PROVIDER.LINEAR,
] as const;

type OutsideService = (typeof OUTSIDE_SERVICES)[number];

function serviceConfigured(service: OutsideService, integrations: WorkspaceIntegrations) {
  switch (service) {
    case INTEGRATION_PROVIDER.SLACK:
      return integrations.slack.configured;
    case INTEGRATION_PROVIDER.SENTRY:
      return integrations.sentry.configured;
    case INTEGRATION_PROVIDER.LINEAR:
      return linearReachable(integrations.linear);
  }
}

function WorkspaceConnections({ workspace }: { readonly workspace: Workspace }) {
  const acts = useHostActs();
  const workspaceId = workspace.id;
  const manages = managesWorkspace(workspace);
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  useLiveFollow(workspaceId, (id) =>
    acts[ACT_KIND.WORKSPACE_INTEGRATIONS_FOLLOW]({ workspaceId: id }),
  );

  const held = useHeld(
    useCallback(
      (state: AppStateSnapshot) => state[LIVE_READ.WORKSPACE_INTEGRATIONS][workspaceId],
      [workspaceId],
    ),
  );

  const integrations = heldValue(held);
  const failed = held.standing === HELD_STANDING.NEVER_FAILED;

  const shown = OUTSIDE_SERVICES.filter(
    (service) => integrations !== undefined && serviceConfigured(service, integrations),
  );

  if (!manages && !failed && shown.length === 0) return null;

  const retry = () =>
    void acts[ACT_KIND.WORKSPACE_INTEGRATIONS_RETRY]({ workspaceId }).catch((cause: unknown) =>
      console.error("Failed to refetch workspace connections.", cause),
    );

  const open = (service: OutsideService) =>
    openInSafari(
      linkOf(
        { kind: LINK_DESTINATION.SETTINGS, page: SETTINGS_VIEW.WORKSPACE, sub: service },
        linkWorkspaceStep(workspaceId, workspaces),
      ),
    );

  return (
    <ListSection title={WORKSPACE_CONNECTIONS_HEADING}>
      {manages ? <GitHubPageRow workspaceId={workspaceId} /> : null}
      {failed ? (
        <EmptyState
          title={WORKSPACE_READ_FAILED.CONNECTIONS}
          symbol={GLYPH.FAILED}
          readFailed
          retry={retry}
        />
      ) : null}
      {integrations === undefined
        ? null
        : shown.map((service) => (
            <ConnectionRow
              key={service}
              name={INTEGRATION_NAME[service]}
              mark={INTEGRATION_MARK_ASSET[service]}
              lines={[]}
              goes={PUSH_ROW_GOES.OUT}
              onOpen={() => open(service)}
            />
          ))}
    </ListSection>
  );
}

export default function WorkspaceScreen() {
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const { chosen } = useChosenWorkspace(workspaces);

  if (chosen === undefined) return null;

  return <WorkspacePage key={chosen.id} workspace={chosen} />;
}

function WorkspacePage({ workspace }: { readonly workspace: Workspace }) {
  const acts = useHostActs();
  const router = useRouter();
  const workspaceId = workspace.id;
  const manages = managesWorkspace(workspace);
  const personal = workspace.personal === true;
  const owner = workspace.role === WORKSPACE_ROLE.OWNER;
  const { data: account } = useQuery({ ...appStateQuery, select: selectAccount });
  const { data: photos } = useQuery({ ...appStateQuery, select: selectPhotos });
  const readerId = account === undefined ? undefined : signedInAccountId(account);
  useLiveFollow(workspaceId, (id) => acts[ACT_KIND.WORKSPACE_MEMBERS_FOLLOW]({ workspaceId: id }));
  useLiveFollow(manages ? workspaceId : undefined, (id) =>
    acts[ACT_KIND.WORKSPACE_INVITATIONS_FOLLOW]({ workspaceId: id }),
  );

  const membersHeld = useHeld(useCallback(heldMembers(workspaceId), [workspaceId]));
  const invitationsHeld = useHeld(useCallback(heldInvitations(workspaceId), [workspaceId]));
  const members = heldValue(membersHeld)?.members;
  const invitations = heldValue(invitationsHeld);
  const membersFailed = membersHeld.standing === HELD_STANDING.NEVER_FAILED;
  const invitationsFailed = invitationsHeld.standing === HELD_STANDING.NEVER_FAILED;
  const [asking, setAsking] = useState<Asking | undefined>(undefined);
  const [heirId, setHeirId] = useState<string | undefined>(undefined);
  const write = useWrite();
  const rename = useAsyncAction(() => ACT_UNREACHED_WORDS);
  const invite = useLatestWrites(() => ACT_UNREACHED_WORDS);
  const leave = useAsyncAction(() => ACT_UNREACHED_WORDS);
  const transfer = useAsyncAction(() => ACT_UNREACHED_WORDS);
  const deletion = useAsyncAction(() => ACT_UNREACHED_WORDS);
  const photo = useAsyncAction(() => ACT_UNREACHED_WORDS);
  const hasPhoto = workspace.photoVersion !== undefined && workspace.photoVersion !== null;

  const setPhoto = (next: string | null) =>
    void photo.run(() =>
      refusalOf(write, () => acts[ACT_KIND.WORKSPACE_PHOTO_SET]({ workspaceId, photo: next })),
    );

  const pickPhoto = () =>
    void photo.run(() =>
      pickWorkspacePhoto().then((picked) => {
        if ("canceled" in picked) return undefined;

        if ("refusal" in picked) return picked.refusal;

        return refusalOf(write, () =>
          acts[ACT_KIND.WORKSPACE_PHOTO_SET]({ workspaceId, photo: picked.photo }),
        );
      }),
    );

  const dismiss = () => setAsking(undefined);

  const admins = readerFirst(
    (members ?? []).filter((member) => member.role === WORKSPACE_ROLE.ADMIN),
    undefined,
  );

  const heir = admins.find((admin) => admin.userId === heirId) ?? admins[0];
  const ownerAlone = owner && !personal && members !== undefined && heir === undefined;

  const openMember = (member: WorkspaceMember) =>
    router.push({ pathname: SETTINGS_ROUTE.MEMBER, params: { userId: member.userId } });

  const sendInvite = (role: (typeof INVITATION_ROLES)[number]) => (email: string) => {
    dismiss();
    void invite.run(email, undefined, () =>
      refusalOf(write, () => acts[ACT_KIND.WORKSPACE_INVITE]({ workspaceId, email, role })),
    );
  };

  return (
    <>
      <Screen ground={SCREEN_GROUND.GROUPED}>
        <SettingsForm>
          <ListSection
            footer={
              [rename.refusal, photo.refusal]
                .filter((refusal) => refusal !== undefined)
                .join(" ") || undefined
            }
            footerTone={FOOTER_TONE.FAILURE}
          >
            <WorkspaceRow
              workspace={switcherWorkspace(workspace, false, photos)}
              line={WORKSPACE_ROLE_WORDS[workspace.role]}
            />
            {manages && !personal ? (
              <ActionRow
                label={RENAME_WORDS.ROW}
                symbol={GLYPH.RENAME}
                onPress={() =>
                  askForName({
                    title: RENAME_WORDS.TITLE,
                    act: RENAME_WORDS.ROW,
                    name: workspace.name,
                    onName: (name) =>
                      void rename.run(() =>
                        refusalOf(write, () =>
                          acts[ACT_KIND.WORKSPACE_RENAME]({ workspaceId, name }),
                        ),
                      ),
                  })
                }
              />
            ) : null}
            {manages && !hasPhoto ? (
              <ActionRow
                label={PHOTO_WORDS.ADD}
                symbol={GLYPH.IMAGE}
                disabled={photo.running}
                onPress={pickPhoto}
              />
            ) : null}
            {manages && hasPhoto ? (
              <MenuRow
                label={PHOTO_WORDS.CHANGE}
                symbol={GLYPH.IMAGE}
                acts={
                  photo.running
                    ? []
                    : [
                        { label: PHOTO_WORDS.REPLACE, onPress: pickPhoto },
                        {
                          label: PHOTO_WORDS.DELETE,
                          symbol: GLYPH.DELETE,
                          destructive: true,
                          onPress: () => setAsking({ kind: ASKING.PHOTO_REMOVE }),
                        },
                      ]
                }
              />
            ) : null}
            {owner ? (
              <PushRow
                label={WORKSPACE_URL_WORDS.LABEL}
                symbol={GLYPH.LINK}
                detail={
                  workspace.slug === undefined ? undefined : `${LINK_HOME.HOST}/${workspace.slug}`
                }
                goes={PUSH_ROW_GOES.PAGE}
                onPress={() => router.push(SETTINGS_ROUTE.WORKSPACE_URL)}
                testId="workspace-url"
              />
            ) : null}
          </ListSection>
          <ListSection
            title="Members"
            count={members?.length}
            footer={
              membersFailed
                ? WORKSPACE_READ_FAILED.MEMBERS
                : ownerAlone
                  ? members?.length === 1
                    ? LEAVE_WORDS.OWNER_ALONE
                    : LEAVE_WORDS.OWNER_NO_ADMIN
                  : undefined
            }
            footerTone={membersFailed ? FOOTER_TONE.READ_FAILED : FOOTER_TONE.NOTE}
          >
            {membersHeld.standing === HELD_STANDING.NEVER ? (
              <LoadingRow words={loadingWords("the members")} />
            ) : null}
            {(members ?? []).map((member) => (
              <MemberRow
                key={member.userId}
                name={member.name}
                line={member.userId === readerId ? MEMBER_WORDS.YOU : member.email}
                picture={member.pictureUrl}
                role={WORKSPACE_ROLE_WORDS[member.role]}
                onOpen={() => openMember(member)}
              />
            ))}
          </ListSection>
          {manages ? (
            <ListSection
              title="Invitations"
              count={invitations?.length}
              footer={
                invitationsFailed
                  ? WORKSPACE_READ_FAILED.INVITATIONS
                  : invite.said.join(" ") || undefined
              }
              footerTone={invitationsFailed ? FOOTER_TONE.READ_FAILED : FOOTER_TONE.FAILURE}
            >
              <ActionRow
                label={INVITATION_WORDS.INVITE}
                symbol={GLYPH.ADD}
                onPress={() =>
                  askForWords({
                    title: INVITATION_WORDS.INVITE_TITLE(workspace.name),
                    kind: WORDS_KIND.EMAIL,
                    acts: owner
                      ? INVITATION_ROLES.map((role) => ({
                          label: INVITATION_WORDS.INVITE_AS(WORKSPACE_ROLE_WORDS[role]),
                          onWords: sendInvite(role),
                        }))
                      : [
                          {
                            label: INVITATION_WORDS.INVITE,
                            onWords: sendInvite(INVITATION_ROLE.MEMBER),
                          },
                        ],
                  })
                }
              />
              {invitationsHeld.standing === HELD_STANDING.NEVER ? (
                <LoadingRow words={loadingWords("the invitations")} />
              ) : null}
              {(invitations ?? []).map((invitation) =>
                invitation.sending === true ? (
                  <ValueRow
                    key={invitation.id}
                    label={invitation.email}
                    value={INVITATION_WORDS.INVITING}
                  />
                ) : (
                  <PushRow
                    key={invitation.id}
                    label={invitation.email}
                    goes={PUSH_ROW_GOES.PAGE}
                    onPress={() =>
                      router.push({
                        pathname: SETTINGS_ROUTE.INVITATION,
                        params: { invitation: invitation.id },
                      })
                    }
                  />
                ),
              )}
            </ListSection>
          ) : null}
          <WorkspaceConnections workspace={workspace} />
          {owner && !personal && heir !== undefined ? (
            <ListSection
              footer={transfer.refusal ?? LEAVE_WORDS.OWNER}
              footerTone={footerToneOf(transfer.refusal)}
            >
              <MenuPickRow
                label={TRANSFER_WORDS.NEW_OWNER}
                options={admins.map((admin) => ({
                  id: admin.userId,
                  label: admin.name,
                  act: admin.email,
                }))}
                picked={heir.userId}
                onPick={setHeirId}
                disabled={transfer.running}
              />
              <ActionRow
                label={TRANSFER_WORDS.VERB}
                disabled={transfer.running}
                onPress={() => setAsking({ kind: ASKING.TRANSFER, member: heir })}
              />
            </ListSection>
          ) : null}
          {personal || owner ? null : (
            <ListSection footer={leave.refusal} footerTone={footerToneOf(leave.refusal)}>
              <ActionRow
                label={LEAVE_WORDS.LABEL}
                destructive
                centered
                onPress={() => setAsking({ kind: ASKING.LEAVE })}
              />
            </ListSection>
          )}
          {owner && !personal ? (
            <ListSection footer={deletion.refusal} footerTone={footerToneOf(deletion.refusal)}>
              <ActionRow
                label={WORKSPACE_DELETE_WORDS.VERB}
                destructive
                centered
                disabled={deletion.running}
                onPress={() => setAsking({ kind: ASKING.DELETE })}
              />
            </ListSection>
          ) : null}
        </SettingsForm>
      </Screen>
      <ConfirmAsk
        title={transferQuestionTitle(
          workspace.name,
          asking?.kind === ASKING.TRANSFER ? asking.member.name : undefined,
        )}
        message={TRANSFER_WORDS.BODY}
        act={TRANSFER_WORDS.VERB}
        gate={workspace.name}
        presented={asking?.kind === ASKING.TRANSFER}
        onDismiss={dismiss}
        onAct={() => {
          if (asking?.kind !== ASKING.TRANSFER) return;
          const { userId } = asking.member;
          dismiss();
          void transfer.run(() =>
            refusalOf(write, () => acts[ACT_KIND.WORKSPACE_TRANSFER]({ workspaceId, userId })),
          );
        }}
      />
      <ConfirmAsk
        title={WORKSPACE_DELETE_WORDS.QUESTION(workspace.name)}
        message={DELETE_MESSAGE}
        act={WORKSPACE_DELETE_WORDS.VERB}
        destructive
        gate={workspace.name}
        presented={asking?.kind === ASKING.DELETE}
        onDismiss={dismiss}
        onAct={() => {
          dismiss();
          void deletion
            .run(() => refusalOf(write, () => acts[ACT_KIND.WORKSPACE_DELETE]({ workspaceId })))
            .then((deleted) => {
              if (deleted) router.back();
            });
        }}
      />
      <ConfirmAsk
        title={PHOTO_WORDS.DELETE_QUESTION(workspace.name)}
        message={PHOTO_WORDS.DELETE_BODY}
        act={PHOTO_WORDS.DELETE}
        destructive
        presented={asking?.kind === ASKING.PHOTO_REMOVE}
        onDismiss={dismiss}
        onAct={() => {
          dismiss();
          setPhoto(null);
        }}
      />
      <ConfirmAsk
        title={LEAVE_WORDS.QUESTION(workspace.name)}
        message={leaveMessage(workspace)}
        act={LEAVE_WORDS.VERB(workspace.name)}
        destructive
        presented={asking?.kind === ASKING.LEAVE}
        onDismiss={dismiss}
        onAct={() => {
          dismiss();
          void leave
            .run(() => refusalOf(write, () => acts[ACT_KIND.WORKSPACE_LEAVE]({ workspaceId })))
            .then((left) => {
              if (left) router.back();
            });
        }}
      />
    </>
  );
}
