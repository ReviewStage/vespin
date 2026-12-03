import { GITHUB_ORIGIN } from "./link-grammar.js";

export const BOT_LOGIN_SUFFIX = "[bot]";

export const BOT_TAG_WORDS = "bot";

export function isBotLogin(login: string): boolean {
  return login.endsWith(BOT_LOGIN_SUFFIX);
}

export function githubLoginName(account: {
  readonly login: string;
  readonly bot: boolean;
}): string {
  return account.bot && isBotLogin(account.login)
    ? account.login.slice(0, -BOT_LOGIN_SUFFIX.length)
    : account.login;
}

export function githubAccountPage(login: string, bot: boolean): string {
  const app = bot && isBotLogin(login);
  const path = app ? `apps/${login.slice(0, -BOT_LOGIN_SUFFIX.length)}` : login;

  return new URL(path, `${GITHUB_ORIGIN}/`).href;
}
