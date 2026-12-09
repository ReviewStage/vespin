import { randomBytes, randomUUID } from "node:crypto";
import type { DatabaseServices } from "@repo/database/core/query";
import {
  type FirewallOwner,
  type KeyRing,
  openFirewallEntries,
  parseKeyRing,
  sealFirewallEntries,
} from "@repo/database/models/provider-key-seal";
import {
  keepFirewallClones,
  keepFirewallLaunch,
  readFirewallClones,
  readFirewallLaunch,
} from "@repo/database/models/sandbox-firewall-store";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import {
  type HeaderRule,
  isSandboxError,
  type NetworkPolicy,
  OPEN_INTERNET,
  SANDBOX_CALL,
  SANDBOX_CAPABILITY,
  type SandboxError,
  type SandboxService,
  type SandboxTarget,
  SandboxUnavailable,
  sandboxProviderCan,
} from "@repo/sandbox";
import type { SandboxProviderKey } from "@repo/wire";
import { Context, DateTime, Effect, Option, Redacted, Result, Schema } from "effect";
import { HostedEnvironment } from "../environment.js";
import type { GitHubTokenAccess } from "../github/github-app.js";

export const LAUNCH_SWAP = {
  CLAUDE: "claude",
  RUNNER: "runner",
  OPENAI_KEY: "openai-key",
  CURSOR_KEY: "cursor-key",
  GEMINI_KEY: "gemini-key",
} as const;

export type LaunchSwapKind = (typeof LAUNCH_SWAP)[keyof typeof LAUNCH_SWAP];

const SWAP_ORDER: readonly LaunchSwapKind[] = Object.values(LAUNCH_SWAP);

const PLACEHOLDER_BYTES = 32;

export const GITHUB_HOST = { GIT: "github.com", API: "api.github.com" } as const;

const GIT_ENDPOINTS = ["info/refs", "git-upload-pack", "git-receive-pack"] as const;

export interface RepositoryCredential {
  readonly token: Redacted.Redacted;
  readonly fullName: string;
  readonly access: GitHubTokenAccess;
}

type HostRules = readonly [host: string, rules: readonly HeaderRule[]];

export interface FirewallEntry {
  readonly rules: Redacted.Redacted<readonly HostRules[]>;
}

export interface FirewallSession extends FirewallOwner {
  readonly name: string;
}

export interface FirewallSources {
  readonly github?: RepositoryCredential | undefined;
  readonly clone?: RepositoryCredential | undefined;
  readonly clones?: readonly RepositoryCredential[] | undefined;
}

export type LaunchSwaps = ReadonlyMap<LaunchSwapKind, FirewallEntry>;

export interface FirewallLaunch {
  readonly agentId: string;
  readonly swaps: LaunchSwaps;
}

interface KeptLaunch {
  readonly agentId: string;
  readonly swaps: LaunchSwaps;
}

export interface PlaceholderSwap {
  readonly domain: string;
  readonly path?: { readonly startsWith: string };
  readonly alsoOn?: readonly Pick<PlaceholderSwap, "domain" | "path">[];
  readonly header: string;
  readonly placeholder: Redacted.Redacted;
  readonly value: Redacted.Redacted;
}

export interface GithubInBox {
  readonly workspace: RepositoryCredential | undefined;
  readonly repositories: readonly RepositoryCredential[];
}

export interface CredentialsInBox {
  readonly providerOf: (name: string) => Effect.Effect<SandboxProviderKey, SandboxError>;
  readonly github: (
    target: SandboxTarget,
    github: GithubInBox,
  ) => Effect.Effect<void, SandboxError>;
  readonly clones: (
    target: SandboxTarget,
    clones: readonly RepositoryCredential[],
  ) => Effect.Effect<void, SandboxError>;
}

export class SandboxCredentialsInBox extends Context.Service<
  SandboxCredentialsInBox,
  CredentialsInBox
>()("@repo/service/SandboxCredentialsInBox") {}

export interface SandboxFirewall {
  readonly write: (
    session: FirewallSession,
    sources: FirewallSources,
  ) => Effect.Effect<void, SandboxError, DatabaseServices>;
  readonly keepLaunch: (
    session: FirewallSession,
    launch: FirewallLaunch,
  ) => Effect.Effect<void, SandboxError, DatabaseServices>;
  readonly keepClones: (
    session: FirewallSession,
    agentId: string,
    clones: readonly RepositoryCredential[],
  ) => Effect.Effect<void, SandboxError, DatabaseServices>;
}

const PathMatchSchema = Schema.Union([
  Schema.Struct({ startsWith: Schema.String }),
  Schema.Struct({ exact: Schema.String }),
]);

const RuleSchema = Schema.Struct({
  match: Schema.optionalKey(
    Schema.Struct({
      path: Schema.optionalKey(PathMatchSchema),
      headers: Schema.optionalKey(
        Schema.Array(
          Schema.Struct({
            key: Schema.Struct({ exact: Schema.String }),
            value: Schema.Struct({ exact: Schema.String }),
          }),
        ),
      ),
    }),
  ),
  transform: Schema.Array(Schema.Struct({ headers: Schema.Record(Schema.String, Schema.String) })),
});

const SealedSwapsSchema = Schema.fromJsonString(
  Schema.Array(
    Schema.Struct({
      slot: Schema.String,
      rules: Schema.Array(Schema.Tuple([Schema.String, Schema.Array(RuleSchema)])),
    }),
  ),
);

const encodeSwaps = Schema.encodeSync(SealedSwapsSchema);
const decodeSwaps = Schema.decodeUnknownResult(SealedSwapsSchema);

type StoredRule = typeof RuleSchema.Type;

function storedOfRule(rule: HeaderRule): StoredRule {
  const headers = Object.entries(rule.headers ?? {}).map(([key, value]) => ({
    key: { exact: key },
    value: { exact: value },
  }));

  const matched = rule.path !== undefined || headers.length > 0;

  return {
    ...(matched
      ? {
          match: {
            ...(rule.path === undefined ? undefined : { path: rule.path }),
            ...(headers.length === 0 ? undefined : { headers }),
          },
        }
      : undefined),
    transform: [{ headers: { ...rule.set } }],
  };
}

function ruleOfStored(stored: StoredRule): HeaderRule {
  const headers = stored.match?.headers;

  return {
    ...(stored.match?.path === undefined ? undefined : { path: stored.match.path }),
    ...(headers === undefined
      ? undefined
      : { headers: Object.fromEntries(headers.map((each) => [each.key.exact, each.value.exact])) }),
    set: Object.assign({}, ...stored.transform.map((each) => each.headers)),
  };
}

const NO_SWAPS: LaunchSwaps = new Map();

function unkept(detail: string): SandboxUnavailable {
  return new SandboxUnavailable({ call: SANDBOX_CALL.NETWORK_POLICY, detail });
}

function entryOf(rules: readonly HostRules[]): FirewallEntry {
  return { rules: Redacted.make(rules) };
}

function authorizing(
  authorization: string,
  path?: { startsWith: string } | { exact: string },
): HeaderRule {
  const set = { authorization };

  return path === undefined ? { set } : { path, set };
}

export function gitUsername(access: GitHubTokenAccess): string {
  return access.kind === GITHUB_ACCESS.TOKEN ? access.githubLogin : "x-access-token";
}

export function gitBasic(token: Redacted.Redacted, access: GitHubTokenAccess): string {
  return `Basic ${Buffer.from(`${gitUsername(access)}:${Redacted.value(token)}`).toString("base64")}`;
}

function gitEndpointRules(fullName: string, authorization: string): readonly HeaderRule[] {
  return GIT_ENDPOINTS.map((endpoint) =>
    authorizing(authorization, { exact: `/${fullName}.git/${endpoint}` }),
  );
}

function githubEntry({ token, access }: RepositoryCredential): FirewallEntry {
  const basic = gitBasic(token, access);

  return entryOf([
    [GITHUB_HOST.GIT, [authorizing(basic)]],
    [GITHUB_HOST.API, [authorizing(basic)]],
  ]);
}

function cloneEntry({ fullName, token, access }: RepositoryCredential): FirewallEntry {
  return entryOf([[GITHUB_HOST.GIT, gitEndpointRules(fullName, gitBasic(token, access))]]);
}

export function placeholderSwap(swap: PlaceholderSwap): FirewallEntry {
  const targets = [{ domain: swap.domain, path: swap.path }, ...(swap.alsoOn ?? [])];

  return entryOf(
    targets.map(
      ({ domain, path }): HostRules => [
        domain,
        [
          {
            ...(path === undefined ? undefined : { path }),
            headers: { [swap.header]: Redacted.value(swap.placeholder) },
            set: { [swap.header]: Redacted.value(swap.value) },
          },
        ],
      ],
    ),
  );
}

export function newPlaceholder(): Redacted.Redacted {
  return Redacted.make(randomBytes(PLACEHOLDER_BYTES).toString("base64url"));
}

export function composePolicy(
  sources: FirewallSources,
  swaps: LaunchSwaps,
  keptClones: readonly FirewallEntry[] = [],
): NetworkPolicy {
  const entries = [
    ...(sources.clone === undefined ? [] : [cloneEntry(sources.clone)]),
    ...(sources.clones ?? []).map(cloneEntry),
    ...keptClones,
    ...(sources.github === undefined ? [] : [githubEntry(sources.github)]),
    ...SWAP_ORDER.flatMap((kind) => {
      const entry = swaps.get(kind);

      return entry === undefined ? [] : [entry];
    }),
  ];

  if (entries.length === 0) return OPEN_INTERNET;
  const hosts = new Map<string, readonly HeaderRule[]>();

  for (const entry of entries) {
    for (const [host, rules] of Redacted.value(entry.rules)) {
      hosts.set(host, [...(hosts.get(host) ?? []), ...rules]);
    }
  }

  return { hosts: Object.fromEntries(hosts) };
}

function sealed(ring: KeyRing, session: FirewallOwner, swaps: LaunchSwaps): string {
  const kinds = [...swaps].map(([slot, entry]) => ({
    slot,
    rules: Redacted.value(entry.rules).map(
      ([host, rules]) => [host, rules.map(storedOfRule)] as const,
    ),
  }));

  return sealFirewallEntries(ring, session, Redacted.make(encodeSwaps(kinds)));
}

function opened(ring: KeyRing, session: FirewallOwner, column: string): LaunchSwaps | undefined {
  const secret = openFirewallEntries(ring, session, column);

  if (Result.isFailure(secret)) return undefined;
  const read = decodeSwaps(Redacted.value(secret.success));

  if (Result.isFailure(read)) return undefined;
  const known = (kind: string): kind is LaunchSwapKind => SWAP_ORDER.some((each) => each === kind);

  return new Map(
    read.success.flatMap(({ slot, rules }) =>
      known(slot)
        ? [
            [
              slot,
              entryOf(rules.map(([host, stored]) => [host, stored.map(ruleOfStored)] as const)),
            ] as const,
          ]
        : [],
    ),
  );
}

const keyRing = Effect.gen(function* () {
  const environment = yield* Effect.serviceOption(HostedEnvironment);
  const ring = Option.getOrUndefined(environment)?.providerKeyEncryptionKeys;
  const parsed = ring === undefined ? undefined : parseKeyRing(ring);

  if (parsed === undefined || Result.isFailure(parsed)) {
    return yield* unkept("the deployment has no key ring to seal the firewall's launch under");
  }

  return parsed.success;
});

const launchKept = (session: FirewallOwner) =>
  Effect.gen(function* () {
    const row = yield* readFirewallLaunch(session);

    if (row === undefined) return undefined;
    const swaps = opened(yield* keyRing, session, row.sealedEntries);

    if (swaps === undefined) {
      yield* Effect.logWarning("a sandbox firewall's launch would not open, and is sent as none");

      return undefined;
    }

    return { agentId: row.agentId, swaps } satisfies KeptLaunch;
  });

const CLONE_SLOT = "clone";

function sealedClones(
  ring: KeyRing,
  session: FirewallOwner,
  entries: readonly FirewallEntry[],
): string {
  const kinds = entries.map((entry) => ({
    slot: CLONE_SLOT,
    rules: Redacted.value(entry.rules).map(
      ([host, rules]) => [host, rules.map(storedOfRule)] as const,
    ),
  }));

  return sealFirewallEntries(ring, session, Redacted.make(encodeSwaps(kinds)));
}

const clonesKept = (session: FirewallOwner) =>
  Effect.gen(function* () {
    const column = yield* readFirewallClones(session);

    if (column === undefined) return [];
    const secret = openFirewallEntries(yield* keyRing, session, column);
    const read = Result.isFailure(secret) ? undefined : decodeSwaps(Redacted.value(secret.success));

    if (read === undefined || Result.isFailure(read)) {
      yield* Effect.logWarning(
        "a sandbox firewall's kept clones would not open, and are sent as none",
      );

      return [];
    }

    return read.success.map(({ rules }) =>
      entryOf(rules.map(([host, stored]) => [host, stored.map(ruleOfStored)] as const)),
    );
  });

const storeUnavailable = (detail: string) =>
  Effect.mapError((failure: SandboxError | { readonly _tag: string }) =>
    isSandboxError(failure) ? failure : unkept(detail),
  );

const inBoxOf = (session: FirewallSession) =>
  Effect.gen(function* () {
    const service = yield* Effect.serviceOption(SandboxCredentialsInBox);

    if (Option.isNone(service)) return undefined;
    const provider = yield* service.value.providerOf(session.name);

    return sandboxProviderCan(provider, SANDBOX_CAPABILITY.EGRESS_SWAP) ? undefined : service.value;
  });

function targetOf(session: FirewallSession): SandboxTarget {
  return { name: session.name, running: session.sandboxSessionId };
}

export function sandboxFirewall(sandbox: SandboxService): SandboxFirewall {
  const sent = (
    session: FirewallSession,
    sources: FirewallSources,
    swaps: LaunchSwaps,
    kept: readonly FirewallEntry[],
  ) => sandbox.updateNetworkPolicy(targetOf(session), composePolicy(sources, swaps, kept));

  return {
    write: (session, sources) =>
      Effect.gen(function* () {
        const inBox = yield* inBoxOf(session);

        if (inBox !== undefined) {
          return yield* inBox.github(targetOf(session), {
            workspace: sources.github,
            repositories: [
              ...(sources.clone === undefined ? [] : [sources.clone]),
              ...(sources.clones ?? []),
            ],
          });
        }

        const [launch, kept] = yield* Effect.all([launchKept(session), clonesKept(session)], {
          concurrency: "unbounded",
        }).pipe(storeUnavailable("the firewall's launch could not be read"));

        yield* sent(session, sources, launch?.swaps ?? NO_SWAPS, kept);
      }).pipe(Effect.withSpan("web/writeSandboxFirewall")),
    keepLaunch: (session, launch) =>
      Effect.gen(function* () {
        const ring = yield* keyRing;
        yield* keepFirewallLaunch(
          session,
          {
            version: randomUUID(),
            agentId: launch.agentId,
            sealedEntries: sealed(ring, session, launch.swaps),
          },
          yield* DateTime.nowAsDate,
        );
      }).pipe(
        storeUnavailable("the firewall's launch could not be kept"),
        Effect.withSpan("web/keepFirewallLaunch"),
      ),
    keepClones: (session, agentId, clones) =>
      Effect.gen(function* () {
        const inBox = yield* inBoxOf(session);

        if (inBox !== undefined) return yield* inBox.clones(targetOf(session), clones);
        const at = yield* DateTime.nowAsDate;

        if (clones.length === 0) return yield* keepFirewallClones(session, undefined, at);
        const sealedEntries = sealedClones(yield* keyRing, session, clones.map(cloneEntry));
        yield* keepFirewallClones(session, { agentId, sealedEntries }, at);
      }).pipe(
        storeUnavailable("the firewall's clones could not be kept"),
        Effect.withSpan("web/keepFirewallClones"),
      ),
  };
}
