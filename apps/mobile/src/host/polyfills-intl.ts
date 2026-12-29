import { installedOnRead } from "./installed-on-read.js";

installedOnRead(Intl, "Locale", () => {
  require("@formatjs/intl-getcanonicallocales/polyfill.js");
  require("@formatjs/intl-locale/polyfill.js");
});

type MatchesLocales =
  | "PluralRules"
  | "NumberFormat"
  | "ListFormat"
  | "DateTimeFormat"
  | "Segmenter";

export function intlInstalledOnRead(name: MatchesLocales, install: () => void): void {
  installedOnRead(Intl, name, () => {
    void Intl.Locale;
    install();
  });
}

intlInstalledOnRead("PluralRules", () => {
  require("@formatjs/intl-pluralrules/polyfill.js");
  require("@formatjs/intl-pluralrules/locale-data/en.js");
});

intlInstalledOnRead("NumberFormat", () => {
  require("@formatjs/intl-numberformat/polyfill.js");
  require("@formatjs/intl-numberformat/locale-data/en.js");
});

intlInstalledOnRead("ListFormat", () => {
  require("@formatjs/intl-listformat/polyfill.js");
  require("@formatjs/intl-listformat/locale-data/en.js");
});

intlInstalledOnRead("Segmenter", () => {
  require("@formatjs/intl-segmenter/polyfill.js");
});
