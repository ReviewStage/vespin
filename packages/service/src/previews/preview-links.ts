import { PREVIEW_SIGN_IN } from "@repo/features/preview-sign-in";
import { Duration, Option, Schema } from "effect";
import { signToken, verifyToken } from "../auth/signed-token.js";
import type { PageSandbox } from "../pages/page-links.js";

export const PREVIEW_LINK = {
  SIGN_IN_PATH: PREVIEW_SIGN_IN.PATH,
  PROXY_PATH: "/api/previews/proxy",
  SOCKET_PATH: "/api/previews/socket",
  SOCKET_PATH_QUERY: "vespin-preview-path",
  SESSION_PATH: "/__vespin/session",
  STATUS_PATH: "/__vespin/status",
  QUERY: { PREVIEW: "preview", RETURN: "return", TOKEN: "token" },
  COOKIE: "__Host-vespin-preview",
} as const;

const PREVIEW_TOKEN_PURPOSE = {
  HANDOFF: "app-preview-handoff-v1",
  SESSION: "app-preview-session-v1",
} as const;

type PreviewTokenPurpose = (typeof PREVIEW_TOKEN_PURPOSE)[keyof typeof PREVIEW_TOKEN_PURPOSE];

export const PREVIEW_TOKEN_LIFETIME = {
  HANDOFF: Duration.minutes(1),
  SESSION: Duration.hours(8),
} as const;

const AGENT_HEAD_DIGITS = 6;

const MAX_LABEL_CHARS = 63;

const TASK_LABEL = /^([a-z0-9]+(?:-[a-z0-9]+)*)-([1-9][0-9]*)-([0-9a-f]{6})$/u;

const AGENT_LABEL = /^[0-9a-f]{32}$/u;

export const PREVIEW_NAME_KIND = { TASK: "task", AGENT: "agent" } as const;

export type PreviewName =
  | {
      readonly kind: typeof PREVIEW_NAME_KIND.TASK;
      readonly slug: string;
      readonly number: number;
      readonly agentHead: string;
    }
  | { readonly kind: typeof PREVIEW_NAME_KIND.AGENT; readonly agentId: string };

export interface PreviewMember {
  readonly userId: string;
  readonly agentId: string;
}

const PreviewClaimsJson = Schema.fromJsonString(
  Schema.Struct({ userId: Schema.String, agentId: Schema.String, until: Schema.Number }),
);

export function previewLabel(name: PreviewName): string {
  return name.kind === PREVIEW_NAME_KIND.TASK
    ? `${name.slug}-${name.number}-${name.agentHead}`.toLowerCase()
    : name.agentId.replaceAll("-", "").toLowerCase();
}

export function previewNameOf(slug: string, number: number, agentId: string): PreviewName {
  const byTask: PreviewName = {
    kind: PREVIEW_NAME_KIND.TASK,
    slug,
    number,
    agentHead: agentId.slice(0, AGENT_HEAD_DIGITS),
  };

  const fits = previewLabel(byTask).length <= MAX_LABEL_CHARS;

  return fits ? byTask : { kind: PREVIEW_NAME_KIND.AGENT, agentId };
}

export function previewNameOfAgent(
  agentId: string,
  task: Option.Option<{ readonly slug: string; readonly number: number }>,
): PreviewName {
  return Option.match(task, {
    onNone: () => ({ kind: PREVIEW_NAME_KIND.AGENT, agentId }),
    onSome: ({ slug, number }) => previewNameOf(slug, number, agentId),
  });
}

export function previewNameOfLabel(label: string): PreviewName | undefined {
  const bare = label.toLowerCase();

  if (AGENT_LABEL.test(bare)) {
    const agentId = [8, 12, 16, 20].reduceRight(
      (id, at) => `${id.slice(0, at)}-${id.slice(at)}`,
      bare,
    );

    return { kind: PREVIEW_NAME_KIND.AGENT, agentId };
  }

  const match = bare.length <= MAX_LABEL_CHARS ? TASK_LABEL.exec(bare) : null;

  if (match === null) return undefined;
  const [, slug, number, agentHead] = match;

  if (slug === undefined || number === undefined || agentHead === undefined) return undefined;

  return { kind: PREVIEW_NAME_KIND.TASK, slug, number: Number(number), agentHead };
}

export function previewOrigin(sandbox: PageSandbox, name: PreviewName): string {
  const { protocol, host } = new URL(sandbox.origin);

  return `${protocol}//${previewLabel(name)}.${host}`;
}

export function previewNameOfHost(
  sandbox: Pick<PageSandbox, "origin">,
  host: string,
): PreviewName | undefined {
  const suffix = `.${new URL(sandbox.origin).host}`;
  const bare = host.replace(/\.$/u, "").toLowerCase();

  if (!bare.endsWith(suffix)) return undefined;

  return previewNameOfLabel(bare.slice(0, -suffix.length));
}

function mintToken(
  sandbox: PageSandbox,
  purpose: PreviewTokenPurpose,
  lifetime: Duration.Duration,
  member: PreviewMember,
  now: number,
): string {
  const until = now + Duration.toMillis(lifetime);

  return signToken(
    sandbox.key,
    purpose,
    Schema.encodeSync(PreviewClaimsJson)({ ...member, until }),
  );
}

function readToken(
  sandbox: PageSandbox,
  purpose: PreviewTokenPurpose,
  token: string,
  now: number,
): PreviewMember | undefined {
  const claims = verifyToken(sandbox.key, purpose, token);

  if (claims === undefined) return undefined;

  const read = Schema.decodeUnknownOption(PreviewClaimsJson)(claims);

  if (Option.isNone(read) || now >= read.value.until) return undefined;

  return { userId: read.value.userId, agentId: read.value.agentId };
}

export const mintPreviewHandoff = (sandbox: PageSandbox, member: PreviewMember, now: number) =>
  mintToken(sandbox, PREVIEW_TOKEN_PURPOSE.HANDOFF, PREVIEW_TOKEN_LIFETIME.HANDOFF, member, now);

export const readPreviewHandoff = (sandbox: PageSandbox, token: string, now: number) =>
  readToken(sandbox, PREVIEW_TOKEN_PURPOSE.HANDOFF, token, now);

export const mintPreviewSession = (sandbox: PageSandbox, member: PreviewMember, now: number) =>
  mintToken(sandbox, PREVIEW_TOKEN_PURPOSE.SESSION, PREVIEW_TOKEN_LIFETIME.SESSION, member, now);

export const readPreviewSession = (sandbox: PageSandbox, token: string, now: number) =>
  readToken(sandbox, PREVIEW_TOKEN_PURPOSE.SESSION, token, now);

export function previewCookieOf(header: string): string | undefined {
  for (const part of header.split(";")) {
    const [name, ...value] = part.trim().split("=");

    if (name === PREVIEW_LINK.COOKIE) return value.join("=");
  }

  return undefined;
}

export function cookiesBesidePreview(header: string): string | undefined {
  const kept = header
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part !== "" && !part.startsWith(`${PREVIEW_LINK.COOKIE}=`));

  return kept.length === 0 ? undefined : kept.join("; ");
}

export function previewReturnPath(asked: string | null): string {
  return asked !== null && /^\/(?![/\\])/u.test(asked) && !/[\t\n\r]/u.test(asked) ? asked : "/";
}
