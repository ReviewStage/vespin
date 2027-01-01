import { createHmac, timingSafeEqual } from "node:crypto";
import {
  FEEDBACK_IMAGE_TYPE,
  FEEDBACK_KIND,
  FEEDBACK_MEMBER_HEADER,
  FEEDBACK_MEMBER_SIGNATURE_PURPOSE,
  type FeedbackImage,
  type FeedbackSubmission,
  feedbackSubmission,
  isAgentFeedback,
  isReplyableEmail,
} from "@repo/features/feedback";
import { sniffPictureType } from "@repo/features/image-signature";
import { LINK_HOME } from "@repo/features/link-home";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { RATE_LIMIT_SCOPE, rateLimitRejected } from "@repo/service/observability/rejections";
import { sentryLayer, sentryLogger, sentryReportedFetch } from "@repo/service/observability/sentry";
import type { Route } from "@repo/service/route";
import { HTTP_METHOD, type UnparsedWireValue } from "@repo/wire";
import { waitUntil } from "@vercel/functions";
import { Effect, Layer, Logger, ManagedRuntime } from "effect";

const RESEND_URL = "https://api.resend.com/emails";

const FEEDBACK_SURVEY = {
  ID: "01a1a39c-6e8f-0000-b2a9-1c94c0673240",
  NAME: "Feedback",
  QUESTION_ID: "27a12623-8bc1-494c-a0b3-58bc910437ac",
  QUESTION: `What can we do to improve ${PRODUCT_NAME}?`,
  RESPONSE_KEY: "$survey_response_27a12623-8bc1-494c-a0b3-58bc910437ac",
};

const POSTHOG_DEFAULT_HOST = "https://us.i.posthog.com";
const POSTHOG_CAPTURE_PATH = "/i/v0/e/";

const POSTHOG_TIMEOUT_MS = 5_000;
const RESEND_TIMEOUT_MS = 15_000;

const RATE_LIMIT = {
  WINDOW_MS: 10 * 60_000,
  MAX_PER_WINDOW: 6,
  MAX_TRACKED_SENDERS: 10_000,
};

type FeedbackTelemetry = ManagedRuntime.ManagedRuntime<never, never>;

const FEEDBACK_FAILURE = {
  MAIL_UNREACHABLE: "mail_unreachable",
  MAIL_REFUSED: "mail_refused",
  SURVEY_UNREACHABLE: "survey_unreachable",
  SURVEY_REFUSED: "survey_refused",
} as const;

type FeedbackFailure = (typeof FEEDBACK_FAILURE)[keyof typeof FEEDBACK_FAILURE];

function feedbackFailed(reason: FeedbackFailure, status?: number): Effect.Effect<void> {
  return Effect.annotateLogs(Effect.logError("feedback was not forwarded"), {
    reason,
    ...(status === undefined ? undefined : { status }),
  });
}

interface SenderWindow {
  windowStart: number;
  count: number;
}

const recentSenders = new Map<string, SenderWindow>();

const recentMembers = new Map<string, SenderWindow>();

function attestedMember(request: Request, apiKey: string): string | undefined {
  const member = request.headers.get(FEEDBACK_MEMBER_HEADER.ID)?.trim();
  const signature = request.headers.get(FEEDBACK_MEMBER_HEADER.SIGNATURE)?.trim();

  if (!member || !signature) return undefined;

  const expected = createHmac("sha256", apiKey)
    .update(`${FEEDBACK_MEMBER_SIGNATURE_PURPOSE}\n${member}`)
    .digest();

  const given = Buffer.from(signature, "hex");

  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return undefined;

  return member;
}

function senderAddress(request: Request): string {
  return (
    request.headers.get("x-real-ip")?.trim() ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown"
  );
}

function rateLimited(recent: Map<string, SenderWindow>, sender: string, now: number): boolean {
  const held = recent.get(sender);

  if (!held || now - held.windowStart >= RATE_LIMIT.WINDOW_MS) {
    if (recent.size >= RATE_LIMIT.MAX_TRACKED_SENDERS) recent.clear();
    recent.set(sender, { windowStart: now, count: 1 });

    return false;
  }

  held.count += 1;

  return held.count > RATE_LIMIT.MAX_PER_WINDOW;
}

const SUBJECT_LINE = {
  [FEEDBACK_KIND.FEEDBACK]: "Feedback",
  [FEEDBACK_KIND.PROMPT]: "Prompt",
  [FEEDBACK_KIND.CONNECTION]: "Connection request",
};

const IMAGE_EXTENSION: Record<FeedbackImage["mediaType"], string> = {
  [FEEDBACK_IMAGE_TYPE.PNG]: "png",
  [FEEDBACK_IMAGE_TYPE.JPEG]: "jpg",
  [FEEDBACK_IMAGE_TYPE.WEBP]: "webp",
};

function carriesImageSignature({ base64, mediaType }: FeedbackImage): boolean {
  return sniffPictureType(Buffer.from(base64.slice(0, 64), "base64")) === mediaType;
}

const FEEDBACK_SOURCE = {
  HOSTED: LINK_HOME.HOST,
  SELF_HOSTED: "self-hosted",
  UNVERIFIED: "unverified",
} as const;

type FeedbackSource = (typeof FEEDBACK_SOURCE)[keyof typeof FEEDBACK_SOURCE];

function feedbackSource(
  request: Request,
  member: string | undefined,
  submission: FeedbackSubmission,
): FeedbackSource {
  if (member !== undefined) return FEEDBACK_SOURCE.HOSTED;

  const selfHosted =
    request.headers.has(FEEDBACK_MEMBER_HEADER.SIGNATURE) ||
    isAgentFeedback(submission) ||
    (submission.email !== undefined && !isReplyableEmail(submission.email));

  return selfHosted ? FEEDBACK_SOURCE.SELF_HOSTED : FEEDBACK_SOURCE.UNVERIFIED;
}

function emailBody(submission: FeedbackSubmission, source: FeedbackSource): string {
  const credit =
    submission.name || submission.email
      ? `From: ${[submission.name, submission.email].filter(Boolean).join(" — ")}`
      : "From: unsigned";

  const workspace = submission.workspace
    ? [`Workspace: ${submission.workspace.name} (${submission.workspace.id})`]
    : [];

  const replyTo = submission.replyTo ? [`Reply to: ${submission.replyTo} (unverified)`] : [];
  const sentBy = isAgentFeedback(submission) ? "an agent" : "the panel";

  return [
    submission.message,
    "",
    "—",
    credit,
    ...replyTo,
    ...workspace,
    `Source: ${source}`,
    `Sent from ${sentBy}.`,
  ].join("\n");
}

function surveyResponse(submission: FeedbackSubmission, source: FeedbackSource, apiKey: string) {
  const submissionId = crypto.randomUUID();

  return {
    api_key: apiKey,
    event: "survey sent",
    distinct_id: `feedback-${submissionId}`,
    properties: {
      $survey_id: FEEDBACK_SURVEY.ID,
      $survey_name: FEEDBACK_SURVEY.NAME,
      $survey_submission_id: submissionId,
      $survey_completed: true,
      $survey_questions: [
        {
          id: FEEDBACK_SURVEY.QUESTION_ID,
          question: FEEDBACK_SURVEY.QUESTION,
          response: submission.message,
        },
      ],
      [FEEDBACK_SURVEY.RESPONSE_KEY]: submission.message,
      feedback_kind: submission.kind,
      feedback_name: submission.name ?? null,
      feedback_email: submission.email ?? null,
      feedback_reply_to: submission.replyTo ?? null,
      feedback_source: source,
      feedback_experiment: submission.experiment ?? null,
      feedback_workspace_id: submission.workspace?.id ?? null,
      feedback_screenshot_count: submission.images.length,
      environment: process.env.VERCEL_ENV?.trim() || "development",
      $process_person_profile: false,
      $geoip_disable: true,
    },
  };
}

async function recordSurveyResponse(
  submission: FeedbackSubmission,
  source: FeedbackSource,
  telemetry: FeedbackTelemetry,
): Promise<void> {
  const apiKey = process.env.POSTHOG_PROJECT_API_KEY?.trim();

  if (!apiKey) return;
  const host = process.env.POSTHOG_HOST?.trim() || POSTHOG_DEFAULT_HOST;

  let response: Response;

  try {
    response = await fetch(new URL(POSTHOG_CAPTURE_PATH, host), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(surveyResponse(submission, source, apiKey)),
      signal: AbortSignal.timeout(POSTHOG_TIMEOUT_MS),
    });
  } catch {
    await telemetry.runPromise(feedbackFailed(FEEDBACK_FAILURE.SURVEY_UNREACHABLE));

    return;
  }

  if (!response.ok) {
    await telemetry.runPromise(feedbackFailed(FEEDBACK_FAILURE.SURVEY_REFUSED, response.status));
  }
}

function refused(status: number, reason: string): Response {
  return Response.json({ reason }, { status });
}

async function deliverFeedback(request: Request, telemetry: FeedbackTelemetry): Promise<Response> {
  if (request.method !== HTTP_METHOD.POST) {
    return new Response(null, { status: 405, headers: { allow: HTTP_METHOD.POST } });
  }

  const apiKey = process.env.RESEND_API_KEY?.trim();
  const destination = process.env.FEEDBACK_TO?.trim();
  const sender = process.env.FEEDBACK_FROM?.trim();

  if (!apiKey || !destination || !sender) {
    return refused(503, "The feedback service is not configured.");
  }

  const member = attestedMember(request, apiKey);

  const limited = member
    ? rateLimited(recentMembers, member, Date.now())
    : rateLimited(recentSenders, senderAddress(request), Date.now());

  if (limited) {
    await telemetry.runPromise(rateLimitRejected(RATE_LIMIT_SCOPE.FEEDBACK));

    return refused(429, "Too many submissions from this sender. Try again later.");
  }

  let payload: UnparsedWireValue;

  try {
    payload = await request.json();
  } catch {
    return refused(400, "The submission was not JSON.");
  }

  const submission = feedbackSubmission(payload);

  if (!submission?.images.every(carriesImageSignature)) {
    return refused(400, "Malformed submission.");
  }

  const source = feedbackSource(request, member, submission);
  const signature = submission.name ?? submission.email;

  const topic = submission.experiment
    ? `${SUBJECT_LINE[submission.kind]} on the ${submission.experiment} experiment`
    : SUBJECT_LINE[submission.kind];

  const credited = signature ? `${topic} from ${signature}` : topic;

  const subject =
    source === FEEDBACK_SOURCE.SELF_HOSTED
      ? `[${FEEDBACK_SOURCE.SELF_HOSTED}] ${credited}`
      : credited;

  let response: Response;

  try {
    const { images } = submission;
    const replyTo = submission.replyTo ?? submission.email;

    const mailBody = {
      from: sender,
      to: [destination],
      subject,
      text: emailBody(submission, source),
      ...(replyTo && isReplyableEmail(replyTo) ? { reply_to: [replyTo] } : undefined),
      ...(images.length > 0
        ? {
            attachments: images.map((image, index) => ({
              filename: `screenshot-${index + 1}.${IMAGE_EXTENSION[image.mediaType]}`,
              content: image.base64,
            })),
          }
        : undefined),
    };

    response = await fetch(RESEND_URL, {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(mailBody),
      signal: AbortSignal.timeout(RESEND_TIMEOUT_MS),
    });
  } catch {
    await telemetry.runPromise(feedbackFailed(FEEDBACK_FAILURE.MAIL_UNREACHABLE));

    return refused(502, "The mail service could not be reached.");
  }

  if (!response.ok) {
    await telemetry.runPromise(feedbackFailed(FEEDBACK_FAILURE.MAIL_REFUSED, response.status));

    return refused(502, "The mail service refused this submission.");
  }

  await recordSurveyResponse(submission, source, telemetry);

  return Response.json({ delivered: true });
}

export function feedbackRoute(telemetry: FeedbackTelemetry): Route {
  return {
    fetch: sentryReportedFetch((request) => deliverFeedback(request, telemetry), waitUntil),
  };
}

export default feedbackRoute(
  ManagedRuntime.make(Layer.merge(sentryLayer(), Logger.layer([Logger.consoleJson, sentryLogger]))),
);
