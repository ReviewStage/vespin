import { Toast as BaseToast } from "@base-ui/react/toast";
import { CloseIcon } from "../../icons/lucide-glyphs.js";
import { BUTTON_SIZE, BUTTON_VARIANT, Button, ButtonLink, IconButton } from "../button/button.js";
import { CopyButton } from "../copy-button/copy-button.js";
import { Tooltip } from "../tooltip/hint.js";

export interface ToastCopy {
  readonly text: string;
  readonly what: string;
  readonly copy: (text: string) => Promise<void>;
}

type ToastActionProps =
  | {
      label: string;
      href?: string | undefined;
      onPress: () => void;
    }
  | { label?: never; href?: never; onPress?: never };

export function ToastActions({
  label,
  href,
  onPress,
  copy,
  dismissLabel,
  onDismiss,
}: ToastActionProps & {
  copy?: ToastCopy | undefined;
  dismissLabel: string;
  onDismiss: () => void;
}): React.JSX.Element {
  return (
    <>
      {label === undefined ? null : (
        <span className="ui-toast-actions col-start-2 row-start-2 mt-toast-actions flex">
          {href === undefined ? (
            <Button
              variant={BUTTON_VARIANT.OUTLINE}
              onClick={() => {
                onDismiss();
                onPress();
              }}
            >
              {label}
            </Button>
          ) : (
            <ButtonLink
              variant={BUTTON_VARIANT.OUTLINE}
              href={href}
              onClick={(event) => {
                event.preventDefault();
                onDismiss();
                onPress();
              }}
            >
              {label}
            </ButtonLink>
          )}
        </span>
      )}
      <span className="col-start-3 row-start-1 -mt-toast-dismiss -mr-toast-dismiss flex items-center">
        {copy === undefined ? null : (
          <CopyButton
            text={copy.text}
            what={copy.what}
            copy={copy.copy}
            size={BUTTON_SIZE.COMPACT}
          />
        )}
        <span className="ui-toast-dismiss flex">
          <BaseToast.Close
            render={(close) => (
              <Tooltip label={dismissLabel}>
                <IconButton
                  icon={<CloseIcon />}
                  label={dismissLabel}
                  size={BUTTON_SIZE.COMPACT}
                  onClick={close.onClick}
                />
              </Tooltip>
            )}
          />
        </span>
      </span>
    </>
  );
}
