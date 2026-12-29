import { isReplyableEmail } from "@repo/wire/account";
import { PRODUCT_NAME } from "../product-name.js";
import {
  FEEDBACK_KIND,
  FEEDBACK_LIMITS,
  type FeedbackImage,
  type FeedbackKind,
  type FeedbackSubmission,
  type FeedbackWorkspace,
} from "./submission.js";

export const FEEDBACK_WORDS = {
  TITLE: "Send feedback",
  KIND: "Kind of note",
  SIGN: "Include my name and email",
  UNSIGNED: "Sent without your name or email",
  FROM: "From",
  NAME: "Name",
  NAME_PLACEHOLDER: "Your name",
  EMAIL: "Reply email",
  EMAIL_PLACEHOLDER: "Add reply email",
  EMAIL_INVALID: "Enter an address that can receive email.",
  ATTACH: "Attach screenshots",
  SEND: "Send",
  SENDING: "Sending",
  SEND_REFUSAL: "Could not send that. Try again.",
  SENT: "Feedback sent. Thank you.",
  UNREADABLE: "That file could not be attached.",
  FULL: `You can attach up to ${FEEDBACK_LIMITS.MAX_IMAGES} screenshots.`,
  TOO_LONG: `A note can be up to ${FEEDBACK_LIMITS.MESSAGE_MAX_LENGTH.toLocaleString("en-US")} characters.`,
} as const;

export const FEEDBACK_COPY = {
  [FEEDBACK_KIND.FEEDBACK]: {
    field: "Feedback",
    placeholder: "What happened, and what did you expect?",
  },
  [FEEDBACK_KIND.PROMPT]: {
    field: "Prompt",
    placeholder: `Write a prompt for what you would want built into ${PRODUCT_NAME}`,
  },
  [FEEDBACK_KIND.CONNECTION]: {
    field: "Connection",
    placeholder: "Which tool would you like to connect, and what would your agents do with it?",
  },
} as const;

export const CONNECTION_REQUEST_WORDS = {
  TITLE: "Request a connection",
  OPEN: "Request a connection",
  LEAD: "Missing a tool?",
} as const;

export const FEEDBACK_KIND_CHOICES = [
  { value: FEEDBACK_KIND.FEEDBACK, label: "Feedback" },
  { value: FEEDBACK_KIND.PROMPT, label: "Prompt" },
] as const;

export interface FeedbackDraft {
  readonly message: string;
  readonly images: readonly FeedbackImage[];
}

export const FRESH_FEEDBACK_DRAFT: FeedbackDraft = { message: "", images: [] };

export interface FeedbackSignature {
  readonly name?: string;
  readonly email: string;
}

export function feedbackSignature(
  account: { readonly name?: string | null | undefined; readonly email: string } | undefined,
): FeedbackSignature | undefined {
  if (account === undefined) return undefined;

  return { ...(account.name ? { name: account.name } : undefined), email: account.email };
}

export interface FeedbackCredit {
  readonly name?: string | undefined;
  readonly email?: string | undefined;
  readonly replyTo?: string | undefined;
}

export interface FeedbackSender {
  readonly name: string;
  readonly email: string;
}

export function accountSender(signature: FeedbackSignature | undefined): FeedbackSender {
  const email = signature?.email ?? "";

  return { name: signature?.name ?? "", email: isReplyableEmail(email) ? email : "" };
}

export function senderEmailInvalid({ email }: FeedbackSender): boolean {
  const typed = email.trim();

  return typed !== "" && !isReplyableEmail(typed);
}

export function senderCredit(
  sender: FeedbackSender,
  signature: FeedbackSignature | undefined,
): FeedbackCredit | undefined {
  const name = oneLine(sender.name);
  const email = sender.email.trim();

  if (name === "" && email === "") return undefined;

  const prefilled = accountSender(signature).email;
  const accountCannotTakeMail = prefilled === "";
  const kept = email === prefilled;

  return {
    name,
    email: kept || accountCannotTakeMail ? signature?.email : undefined,
    replyTo: kept ? undefined : email,
  };
}

function oneLine(words: string): string {
  return words.replace(/\s+/g, " ").trim();
}

export function signatureLine(
  signature: FeedbackSignature,
  signed: boolean,
  workspace?: FeedbackWorkspace | undefined,
): string {
  return signed
    ? [
        signature.name,
        signature.email,
        workspace === undefined ? undefined : `${oneLine(workspace.name)} workspace`,
      ]
        .filter(Boolean)
        .join(" · ")
    : FEEDBACK_WORDS.UNSIGNED;
}

export function draftHasWords(draft: FeedbackDraft): boolean {
  return draft.message.trim().length > 0;
}

interface FeedbackContext {
  readonly experiment?: string | undefined;
  readonly workspace?: FeedbackWorkspace | undefined;
}

export function draftSubmission(
  kind: FeedbackKind,
  draft: FeedbackDraft,
  credit: FeedbackCredit | undefined,
  context: FeedbackContext = {},
): FeedbackSubmission {
  const { experiment, workspace } = context;

  return {
    kind,
    message: draft.message.trim(),
    ...(credit?.name ? { name: credit.name } : undefined),
    ...(credit?.email ? { email: credit.email } : undefined),
    ...(credit?.replyTo ? { replyTo: credit.replyTo } : undefined),
    images: draft.images,
    ...(experiment === undefined ? undefined : { experiment }),
    ...(credit === undefined || workspace === undefined
      ? undefined
      : { workspace: { id: workspace.id, name: oneLine(workspace.name) } }),
  };
}
