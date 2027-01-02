export function tokenExpiry(expiresInSeconds: number | undefined, now: number): number | undefined {
  return expiresInSeconds === undefined ? undefined : now + expiresInSeconds * 1000;
}
