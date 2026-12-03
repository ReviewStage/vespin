export const PREVIEW_SIGN_IN = {
  PATH: "/api/previews/sign-in",
  RETURN_PARAM: "return",
} as const;

export function previewSignInReturn(search: string): string | undefined {
  const asked = new URLSearchParams(search).get(PREVIEW_SIGN_IN.RETURN_PARAM);

  if (asked === null || !asked.startsWith(`${PREVIEW_SIGN_IN.PATH}?`)) return undefined;

  return asked;
}
