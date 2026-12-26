import { defineRule } from "@oxlint/plugins";

import { RAW_HEADING_ELEMENTS } from "../shared/heading-guard.ts";
import { intrinsicTagOf } from "../shared/jsx.ts";
import { isOutsideUi } from "../shared/press-guard.ts";
import { repositoryPathOf } from "../shared/repository-path.ts";

const LANDING_DIRECTORY = "apps/web/src/landing/";

export const noRawHeadingOutsideUiRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow intrinsic heading elements outside @repo/ui and the landing page, whose display type its own stylesheet sizes; headings go through Text.",
    },
    messages: {
      rawHeading:
        "`<{{tag}}>` is a raw heading. Draw it with `Text` from `@repo/ui`: `as={TEXT_ELEMENT.{{element}}}` for the outline, and the type role that sizes it (`TEXT_VARIANT.GROUP`, `SECTION`, `DIALOG`, `TITLE`).",
    },
  },
  createOnce(context) {
    return {
      before() {
        return (
          isOutsideUi(context.filename) &&
          !repositoryPathOf(context.filename).startsWith(LANDING_DIRECTORY)
        );
      },
      JSXOpeningElement(node) {
        const tag = intrinsicTagOf(node.name);
        if (tag === undefined || !RAW_HEADING_ELEMENTS.has(tag)) return;
        context.report({
          node: node.name,
          messageId: "rawHeading",
          data: { tag, element: tag.toUpperCase() },
        });
      },
    };
  },
});
