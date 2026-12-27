const ORPC_FILE = /node_modules[\\/]@orpc[\\/]/u;

const SOURCE_TEXT_FILE = /node_modules[\\/]mermaid[\\/]dist[\\/]mermaid\.min\.js$/u;

const PAST_ASCII = /[^\t\n\r -~]/gu;

function escapedCharacter(character) {
  return character
    .split("")
    .map((unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, "0")}`)
    .join("");
}

function asciiOnly(code) {
  return code.replace(PAST_ASCII, escapedCharacter);
}

function sourceText() {
  return {
    parserOverride: (code, options, parse) =>
      parse(`module.exports = ${JSON.stringify(asciiOnly(code))};`, options),
  };
}

module.exports = (api) => {
  api.cache(true);

  return {
    presets: ["babel-preset-expo"],
    plugins: [require.resolve("./trace-babel.js")],
    overrides: [
      {
        test: (filename) => filename !== undefined && ORPC_FILE.test(filename),
        plugins: ["@babel/plugin-transform-parameters"],
      },
      {
        test: (filename) => filename !== undefined && SOURCE_TEXT_FILE.test(filename),
        plugins: [sourceText],
      },
    ],
  };
};
