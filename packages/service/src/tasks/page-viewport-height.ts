const MARKUP =
  /<!--[\s\S]*?(?:-->|$)|<(style|script)(?![\w-])(?:"[^"]*(?:"|$)|'[^']*(?:'|$)|[^"'>])*>?([\s\S]*?)(?:<\/\1|$)|<[a-z](?:"[^"]*(?:"|$)|'[^']*(?:'|$)|[^"'>])*/gi;

const ATTRIBUTE = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"?|'([^']*)'?|([^\s"'>]+)))?/g;

const CSS_COMMENT = /\/\*[\s\S]*?(?:\*\/|$)/g;

const INTERPOLATION = /\$\{[^{}]*\}/g;

const CSS_NOT_VALUES =
  /\/\*[\s\S]*?(?:\*\/|$)|url\((?!\s*["'])[^)]*|"[^"\\\n]*(?:\\[\s\S][^"\\\n]*)*"?|'[^'\\\n]*(?:\\[\s\S][^'\\\n]*)*'?/gi;

const SCRIPT_COMMENT_OR_STRING =
  /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|"([^"\\\n]*(?:\\[\s\S][^"\\\n]*)*)"?|'([^'\\\n]*(?:\\[\s\S][^'\\\n]*)*)'?|`([^`\\]*(?:\\[\s\S][^`\\]*)*)`?/g;

const VIEWPORT_HEIGHT = /(?<![\w.[\\-])[+-]?(?:\d+(?:\.\d+)?|\.\d+)[dsl]?v[hb](?![\w-])/i;

const CSS_VALUE =
  /^(?:[\s\d.,()+*/%$-]|calc|clamp|minmax|min|max|auto|important|!|px|r?em|fr|[dsl]?v[hwb]|var\(--[\w-]+[,)])+$/i;

const LENGTH_PROPERTY =
  /(?:height|block-?size|top|bottom|inset|margin|padding|gap|basis|flex|rows)\s*$/i;

function heightInCss(css: string): string | undefined {
  return VIEWPORT_HEIGHT.exec(css.replace(CSS_NOT_VALUES, " "))?.[0];
}

function heightInScriptString(text: string): string | undefined {
  for (const [index, part] of text
    .replace(CSS_COMMENT, " ")
    .replace(INTERPOLATION, "$")
    .split(/[;{}"'\\]/)
    .entries()) {
    const colon = part.lastIndexOf(":");
    const value = part.slice(colon + 1);
    const found = VIEWPORT_HEIGHT.exec(value)?.[0];

    if (found === undefined || !CSS_VALUE.test(value)) continue;

    if (colon === -1 ? index === 0 : LENGTH_PROPERTY.test(part.slice(0, colon))) return found;
  }

  return undefined;
}

function heightInScript(script: string): string | undefined {
  for (const [, double, single, template] of script.matchAll(SCRIPT_COMMENT_OR_STRING)) {
    const found = heightInScriptString(double ?? single ?? template ?? "");

    if (found !== undefined) return found;
  }

  return undefined;
}

function heightInStyleAttribute(tag: string): string | undefined {
  for (const [, name, double, single, bare] of tag.matchAll(ATTRIBUTE)) {
    if (name?.toLowerCase() === "style") return heightInCss(double ?? single ?? bare ?? "");
  }

  return undefined;
}

export function viewportHeightIn(html: string): string | undefined {
  for (const [tag, element, body = ""] of html.matchAll(MARKUP)) {
    if (tag.startsWith("<!--")) continue;

    const found =
      element === undefined
        ? heightInStyleAttribute(tag)
        : element.toLowerCase() === "style"
          ? heightInCss(body)
          : heightInScript(body);

    if (found !== undefined) return found;
  }

  return undefined;
}
