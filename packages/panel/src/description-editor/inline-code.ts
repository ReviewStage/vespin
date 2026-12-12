import Code from "@tiptap/extension-code";

export const InlineCode = Code.extend({ excludes: "code", priority: 99 });
