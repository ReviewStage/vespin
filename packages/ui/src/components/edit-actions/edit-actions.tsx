import { TrashIcon } from "../../icons/lucide-glyphs.js";
import { BUTTON_VARIANT, Button } from "../button/button.js";
import { GAP, Inline } from "../layout/layout.js";

export function EditActions({
  leave,
  saving,
  canSave,
  onLeave,
  onSave,
  deletes,
}: {
  leave: string;
  saving: boolean;
  canSave: boolean;
  onLeave: () => void;
  onSave: () => void;
  deletes?: string | undefined;
}): React.JSX.Element {
  return (
    <Inline gap={GAP.CONTROL}>
      <Button variant={BUTTON_VARIANT.QUIET} disabled={saving} onClick={onLeave}>
        {leave}
      </Button>
      {deletes === undefined ? (
        <Button variant={BUTTON_VARIANT.PRIMARY} disabled={!canSave || saving} onClick={onSave}>
          {saving ? "Saving" : "Save"}
        </Button>
      ) : (
        <Button
          variant={BUTTON_VARIANT.DANGER}
          icon={<TrashIcon />}
          aria-haspopup="dialog"
          disabled={saving}
          onClick={onSave}
        >
          {deletes}
        </Button>
      )}
    </Inline>
  );
}
