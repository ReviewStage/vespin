import { PRODUCT_NAME } from "../product-name.js";
import {
  FEEDBACK_KIND,
  FEEDBACK_LIMITS,
  type FeedbackImage,
  type FeedbackKind,
  type FeedbackSubmission,
} from "./submission.js";

export const FEEDBACK_WORDS = {
  TITLE: "Send feedback",
  KIND: "Kind of note",
  SIGN: "Include my name and email",
  UNSIGNED: "Sent without your name or email",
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
} as const;

export const FEEDBACK_KIND_CHOICES = [
  { value: FEEDBACK_KIND.FEEDBACK, label: "Feedback" },
  { value: FEEDBACK_KIND.PROMPT, label: "Prompt" },
] as const;

export interface FeedbackDraft {
  readonly message: string;
  readonly images: readonly FeedbackImage[];
  readonly signed: boolean;
}

export const FRESH_FEEDBACK_DRAFT: FeedbackDraft = { message: "", images: [], signed: true };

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

export function signatureLine(signature: FeedbackSignature, signed: boolean): string {
  return signed
    ? [signature.name, signature.email].filter(Boolean).join(" · ")
    : FEEDBACK_WORDS.UNSIGNED;
}

export function draftHasWords(draft: FeedbackDraft): boolean {
  return draft.message.trim().length > 0;
}

export function draftSubmission(
  kind: FeedbackKind,
  draft: FeedbackDraft,
  signature: FeedbackSignature | undefined,
  about?: string | undefined,
): FeedbackSubmission {
  const credit = draft.signed ? signature : undefined;

  return {
    kind,
    message: draft.message.trim(),
    ...(credit?.name ? { name: credit.name } : undefined),
    ...(credit ? { email: credit.email } : undefined),
    images: draft.images,
    ...(about === undefined ? undefined : { experiment: about }),
  };
}
