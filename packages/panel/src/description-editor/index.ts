import { messageClipboard, mountComposer, warmComposer } from "./composer-editor.js";
import type { DescriptionEditorModule } from "./contract.js";
import { mountDescriptionEditor } from "./description-editor.js";
import { mountPromptEditor } from "./prompt-editor.js";

export const descriptionEditor: DescriptionEditorModule = {
  mount: mountDescriptionEditor,
  mountComposer,
  mountPrompt: mountPromptEditor,
  warmComposer,
  messageClipboard,
};
