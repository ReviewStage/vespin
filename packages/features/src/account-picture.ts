import { parsedUrl } from "./parsed-url.js";

const GOOGLE_PICTURE_HOST = "googleusercontent.com";
const GITHUB_PICTURE_HOST = "avatars.githubusercontent.com";
const SLACK_PICTURE_HOST = "avatars.slack-edge.com";

const GOOGLE_PICTURE_SIZE = /=s\d+(-c)?$/u;

const GITHUB_AVATAR_REVISION = "4";

export const PERSON_PICTURE_PIXELS = 96;

function httpsUrl(value: string | null | undefined): URL | undefined {
  if (value === null || value === undefined || value === "") return undefined;
  const url = parsedUrl(value);

  return url?.protocol === "https:" ? url : undefined;
}

function githubAccountAvatarUrl(accountId: number): string {
  const url = new URL(`https://${GITHUB_PICTURE_HOST}/`);
  url.pathname = `/u/${encodeURIComponent(String(accountId))}`;
  url.searchParams.set("v", GITHUB_AVATAR_REVISION);

  return url.toString();
}

export function pinnedPictureUrl(value: string | null | undefined): string | undefined {
  const url = httpsUrl(value);

  if (url === undefined) return undefined;
  const host = url.hostname;
  const googleHosted = host === GOOGLE_PICTURE_HOST || host.endsWith(`.${GOOGLE_PICTURE_HOST}`);

  return googleHosted || host === GITHUB_PICTURE_HOST ? url.toString() : undefined;
}

export function slackAvatarUrl(value: string | undefined): string | undefined {
  const url = httpsUrl(value);

  return url?.hostname === SLACK_PICTURE_HOST ? url.toString() : undefined;
}

export function pictureOf(image: string | null): { readonly pictureUrl?: string } {
  const pictureUrl = pinnedPictureUrl(image);

  return pictureUrl === undefined ? {} : { pictureUrl };
}

export function githubAvatarUrl(value: string | null | undefined): string | undefined {
  const url = httpsUrl(value);

  return url?.hostname === GITHUB_PICTURE_HOST ? url.toString() : undefined;
}

export function githubUserAvatarUrl(person: { readonly login: string }): string {
  const url = new URL(`https://${GITHUB_PICTURE_HOST}/`);
  url.pathname = `/${encodeURIComponent(person.login)}`;
  url.searchParams.set("v", GITHUB_AVATAR_REVISION);

  return url.toString();
}

export function soleGitHubAccountAvatarUrl(accountIds: readonly number[]): string | undefined {
  const [only, ...others] = accountIds;

  return only === undefined || others.length > 0 ? undefined : githubAccountAvatarUrl(only);
}

export function githubAppAvatarUrl(appId: number): string {
  const url = new URL(`https://${GITHUB_PICTURE_HOST}/`);
  url.pathname = `/in/${encodeURIComponent(String(appId))}`;
  url.searchParams.set("v", GITHUB_AVATAR_REVISION);

  return url.toString();
}

export function githubAvatarAt(value: string, pixels: number): string {
  const url = httpsUrl(value);

  if (url?.hostname !== GITHUB_PICTURE_HOST) return value;
  url.searchParams.set("s", String(Math.round(pixels)));

  return url.toString();
}

export function accountPictureAt(value: string, pixels: number): string {
  const url = httpsUrl(value);

  if (url === undefined) return value;

  if (url.hostname === GITHUB_PICTURE_HOST) return githubAvatarAt(value, pixels);
  const host = url.hostname;
  const googleHosted = host === GOOGLE_PICTURE_HOST || host.endsWith(`.${GOOGLE_PICTURE_HOST}`);

  if (!googleHosted || !GOOGLE_PICTURE_SIZE.test(url.pathname)) return value;
  url.pathname = url.pathname.replace(GOOGLE_PICTURE_SIZE, `=s${String(Math.round(pixels))}-c`);

  return url.toString();
}
