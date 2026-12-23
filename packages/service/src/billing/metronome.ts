import {
  INCLUDED_USAGE_MICRO_USD,
  USAGE_KIND,
  type UsageKind,
} from "@repo/database/usage-vocabulary";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { HTTP_METHOD, HTTP_STATUS, type UnparsedWireValue } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { Data, Duration, Effect, Redacted, Result, Schedule, Schema } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import { accountCall, callAnswered, EXCESS_KEYS, fixedBearer } from "../core.js";
import type { MetronomeAccount } from "./billing-environment.js";

export const METRONOME = {
  BASE_URL: "https://api.metronome.com",
  CUSTOMERS_PATH: "/v1/customers",
  CREATE_CONTRACT_PATH: "/v1/contracts/create",
  LIST_CONTRACTS_PATH: "/v2/contracts/list",
  INGEST_PATH: "/v1/ingest",
  SET_BILLING_PROVIDER_PATH: "/v1/setCustomerBillingProviderConfigurations",
  EDIT_CONTRACT_PATH: "/v2/contracts/edit",
  INGEST_BATCH: 100,
  REQUEST_TIMEOUT_MS: 15_000,
} as const;

export const METRONOME_USAGE = {
  [USAGE_KIND.SANDBOX_SESSION]: { eventType: "sandbox_session", costProperty: "cost_micro_usd" },
} as const satisfies Record<UsageKind, { eventType: string; costProperty: string }>;

const USAGE_STATEMENT_SCHEDULE = { frequency: "MONTHLY", day: "FIRST_OF_MONTH" } as const;

const INCLUDED_CREDIT = {
  NAME: "Included usage",
  PRIORITY: 1,
  DURATION: { value: 1, unit: "PERIODS" },
  PRORATION: "NONE",
  ROLLOVER_FRACTION: 0,
} as const;

const CONTRACT_NAME = `${PRODUCT_NAME} usage`;

const MICRO_USD_PER_CENT = 10_000;

const RETRY = {
  FIRST_WAIT: Duration.seconds(1),
  TIMES: 4,
} as const;

const RETRIED_STATUS = {
  TOO_MANY_REQUESTS: 429,
  SERVER_ERROR_FROM: 500,
} as const;

const MESSAGE_LIMIT = 300;

export class MetronomeCallFailed extends Data.TaggedError("MetronomeCallFailed")<{
  readonly path: string;
  readonly status: number | undefined;
  readonly message: string;
  readonly retryable: boolean;
}> {}

export interface MetronomeEvent {
  readonly transaction_id: string;
  readonly customer_id: string;
  readonly event_type: string;
  readonly timestamp: string;
  readonly properties: Readonly<Record<string, string>>;
}

interface MetronomeCustomerInput {
  readonly name: string;
  readonly ingest_aliases: readonly string[];
}

interface MetronomeContractInput {
  readonly customer_id: string;
  readonly rate_card_id: string;
  readonly starting_at: string;
  readonly name: string;
  readonly uniqueness_key: string;
  readonly usage_statement_schedule: typeof USAGE_STATEMENT_SCHEDULE;
  readonly recurring_credits: readonly {
    readonly name: string;
    readonly product_id: string;
    readonly priority: number;
    readonly access_amount: { readonly unit_price: number; readonly quantity: number };
    readonly commit_duration: typeof INCLUDED_CREDIT.DURATION;
    readonly starting_at: string;
    readonly proration: typeof INCLUDED_CREDIT.PRORATION;
    readonly rollover_fraction: number;
  }[];
}

const STRIPE_PROVIDER = {
  BILLING_PROVIDER: "stripe",
  DELIVERY_METHOD: "direct_to_billing_provider",
  COLLECTION_METHOD: "charge_automatically",
  EFFECTIVE_AT: "START_OF_CURRENT_PERIOD",
} as const;

interface MetronomeBillingProviderInput {
  readonly data: readonly {
    readonly customer_id: string;
    readonly billing_provider: typeof STRIPE_PROVIDER.BILLING_PROVIDER;
    readonly delivery_method: typeof STRIPE_PROVIDER.DELIVERY_METHOD;
    readonly configuration: {
      readonly stripe_customer_id: string;
      readonly stripe_collection_method: typeof STRIPE_PROVIDER.COLLECTION_METHOD;
    };
  }[];
}

interface MetronomeContractEditInput {
  readonly customer_id: string;
  readonly contract_id: string;
  readonly add_billing_provider_configuration_update: {
    readonly billing_provider_configuration: {
      readonly billing_provider: typeof STRIPE_PROVIDER.BILLING_PROVIDER;
      readonly delivery_method: typeof STRIPE_PROVIDER.DELIVERY_METHOD;
    };
    readonly schedule: { readonly effective_at: typeof STRIPE_PROVIDER.EFFECTIVE_AT };
  };
}

interface MetronomeContractListInput {
  readonly customer_id: string;
}

type MetronomeRequestBody =
  | MetronomeCustomerInput
  | MetronomeContractInput
  | MetronomeContractListInput
  | readonly MetronomeEvent[]
  | MetronomeBillingProviderInput
  | MetronomeContractEditInput;

const CreatedSchema = Schema.Struct({ data: Schema.Struct({ id: Schema.String }) });

const readCreated = readEither(CreatedSchema, { excess: EXCESS_KEYS.DROP });

const CustomersSchema = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({ id: Schema.String, ingest_aliases: Schema.Array(Schema.String) }),
  ),
});

const readCustomers = readEither(CustomersSchema, { excess: EXCESS_KEYS.DROP });

const ContractsSchema = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({ id: Schema.String, uniqueness_key: Schema.optionalKey(Schema.String) }),
  ),
});

const readContracts = readEither(ContractsSchema, { excess: EXCESS_KEYS.DROP });

const ErrorSchema = Schema.Struct({ message: Schema.String });

const readError = readEither(ErrorSchema, { excess: EXCESS_KEYS.DROP });

function retryableStatus(status: number): boolean {
  return status === RETRIED_STATUS.TOO_MANY_REQUESTS || status >= RETRIED_STATUS.SERVER_ERROR_FROM;
}

function metronomeRequest(
  account: MetronomeAccount,
  path: string,
  body?: MetronomeRequestBody,
): Effect.Effect<UnparsedWireValue, MetronomeCallFailed, HttpClient.HttpClient> {
  const call = accountCall({
    baseUrl: METRONOME.BASE_URL,
    credential: fixedBearer(Redacted.value(account.apiToken)),
    requestTimeoutMs: METRONOME.REQUEST_TIMEOUT_MS,
  });

  const once = Effect.gen(function* () {
    const answer = yield* call.send(
      body === undefined
        ? { method: HTTP_METHOD.GET, path }
        : { method: HTTP_METHOD.POST, path, body: JSON.stringify(body) },
    );

    if (!callAnswered(answer)) {
      return yield* new MetronomeCallFailed({
        path,
        status: undefined,
        message: answer.errorName ?? answer.fault,
        retryable: true,
      });
    }

    const response = answer.response;

    const read = yield* Effect.promise(
      (): Promise<UnparsedWireValue> => response.json().catch(() => undefined),
    );

    if (answer.response.ok) return read;
    const refusal = readError(read);

    return yield* new MetronomeCallFailed({
      path,
      status: answer.response.status,
      message: Result.isSuccess(refusal) ? refusal.success.message.slice(0, MESSAGE_LIMIT) : "",
      retryable: retryableStatus(answer.response.status),
    });
  });

  const bounded = once.pipe(
    Effect.timeoutOrElse({
      duration: Duration.millis(METRONOME.REQUEST_TIMEOUT_MS),
      orElse: () =>
        Effect.fail(
          new MetronomeCallFailed({
            path,
            status: undefined,
            message: "no answer within the deadline",
            retryable: true,
          }),
        ),
    }),
  );

  return bounded.pipe(
    Effect.retry({
      schedule: Schedule.exponential(RETRY.FIRST_WAIT),
      times: RETRY.TIMES,
      while: (failure) => failure.retryable,
    }),
  );
}

function idIn(path: string, id: string | undefined): Effect.Effect<string, MetronomeCallFailed> {
  return id === undefined
    ? Effect.fail(
        new MetronomeCallFailed({
          path,
          status: undefined,
          message: "the answer named no id",
          retryable: false,
        }),
      )
    : Effect.succeed(id);
}

function createdId(
  path: string,
  read: UnparsedWireValue,
): Effect.Effect<string, MetronomeCallFailed> {
  const created = readCreated(read);

  return idIn(path, Result.isSuccess(created) ? created.success.data.id : undefined);
}

function alreadyMade(failure: MetronomeCallFailed): boolean {
  return failure.status === HTTP_STATUS.CONFLICT;
}

const standingCustomerId = Effect.fn("web/standingMetronomeCustomerId")(function* (
  account: MetronomeAccount,
  organizationId: string,
) {
  const query = new URLSearchParams({ ingest_alias: organizationId });
  const path = `${METRONOME.CUSTOMERS_PATH}?${query}`;
  const customers = readCustomers(yield* metronomeRequest(account, path));

  const standing = Result.isSuccess(customers)
    ? customers.success.data.find((customer) => customer.ingest_aliases.includes(organizationId))
    : undefined;

  return yield* idIn(path, standing?.id);
});

const standingContractId = Effect.fn("web/standingMetronomeContractId")(function* (
  account: MetronomeAccount,
  organizationId: string,
  customerId: string,
) {
  const path = METRONOME.LIST_CONTRACTS_PATH;

  const contracts = readContracts(
    yield* metronomeRequest(account, path, { customer_id: customerId }),
  );

  const standing = Result.isSuccess(contracts)
    ? contracts.success.data.find((contract) => contract.uniqueness_key === organizationId)
    : undefined;

  return yield* idIn(path, standing?.id);
});

export const createMetronomeCustomer = Effect.fn("web/createMetronomeCustomer")(function* (
  account: MetronomeAccount,
  organizationId: string,
) {
  return yield* metronomeRequest(account, METRONOME.CUSTOMERS_PATH, {
    name: organizationId,
    ingest_aliases: [organizationId],
  }).pipe(
    Effect.flatMap((read) => createdId(METRONOME.CUSTOMERS_PATH, read)),
    Effect.catchIf(alreadyMade, () => standingCustomerId(account, organizationId)),
  );
});

export const createMetronomeContract = Effect.fn("web/createMetronomeContract")(function* (
  account: MetronomeAccount,
  contract: {
    readonly organizationId: string;
    readonly customerId: string;
    readonly startingAt: Date;
  },
) {
  const startingAt = contract.startingAt.toISOString();

  return yield* metronomeRequest(account, METRONOME.CREATE_CONTRACT_PATH, {
    customer_id: contract.customerId,
    rate_card_id: account.rateCardId,
    starting_at: startingAt,
    name: CONTRACT_NAME,
    uniqueness_key: contract.organizationId,
    usage_statement_schedule: USAGE_STATEMENT_SCHEDULE,
    recurring_credits: [
      {
        name: INCLUDED_CREDIT.NAME,
        product_id: account.creditProductId,
        priority: INCLUDED_CREDIT.PRIORITY,
        access_amount: { unit_price: INCLUDED_USAGE_MICRO_USD / MICRO_USD_PER_CENT, quantity: 1 },
        commit_duration: INCLUDED_CREDIT.DURATION,
        starting_at: startingAt,
        proration: INCLUDED_CREDIT.PRORATION,
        rollover_fraction: INCLUDED_CREDIT.ROLLOVER_FRACTION,
      },
    ],
  }).pipe(
    Effect.flatMap((read) => createdId(METRONOME.CREATE_CONTRACT_PATH, read)),
    Effect.catchIf(alreadyMade, () =>
      standingContractId(account, contract.organizationId, contract.customerId),
    ),
  );
});

export const ingestMetronomeEvents = Effect.fn("web/ingestMetronomeEvents")(function* (
  account: MetronomeAccount,
  events: readonly MetronomeEvent[],
) {
  yield* metronomeRequest(account, METRONOME.INGEST_PATH, events);
});

export const linkMetronomeToStripe = Effect.fn("web/linkMetronomeToStripe")(function* (
  account: MetronomeAccount,
  link: {
    readonly customerId: string;
    readonly contractId: string;
    readonly stripeCustomerId: string;
  },
) {
  yield* metronomeRequest(account, METRONOME.SET_BILLING_PROVIDER_PATH, {
    data: [
      {
        customer_id: link.customerId,
        billing_provider: STRIPE_PROVIDER.BILLING_PROVIDER,
        delivery_method: STRIPE_PROVIDER.DELIVERY_METHOD,
        configuration: {
          stripe_customer_id: link.stripeCustomerId,
          stripe_collection_method: STRIPE_PROVIDER.COLLECTION_METHOD,
        },
      },
    ],
  });

  yield* metronomeRequest(account, METRONOME.EDIT_CONTRACT_PATH, {
    customer_id: link.customerId,
    contract_id: link.contractId,
    add_billing_provider_configuration_update: {
      billing_provider_configuration: {
        billing_provider: STRIPE_PROVIDER.BILLING_PROVIDER,
        delivery_method: STRIPE_PROVIDER.DELIVERY_METHOD,
      },
      schedule: { effective_at: STRIPE_PROVIDER.EFFECTIVE_AT },
    },
  });
});
