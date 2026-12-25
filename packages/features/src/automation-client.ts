import { readEither } from "@repo/wire/effect";
import { Effect, Result } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import type { HostedServiceOptions } from "./account-call.js";
import { withWebhookUrl } from "./automation-live.js";
import {
  AUTOMATION_CALL_FAILURE,
  AUTOMATION_RENAMES,
  type AutomationChangeParams,
  type AutomationCreateParams,
  type AutomationDeletedView,
  type AutomationIdParams,
  type AutomationListParams,
  type AutomationListView,
  type AutomationRunParams,
  type AutomationRunsDailyParams,
  type AutomationRunsDailyView,
  type AutomationRunsView,
  type AutomationRunView,
  type AutomationView,
  type AutomationWorkspaceRunsView,
  automationChangeParamsSchema,
  automationCreateParamsSchema,
} from "./automation-view.js";
import type { automationChangeRequestSchema } from "./automation-wire.js";
import { askLiveRead, type HostedPoll, hostedCall } from "./hosted-call.js";
import { type HostedClient, hostedClient } from "./hosted-link.js";
import type { AnyLiveRead, LiveReadAsked } from "./live-read.js";

function summaryOnly(serviceBaseUrl: string, read: AutomationView): AutomationView {
  if ("failure" in read) return read;

  return { ...read, automation: withWebhookUrl(serviceBaseUrl, read.automation) };
}

export class HostedAutomationClient {
  readonly #hosted: HostedClient;
  readonly #serviceBaseUrl: string;

  constructor(options: HostedServiceOptions) {
    this.#serviceBaseUrl = options.serviceBaseUrl;
    this.#hosted = hostedClient({
      baseUrl: options.serviceBaseUrl,
      credential: options.credential,
      requestTimeoutMs: options.requestTimeoutMs,
    });
  }

  list(
    params: AutomationListParams,
  ): Effect.Effect<AutomationListView, never, HttpClient.HttpClient> {
    const query = {
      ...(params.taskId === undefined ? undefined : { taskId: params.taskId }),
      ...(params.workspaceId === undefined ? undefined : { workspaceId: params.workspaceId }),
    };

    return Effect.map(
      hostedCall(this.#hosted.automations.list, query, { as: AUTOMATION_RENAMES }),
      (read): AutomationListView =>
        "failure" in read
          ? read
          : {
              automations: read.automations.map((each) =>
                withWebhookUrl(this.#serviceBaseUrl, each),
              ),
            },
    );
  }

  create(
    params: AutomationCreateParams,
  ): Effect.Effect<AutomationView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(automationCreateParamsSchema)(params));

    if (admitted === undefined) return Effect.succeed({ failure: AUTOMATION_CALL_FAILURE.INVALID });

    return Effect.map(
      hostedCall(this.#hosted.automations.create, admitted, { as: AUTOMATION_RENAMES }),
      (read) => summaryOnly(this.#serviceBaseUrl, read),
    );
  }

  change(
    params: AutomationChangeParams,
  ): Effect.Effect<AutomationView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(automationChangeParamsSchema)(params));

    if (admitted === undefined) return Effect.succeed({ failure: AUTOMATION_CALL_FAILURE.INVALID });

    return this.#changed(admitted.automationId, admitted.change);
  }

  replaceWebhookSecret(params: {
    readonly automationId: string;
    readonly webhookSecretHash: string;
  }): Effect.Effect<AutomationView, never, HttpClient.HttpClient> {
    return this.#changed(params.automationId, { webhookSecretHash: params.webhookSecretHash });
  }

  remove(
    params: AutomationIdParams,
  ): Effect.Effect<AutomationDeletedView, never, HttpClient.HttpClient> {
    return Effect.map(
      hostedCall(
        this.#hosted.automations.remove,
        { id: params.automationId },
        { as: AUTOMATION_RENAMES },
      ),
      (read): AutomationDeletedView =>
        "failure" in read
          ? read
          : read.txid === undefined
            ? { deleted: true }
            : { deleted: true, txid: read.txid },
    );
  }

  runNow(
    params: AutomationRunParams,
  ): Effect.Effect<AutomationRunView, never, HttpClient.HttpClient> {
    const body = {
      idempotencyKey: params.idempotencyKey,
      ...(params.payload === undefined ? undefined : { payload: params.payload }),
      ...(params.replayRunId === undefined ? undefined : { replayRunId: params.replayRunId }),
    };

    return Effect.map(
      hostedCall(
        this.#hosted.automations.run,
        {
          params: { id: params.automationId },
          body,
        },
        { as: AUTOMATION_RENAMES },
      ),
      (read): AutomationRunView => ("failure" in read ? read : read.body),
    );
  }

  runs(
    params: AutomationIdParams & { readonly before?: string },
  ): Effect.Effect<AutomationRunsView, never, HttpClient.HttpClient> {
    return hostedCall(
      this.#hosted.automations.runs,
      params.before === undefined
        ? { id: params.automationId }
        : { id: params.automationId, before: params.before },
      { as: AUTOMATION_RENAMES },
    );
  }

  runsDaily(
    params: AutomationRunsDailyParams,
  ): Effect.Effect<AutomationRunsDailyView, never, HttpClient.HttpClient> {
    return hostedCall(
      this.#hosted.automations.runsDaily,
      {
        id: params.automationId,
        ...(params.from === undefined ? undefined : { from: params.from }),
        ...(params.to === undefined ? undefined : { to: params.to }),
      },
      { as: AUTOMATION_RENAMES },
    );
  }

  workspaceRuns(params: {
    readonly workspaceId: string;
    readonly before: string;
  }): Effect.Effect<AutomationWorkspaceRunsView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.automations.workspaceRuns, params, {
      as: AUTOMATION_RENAMES,
    });
  }

  #changed(
    automationId: string,
    change: typeof automationChangeRequestSchema.Encoded,
  ): Effect.Effect<AutomationView, never, HttpClient.HttpClient> {
    return Effect.map(
      hostedCall(
        this.#hosted.automations.change,
        { params: { id: automationId }, body: change },
        { as: AUTOMATION_RENAMES },
      ),
      (read) => summaryOnly(this.#serviceBaseUrl, read),
    );
  }

  liveRead<Read extends AnyLiveRead>(read: Read, params: LiveReadAsked<Read>, poll?: HostedPoll) {
    return askLiveRead(this.#hosted.live, read, params, poll, AUTOMATION_RENAMES);
  }
}
