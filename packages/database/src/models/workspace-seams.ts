import { Cause, Data, Effect, Option, Schema } from "effect";

export const PERSONAL_WORKSPACE_METADATA = { personal: true } as const;

export interface WorkspaceCreation {
  readonly name: string;
  readonly slug: string;
  readonly userId: string;
  readonly metadata: Readonly<Record<string, boolean>>;
}

export class OrganizationRefused extends Data.TaggedError("OrganizationRefused")<{
  readonly status: number;
  readonly code?: string | undefined;
}> {}

export interface WorkspaceSeams {
  readonly createOrganization: (
    creation: WorkspaceCreation,
  ) => Effect.Effect<{ readonly id: string }, Cause.UnknownError>;
}

export type MemberFailure = OrganizationRefused | Cause.UnknownError;

export interface OrganizationAuthApi {
  readonly createOrganization: (input: {
    body: { name: string; slug: string; userId: string; metadata: Record<string, boolean> };
  }) => Promise<{ readonly id: string }>;
}

const decodeRefusal = Schema.decodeUnknownOption(
  Schema.Struct({
    statusCode: Schema.Number,
    body: Schema.optionalKey(Schema.Struct({ code: Schema.optionalKey(Schema.String) })),
  }),
);

export function pluginCall(
  write: () => Promise<object | null>,
): Effect.Effect<object | null, MemberFailure> {
  return Effect.tryPromise({
    try: write,
    catch: (thrown): MemberFailure =>
      Option.match(decodeRefusal(thrown), {
        onNone: () => new Cause.UnknownError(thrown),
        onSome: ({ statusCode, body }) =>
          new OrganizationRefused({ status: statusCode, code: body?.code }),
      }),
  });
}

export function workspaceSeams(api: OrganizationAuthApi): WorkspaceSeams {
  return {
    createOrganization: (creation) =>
      Effect.tryPromise(() =>
        api.createOrganization({
          body: {
            name: creation.name,
            slug: creation.slug,
            userId: creation.userId,
            metadata: { ...creation.metadata },
          },
        }),
      ).pipe(Effect.map((created) => ({ id: created.id }))),
  };
}
