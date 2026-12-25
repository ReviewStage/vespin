import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import {
  INVITATION_BATCH_MAX,
  INVITATION_ROLE,
  inviteesOf,
  WORKSPACE_INVITE_REFUSAL,
  type WorkspaceInviteRefusal,
  type WorkspaceInviteRefused,
} from "@repo/features/workspace-invitation-wire";
import { ACT_KIND, ALREADY_INVITED_REFUSAL } from "@repo/host/acts";
import {
  EMAIL_CHIP_STATE,
  type EmailChip,
  type EmailChipState,
  type RepeatedChipIds,
} from "@repo/ui";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { actMutation } from "./act-mutations.js";
import { selectAccount, useAppStateSlice } from "./use-app-state.js";

const NOT_AN_ADDRESS = "Not an email address";
const YOURS = "That's you";

export const WORKSPACE_INVITE_REFUSAL_WORDS = {
  [WORKSPACE_INVITE_REFUSAL.ALREADY_INVITED]: ALREADY_INVITED_REFUSAL,
  [WORKSPACE_INVITE_REFUSAL.INVALID_EMAIL]: NOT_AN_ADDRESS,
  [WORKSPACE_INVITE_REFUSAL.LIMIT_REACHED]:
    "This workspace has reached its pending invitation limit.",
  [WORKSPACE_INVITE_REFUSAL.NOT_PERMITTED]: "Could not invite that address.",
} as const satisfies Record<WorkspaceInviteRefusal, string>;

export function chunkInviteEmails(
  emails: readonly string[],
  size: number = INVITATION_BATCH_MAX,
): readonly [string, ...string[]][] {
  const chunks: [string, ...string[]][] = [];

  for (let index = 0; index < emails.length; index += size) {
    const [first, ...rest] = emails.slice(index, index + size);

    if (first !== undefined) chunks.push([first, ...rest]);
  }

  return chunks;
}

export function workspaceInviteBatchRefusalWords(
  refused: readonly WorkspaceInviteRefused[],
  askedCount: number,
): string {
  if (refused.length === 1 && askedCount === 1 && refused[0] !== undefined) {
    return WORKSPACE_INVITE_REFUSAL_WORDS[refused[0].reason];
  }

  return refused
    .map((one) => `${one.email}: ${WORKSPACE_INVITE_REFUSAL_WORDS[one.reason]}`)
    .join(", ");
}

interface Invitee {
  readonly email: string;
  readonly words: string;
  readonly typed: string;
  readonly state: EmailChipState;
  readonly reason?: string | undefined;
}

interface InviteesCommitted {
  readonly pending: readonly string[];
}

export interface Invitees {
  readonly chips: readonly EmailChip[];
  readonly typed: string;
  readonly onTyped: (typed: string) => void;
  readonly pending: readonly string[];
  readonly add: (typed: string) => RepeatedChipIds;
  readonly remove: (id: string) => void;
  readonly clear: () => void;
  readonly keep: (emails: readonly string[]) => void;
  readonly commit: () => InviteesCommitted;
  readonly send: (workspaceId: string, emails: readonly string[]) => Promise<readonly string[]>;
}

export function useSignedIn(): { readonly email: string; readonly name: string } | undefined {
  const account = useAppStateSlice(selectAccount);

  if (account?.status !== ACCOUNT_STATUS.SIGNED_IN) return undefined;

  return { email: account.email, name: account.name ?? account.email };
}

function keyOf(email: string): string {
  return email.toLowerCase();
}

function joined(
  now: readonly Invitee[],
  typed: string,
  yours: string | undefined,
  sent: readonly Invitee[] = [],
): readonly Invitee[] {
  const known = new Set([...sent, ...now].map((one) => keyOf(one.email)));

  const added = inviteesOf(typed)
    .filter((one) => !known.has(keyOf(one.email)))
    .map((one): Invitee => {
      const mine = yours !== undefined && keyOf(one.email) === keyOf(yours);
      const reason = !one.invitable ? NOT_AN_ADDRESS : mine ? YOURS : undefined;

      return {
        email: one.email,
        words: one.name ?? one.email,
        typed: one.typed,
        state: reason === undefined ? EMAIL_CHIP_STATE.DRAFT : EMAIL_CHIP_STATE.BAD,
        reason,
      };
    });

  return [...now, ...added];
}

function sentOf(invited: readonly string[], now: readonly Invitee[]): readonly Invitee[] {
  const held = new Set(now.map((one) => keyOf(one.email)));

  return invited.flatMap((email): Invitee[] =>
    held.has(keyOf(email))
      ? []
      : [{ email, words: email, typed: email, state: EMAIL_CHIP_STATE.SENT }],
  );
}

function pendingOf(invitees: readonly Invitee[]): readonly string[] {
  return invitees.flatMap((one) => (one.state === EMAIL_CHIP_STATE.DRAFT ? [one.email] : []));
}

export function useInvitees(yours: string | undefined, invited: readonly string[] = []): Invitees {
  const { mutateAsync: sendWorkspaceInviteBatch } = useMutation(
    actMutation(ACT_KIND.WORKSPACE_INVITE_BATCH),
  );

  const [invitees, setInvitees] = useState<readonly Invitee[]>([]);
  const [typed, setTyped] = useState("");

  const sent = sentOf(invited, invitees);
  const chips = [...sent, ...invitees].map(({ email, ...chip }) => ({ id: keyOf(email), ...chip }));

  return {
    chips,
    typed,
    onTyped: setTyped,
    pending: pendingOf(joined(invitees, typed, yours, sent)),
    add: (words) => {
      setInvitees((now) => joined(now, words, yours, sentOf(invited, now)));
      const named = new Set(inviteesOf(words).map((one) => keyOf(one.email)));

      return chips.flatMap((chip) => (named.has(chip.id) ? [chip.id] : []));
    },
    remove: (id) => setInvitees((now) => now.filter((one) => keyOf(one.email) !== id)),
    clear: () => {
      setInvitees([]);
      setTyped("");
    },
    keep: (emails) =>
      setInvitees((now) =>
        now.filter((one) => one.state !== EMAIL_CHIP_STATE.DRAFT || emails.includes(one.email)),
      ),
    commit: () => {
      const next = joined(invitees, typed, yours, sent);
      setInvitees(next);
      setTyped("");

      return { pending: pendingOf(next) };
    },
    send: async (workspaceId, emails) => {
      const chunks = chunkInviteEmails(emails);

      if (chunks.length === 0) return [];

      const sending = new Set(emails.map(keyOf));
      setInvitees((now) =>
        now.map((one) =>
          sending.has(keyOf(one.email))
            ? { ...one, state: EMAIL_CHIP_STATE.SENDING, reason: undefined }
            : one,
        ),
      );

      const refusedLines: string[] = [];

      for (const chunk of chunks) {
        const chunkKeys = new Set(chunk.map(keyOf));

        try {
          const answer = await sendWorkspaceInviteBatch({
            workspaceId,
            emails: chunk,
            role: INVITATION_ROLE.MEMBER,
          });

          const accepted = new Set(answer.invitations.map((one) => keyOf(one.email)));

          const refusedByKey = new Map(
            answer.refused.map((one) => [
              keyOf(one.email),
              WORKSPACE_INVITE_REFUSAL_WORDS[one.reason],
            ]),
          );

          setInvitees((now) =>
            now.map((one) => {
              const key = keyOf(one.email);

              if (!chunkKeys.has(key)) return one;

              const refusal = refusedByKey.get(key);

              if (refusal !== undefined) {
                return { ...one, state: EMAIL_CHIP_STATE.REFUSED, reason: refusal };
              }

              if (accepted.has(key)) {
                return { ...one, state: EMAIL_CHIP_STATE.SENT, reason: undefined };
              }

              return one;
            }),
          );

          for (const one of answer.refused) {
            refusedLines.push(`${one.email}: ${WORKSPACE_INVITE_REFUSAL_WORDS[one.reason]}`);
          }
        } catch (why) {
          const words = why instanceof Error ? why.message : String(why);
          setInvitees((now) =>
            now.map((one) =>
              chunkKeys.has(keyOf(one.email))
                ? { ...one, state: EMAIL_CHIP_STATE.REFUSED, reason: words }
                : one,
            ),
          );

          for (const email of chunk) {
            refusedLines.push(`${email}: ${words}`);
          }
        }
      }

      return refusedLines;
    },
  };
}
