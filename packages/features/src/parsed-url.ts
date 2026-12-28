export function parsedUrl(address: string): URL | undefined {
  try {
    return new URL(address);
  } catch {
    return undefined;
  }
}

const HTTPS_SCHEME = /^\s*https:/iu;

export function httpsUrl(address: string): URL | undefined {
  return HTTPS_SCHEME.test(address) ? parsedUrl(address) : undefined;
}
