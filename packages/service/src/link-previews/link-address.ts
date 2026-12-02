const WEB_PORT: ReadonlyMap<string, string> = new Map([["https:", "443"]]);

export function webPageAddressOf(href: string): URL | undefined {
  if (!URL.canParse(href)) return undefined;
  const url = new URL(href);
  const port = WEB_PORT.get(url.protocol);

  if (port === undefined) return undefined;

  if (url.username !== "" || url.password !== "") return undefined;

  if (url.port !== "" && url.port !== port) return undefined;

  return url;
}
