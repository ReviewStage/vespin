import { defineRule } from "@oxlint/plugins";
import { isExcludedPath, isGeneratedSource } from "@repo/strip-comments/rules";
import { strayComments } from "@repo/strip-comments/strip";

import { repositoryPathOf } from "../shared/repository-path.ts";

const JS_FILE = /\.[cm]?jsx?$/u;

export const noCommentsRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow code comments, bar those a tool reads, which tools/strip-comments keeps.",
    },
    messages: {
      comment:
        "Say it in code instead: a name, a type, a test, or the pull request's description. Only a comment a tool reads stays, such as a lint or TypeScript directive, a bundler annotation, or `// SAFETY:` above an `as` cast (tools/strip-comments/src/rules.ts).",
    },
  },
  createOnce(context) {
    let file = "";
    return {
      before() {
        file = repositoryPathOf(context.filename);
        return !isExcludedPath(file);
      },
      Program() {
        const source = context.sourceCode.text;
        if (isGeneratedSource(source)) return;
        const comments = context.sourceCode
          .getAllComments()
          .filter((comment) => comment.type !== "Shebang")
          .map(({ start, end }) => ({ start, end, breaksLine: true }));
        const scan = { comments, enclosures: [], typedByJsdoc: JS_FILE.test(file) };
        for (const { start, end } of strayComments(source, scan)) {
          context.report({
            messageId: "comment",
            loc: {
              start: context.sourceCode.getLocFromIndex(start),
              end: context.sourceCode.getLocFromIndex(end),
            },
          });
        }
      },
    };
  },
});
