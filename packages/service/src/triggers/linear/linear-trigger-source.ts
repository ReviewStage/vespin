import { createHash } from "node:crypto";
import {
  activeInstallationWorkspace,
  markIntegrationInstallationDeleted,
} from "@repo/database/models/integration-installation-store";
import {
  INTEGRATION_TRIGGER_FILTER,
  LINEAR_TRIGGER_EVENT,
  type LinearTriggerEvent,
  TRIGGER_PROVIDER,
} from "@repo/features/trigger-catalog";
import { Clock, Duration, Effect, Option, Result, Schema } from "effect";
import { HOSTED_HTTP_STATUS } from "../../http/http.js";
import { parseJsonBytes } from "../../http/http-effect.js";
import {
  boundedSummary,
  hmacVerifier,
  type NormalizedEvent,
  readDelivery,
  TRIGGER_REFUSAL,
  type TriggerAttributes,
  type TriggerDelivery,
  type TriggerSource,
} from "../trigger-source.js";
import { LinearApp } from "./linear-app-config.js";

const LINEAR_TRIGGER_PATH = "/api/triggers/linear";

const LINEAR_HEADER = {
  SIGNATURE: "linear-signature",
  DELIVERY: "linear-delivery",
} as const;

const LINEAR_TYPE = {
  ISSUE: "Issue",
  COMMENT: "Comment",
  OAUTH_APP: "OAuthApp",
} as const;

const LINEAR_ACTION = {
  CREATE: "create",
  UPDATE: "update",
  REVOKED: "revoked",
} as const;

const REPLAY_WINDOW = Duration.minutes(1);

const SUMMARY_VALUE_CHARS = 512;

const DESCRIPTION_CHARS = 1_500;

const verifySignature = hmacVerifier({
  source: TRIGGER_PROVIDER.LINEAR,
  header: LINEAR_HEADER.SIGNATURE,
  encoding: "hex",
});

const OptionalText = Schema.optionalKey(Schema.NullOr(Schema.String));

const EnvelopeSchema = Schema.Struct({
  action: Schema.String,
  type: Schema.String,
  organizationId: Schema.String,
});

const StampSchema = Schema.Struct({ webhookTimestamp: Schema.Number });

const NamedSchema = Schema.Struct({ id: Schema.String, name: Schema.String });

const TeamSchema = Schema.Struct({ id: Schema.String, key: Schema.String, name: Schema.String });

const ActorSchema = Schema.Struct({
  id: OptionalText,
  name: OptionalText,
  type: OptionalText,
});

const IssueSchema = Schema.Struct({
  id: Schema.String,
  identifier: Schema.String,
  title: Schema.String,
  description: OptionalText,
  url: OptionalText,
  priorityLabel: OptionalText,
  team: Schema.optionalKey(Schema.NullOr(TeamSchema)),
  state: Schema.optionalKey(Schema.NullOr(NamedSchema)),
  assignee: Schema.optionalKey(Schema.NullOr(NamedSchema)),
  assigneeId: OptionalText,
  labels: Schema.optionalKey(Schema.Array(NamedSchema)),
  labelIds: Schema.optionalKey(Schema.Array(Schema.String)),
});

const IssueDeliverySchema = Schema.Struct({
  actor: Schema.optionalKey(Schema.NullOr(ActorSchema)),
  data: IssueSchema,
  url: OptionalText,
  updatedFrom: Schema.optionalKey(
    Schema.NullOr(
      Schema.Struct({
        assigneeId: Schema.optionalKey(Schema.NullOr(Schema.String)),
        stateId: Schema.optionalKey(Schema.NullOr(Schema.String)),
        labelIds: Schema.optionalKey(Schema.NullOr(Schema.Array(Schema.String))),
      }),
    ),
  ),
});

const CommentDeliverySchema = Schema.Struct({
  actor: Schema.optionalKey(Schema.NullOr(ActorSchema)),
  url: OptionalText,
  data: Schema.Struct({
    id: Schema.String,
    body: Schema.String,
    botActor: Schema.optionalKey(Schema.NullOr(Schema.Unknown)),
    user: Schema.optionalKey(Schema.NullOr(NamedSchema)),
    issue: Schema.optionalKey(
      Schema.NullOr(
        Schema.Struct({
          id: Schema.String,
          identifier: Schema.String,
          title: Schema.String,
          url: OptionalText,
          team: Schema.optionalKey(Schema.NullOr(TeamSchema)),
        }),
      ),
    ),
  }),
});

type IssueDelivery = typeof IssueDeliverySchema.Type;

type CommentDelivery = typeof CommentDeliverySchema.Type;

type Actor = typeof ActorSchema.Type;

type Team = typeof TeamSchema.Type;

function present(value: string | null | undefined): string | undefined {
  const trimmed = value?.trim();

  return trimmed === undefined || trimmed.length === 0 ? undefined : trimmed;
}

function field(label: string, value: string | null | undefined): readonly string[] {
  const text = present(value);

  return text === undefined ? [] : [`${label}: ${text.slice(0, SUMMARY_VALUE_CHARS)}`];
}

function clipped(words: string, chars: number): string {
  const characters = Array.from(words);

  return characters.length <= chars ? words : `${characters.slice(0, chars - 1).join("")}…`;
}

function actorWords(actor: Actor | null | undefined): string | undefined {
  const name = present(actor?.name);
  const id = present(actor?.id);

  if (name === undefined) return id === undefined ? undefined : `Linear user ${id}`;

  return id === undefined ? name : `${name} (Linear user ${id})`;
}

function teamValues(team: Team | null | undefined): readonly string[] {
  return team === undefined || team === null ? [] : [team.key, team.name];
}

function dedupeKeyOf(delivery: TriggerDelivery, event: LinearTriggerEvent): string {
  const deliveryId = present(delivery.headers[LINEAR_HEADER.DELIVERY]);
  const hash = createHash("sha256").update(event).update("\n");

  return (deliveryId === undefined ? hash.update(delivery.body) : hash.update(deliveryId)).digest(
    "hex",
  );
}

function issueEventsOf(action: string, read: IssueDelivery): readonly LinearTriggerEvent[] {
  if (action === LINEAR_ACTION.CREATE) return [LINEAR_TRIGGER_EVENT.ISSUE_CREATED];

  if (action !== LINEAR_ACTION.UPDATE) return [];
  const before = read.updatedFrom ?? {};
  const issue = read.data;
  const events: LinearTriggerEvent[] = [];

  if ("assigneeId" in before && present(issue.assigneeId) !== undefined) {
    events.push(LINEAR_TRIGGER_EVENT.ISSUE_ASSIGNED);
  }

  if (addedLabels(read).length > 0) events.push(LINEAR_TRIGGER_EVENT.ISSUE_LABELED);

  if ("stateId" in before) events.push(LINEAR_TRIGGER_EVENT.ISSUE_STATUS_CHANGED);

  return events;
}

function addedLabels(read: IssueDelivery): readonly string[] {
  const before = read.updatedFrom?.labelIds;

  if (before === undefined || before === null) return [];
  const had = new Set(before);
  const added = new Set((read.data.labelIds ?? []).filter((id) => !had.has(id)));

  return (read.data.labels ?? []).filter((label) => added.has(label.id)).map(({ name }) => name);
}

function issueEvent(
  delivery: TriggerDelivery,
  read: IssueDelivery,
  event: LinearTriggerEvent,
): NormalizedEvent {
  const issue = read.data;
  const url = present(issue.url) ?? present(read.url);
  const labels = (issue.labels ?? []).map(({ name }) => name);
  const added = addedLabels(read);
  const status = present(issue.state?.name);
  const description = present(issue.description);

  const attributes: TriggerAttributes = {
    [INTEGRATION_TRIGGER_FILTER.TEAM]: teamValues(issue.team),
    [INTEGRATION_TRIGGER_FILTER.LABEL]:
      event === LINEAR_TRIGGER_EVENT.ISSUE_LABELED ? added : labels,
    [INTEGRATION_TRIGGER_FILTER.STATUS]: status === undefined ? [] : [status],
  };

  return {
    event,
    dedupeKey: dedupeKeyOf(delivery, event),
    subject: {
      id: issue.id,
      title: `${issue.identifier} ${issue.title}`,
      ...(url === undefined ? undefined : { url }),
    },
    attributes,
    summary: boundedSummary([
      ...field("Issue", issue.identifier),
      ...field("Title", issue.title),
      ...field(
        "Team",
        issue.team === undefined || issue.team === null
          ? undefined
          : `${issue.team.name} (${issue.team.key})`,
      ),
      ...field("Status", status),
      ...field("Assignee", issue.assignee?.name),
      ...field("Priority", issue.priorityLabel),
      ...field("Labels", labels.join(", ")),
      ...field("Labels added", added.join(", ")),
      ...field("Caused by", actorWords(read.actor)),
      ...field("Link", url),
      ...(description === undefined
        ? []
        : ["Description:", clipped(description, DESCRIPTION_CHARS)]),
    ]),
  };
}

function commentEvent(
  delivery: TriggerDelivery,
  read: CommentDelivery,
): NormalizedEvent | undefined {
  const comment = read.data;
  const issue = comment.issue;

  if (issue === undefined || issue === null) return undefined;

  if (comment.botActor !== undefined && comment.botActor !== null) return undefined;
  const event = LINEAR_TRIGGER_EVENT.COMMENT_CREATED;
  const url = present(read.url) ?? present(issue.url);

  return {
    event,
    dedupeKey: dedupeKeyOf(delivery, event),
    subject: {
      id: issue.id,
      title: `${issue.identifier} ${issue.title}`,
      ...(url === undefined ? undefined : { url }),
    },
    attributes: { [INTEGRATION_TRIGGER_FILTER.TEAM]: teamValues(issue.team) },
    summary: boundedSummary([
      ...field("Issue", issue.identifier),
      ...field("Title", issue.title),
      ...field(
        "Team",
        issue.team === undefined || issue.team === null
          ? undefined
          : `${issue.team.name} (${issue.team.key})`,
      ),
      ...field("Comment by", actorWords(read.actor) ?? comment.user?.name),
      ...field("Link", url),
      "Comment:",
      clipped(comment.body, DESCRIPTION_CHARS),
    ]),
  };
}

function envelopeOf(delivery: TriggerDelivery) {
  const read = readDelivery(EnvelopeSchema, delivery.payload);

  return Result.isFailure(read) ? undefined : read.success;
}

const freshDelivery = Effect.fnUntraced(function* (body: Uint8Array) {
  const parsed = yield* Effect.result(parseJsonBytes(body));

  if (Result.isFailure(parsed)) return false;
  const stamp = readDelivery(StampSchema, parsed.success);

  if (Result.isFailure(stamp)) return false;
  const now = yield* Clock.currentTimeMillis;

  return Math.abs(now - stamp.success.webhookTimestamp) <= Duration.toMillis(REPLAY_WINDOW);
});

export const linearTriggerSource: TriggerSource<LinearApp> = {
  provider: TRIGGER_PROVIDER.LINEAR,
  path: LINEAR_TRIGGER_PATH,
  acceptedStatus: HOSTED_HTTP_STATUS.OK,
  verify: (request, body) =>
    Effect.gen(function* () {
      const settings = yield* Effect.option((yield* LinearApp).settings);

      if (Option.isNone(settings)) return TRIGGER_REFUSAL.UNCONFIGURED;

      const viewer = verifySignature(request, body, settings.value.webhookSecret);

      if (viewer === undefined) return TRIGGER_REFUSAL.INVALID;

      return (yield* freshDelivery(body)) ? viewer : TRIGGER_REFUSAL.INVALID;
    }),
  lifecycle: (delivery) =>
    Effect.gen(function* () {
      const envelope = envelopeOf(delivery);

      if (envelope?.type !== LINEAR_TYPE.OAUTH_APP) return false;

      if (envelope.action === LINEAR_ACTION.REVOKED) {
        yield* markIntegrationInstallationDeleted(TRIGGER_PROVIDER.LINEAR, envelope.organizationId);
      }

      return true;
    }),
  workspaceOf: (delivery) => {
    const envelope = envelopeOf(delivery);

    return envelope === undefined
      ? Effect.succeed(Option.none())
      : activeInstallationWorkspace(TRIGGER_PROVIDER.LINEAR, envelope.organizationId);
  },
  normalize: (delivery) => {
    const envelope = envelopeOf(delivery);

    if (envelope === undefined) return [];

    if (envelope.type === LINEAR_TYPE.ISSUE) {
      const read = readDelivery(IssueDeliverySchema, delivery.payload);

      if (Result.isFailure(read)) return [];

      return issueEventsOf(envelope.action, read.success).map((event) =>
        issueEvent(delivery, read.success, event),
      );
    }

    if (envelope.type === LINEAR_TYPE.COMMENT && envelope.action === LINEAR_ACTION.CREATE) {
      const read = readDelivery(CommentDeliverySchema, delivery.payload);

      if (Result.isFailure(read)) return [];
      const event = commentEvent(delivery, read.success);

      return event === undefined ? [] : [event];
    }

    return [];
  },
};
