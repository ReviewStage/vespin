import { literalsReadingUnknown } from "@repo/wire";
import { Schema as EffectSchema } from "effect";

export const PAGE_SCHEME = "app-page";

export const PAGE_SANDBOX_ORIGIN = "https://vespin.page";

export const PAGE_IN_MAC_APP_PATH = "/page-in-mac-app";

export const PAGE_FRAME_STATUS = 303;

export const pageFrameAnswerSchema = EffectSchema.Struct({
  status: EffectSchema.Literal(PAGE_FRAME_STATUS),
  headers: EffectSchema.Struct({
    location: EffectSchema.String,
    "referrer-policy": literalsReadingUnknown(["no-referrer"], "no-referrer"),
  }),
});

export type PageFrameAnswer = typeof pageFrameAnswerSchema.Type;

const PAGE_HOST = "page";

export interface FramedPage {
  readonly taskId: string;
  readonly pageId: string;
  readonly version: number;
}

export function pageFrameUrl(page: FramedPage): string {
  return `${PAGE_SCHEME}://${PAGE_HOST}/${page.taskId}/${page.pageId}/${page.version}`;
}

export function hostedPageFramePath(page: FramedPage): string {
  return `/api/tasks/${page.taskId}/pages/${page.pageId}/versions/${page.version}/frame`;
}

function versionOf(spelled: string | undefined): number | undefined {
  const number = Number(spelled);

  return String(number) === spelled && number >= 1 ? number : undefined;
}

export function framedPageOf(url: string): FramedPage | undefined {
  const parsed = URL.parse(url);

  if (parsed === null || parsed.protocol !== `${PAGE_SCHEME}:` || parsed.host !== PAGE_HOST) {
    return undefined;
  }

  if (parsed.search !== "" || parsed.hash !== "") return undefined;
  const steps = parsed.pathname.slice(1).split("/");

  if (steps.some((step) => step === "")) return undefined;
  const [taskId, pageId, spelled, ...rest] = steps;
  const version = versionOf(spelled);

  if (taskId === undefined || pageId === undefined || version === undefined) return undefined;

  return rest.length > 0 ? undefined : { taskId, pageId, version };
}
