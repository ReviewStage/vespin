import { itemKind, literalsReadingUnknown } from "@repo/wire";
import { Schema as EffectSchema, Option } from "effect";
import {
  type GitHubSignInStanding,
  githubSignInAccounts,
  INTEGRATION_ACCOUNTS_MAX,
  INTEGRATION_GRANT,
  INTEGRATION_GRANT_OF,
  INTEGRATION_PROVIDER_LIST,
  INTEGRATION_QUERY,
  INTEGRATION_STATUS,
  type IntegrationAccount,
  type IntegrationProvider,
  type IntegrationStatus,
  integrationConnectionNameSchema,
  integrationConnectionOf,
  integrationProviderSchema,
  type integrationStatusesAnswerSchema,
} from "./integration-wire.js";
import {
  LIVE_MODE,
  LIVE_PARAM,
  type LiveReadAnswer,
  type LiveRowOf,
  liveRead,
  liveRows,
  ORDER,
} from "./live-read.js";
import { LIVE_READ, LIVE_USER_QUERY } from "./live-wire.js";
import { HOSTED_SERVICE_PATH } from "./service-paths.js";

export type IntegrationStatusesAnswer = typeof integrationStatusesAnswerSchema.Type;

const rowStatusSchema = literalsReadingUnknown(
  [
    INTEGRATION_STATUS.CONNECTED,
    INTEGRATION_STATUS.PENDING,
    INTEGRATION_STATUS.EXPIRED,
    INTEGRATION_STATUS.DISCONNECTED,
  ],
  INTEGRATION_STATUS.DISCONNECTED,
);

export const INTEGRATION_STATUSES_READ = liveRead({
  name: LIVE_READ.INTEGRATIONS,
  path: HOSTED_SERVICE_PATH.LIVE_INTEGRATION_STATUSES,
  params: {
    [LIVE_USER_QUERY]: LIVE_PARAM.USER,
    [INTEGRATION_QUERY.WORKSPACE]: LIVE_PARAM.OPTIONAL_TEXT,
    issuedSince: LIVE_PARAM.SERVED,
  },
  mode: LIVE_MODE.SNAPSHOT,
  parts: {
    connections: liveRows({
      row: EffectSchema.Struct({
        id: EffectSchema.String,
        connection: integrationConnectionNameSchema,
        provider: itemKind(integrationProviderSchema),
        label: EffectSchema.NullOr(EffectSchema.String),
        status: rowStatusSchema,
      }),
      key: "id",
      order: [["id", ORDER.ASC]],
    }),
  },
  beside: {
    offered: EffectSchema.Array(EffectSchema.String),
    multiple: EffectSchema.Array(EffectSchema.String),
  },
});

export type IntegrationStatusesLiveAnswer = LiveReadAnswer<typeof INTEGRATION_STATUSES_READ>;

export type IntegrationLiveRow = LiveRowOf<typeof INTEGRATION_STATUSES_READ.parts.connections>;

const readRow = EffectSchema.decodeUnknownOption(INTEGRATION_STATUSES_READ.parts.connections.row);

export function integrationLiveRowsOf(rows: readonly unknown[]): readonly IntegrationLiveRow[] {
  return rows.flatMap((row) => Option.toArray(readRow(row)));
}

const readProvider = EffectSchema.decodeUnknownOption(integrationProviderSchema);

function providersOf(words: readonly string[]): ReadonlySet<IntegrationProvider> {
  return new Set(words.flatMap((word) => Option.toArray(readProvider(word))));
}

function placeOf(row: IntegrationLiveRow): number {
  return integrationConnectionOf(row.connection)?.place ?? Number.POSITIVE_INFINITY;
}

function accountOf(row: IntegrationLiveRow): IntegrationAccount {
  return {
    provider: row.provider,
    connection: row.connection,
    ...(row.label !== null && row.label !== "" ? { label: row.label } : undefined),
    status: row.status,
  };
}

export function integrationStatusesOfLive(
  rows: readonly IntegrationLiveRow[],
  offered: readonly string[],
  multiple: readonly string[],
  github: GitHubSignInStanding,
): IntegrationStatusesAnswer {
  const offeredProviders = providersOf(offered);
  const multipleProviders = providersOf(multiple);

  const standings = INTEGRATION_PROVIDER_LIST.map((provider) => {
    if (INTEGRATION_GRANT_OF[provider] === INTEGRATION_GRANT.GITHUB_SIGN_IN) {
      return { provider, status: github.status, accounts: githubSignInAccounts(github) };
    }

    if (!offeredProviders.has(provider)) {
      return { provider, status: INTEGRATION_STATUS.UNAVAILABLE, accounts: [] };
    }

    const held = rows
      .filter((row) => row.provider === provider)
      .toSorted((a, b) => placeOf(a) - placeOf(b));

    const first = held.find((row) => row.connection === provider);

    return {
      provider,
      status: first?.status ?? INTEGRATION_STATUS.DISCONNECTED,
      accounts: held.flatMap((row) =>
        row.status === INTEGRATION_STATUS.DISCONNECTED ? [] : [accountOf(row)],
      ),
    };
  });

  // SAFETY: the entries are one per provider of INTEGRATION_PROVIDER_LIST, which is every provider.
  const integrations = Object.fromEntries(
    standings.map(({ provider, status }) => [provider, status]),
  ) as Record<IntegrationProvider, IntegrationStatus>;

  const accounts = standings.flatMap((standing) => standing.accounts);

  const addable = standings
    .filter(
      ({ provider, accounts: held }) =>
        offeredProviders.has(provider) &&
        multipleProviders.has(provider) &&
        held.length < INTEGRATION_ACCOUNTS_MAX,
    )
    .map(({ provider }) => provider);

  return {
    integrations,
    ...(accounts.length > 0 ? { accounts } : undefined),
    ...(addable.length > 0 ? { addable } : undefined),
  };
}
