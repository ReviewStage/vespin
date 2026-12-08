import { type ReactNode, useId } from "react";
import { CloseIcon } from "../../icons/lucide-glyphs.js";
import { BUTTON_VARIANT, IconButton } from "../button/button.js";

export function PermissionGuide({
  appName,
  appIcon,
  onDragIcon,
  onClose,
  children,
}: {
  appName: string;
  appIcon: string | undefined;
  onDragIcon: () => void;
  onClose: () => void;
  children: ReactNode;
}): React.JSX.Element {
  const titleId = useId();

  return (
    <section className="ui-permission-guide flex flex-col items-center" aria-labelledby={titleId}>
      <span className="ui-permission-guide-close">
        <IconButton
          variant={BUTTON_VARIANT.QUIET}
          icon={<CloseIcon />}
          label="Close"
          onClick={onClose}
        />
      </span>
      {appIcon === undefined ? (
        <span className="ui-permission-guide-icon" />
      ) : (
        <img
          className="ui-permission-guide-icon"
          src={appIcon}
          alt={`${appName}'s icon, to drag into System Settings`}
          draggable
          onDragStart={(event) => {
            event.preventDefault();
            onDragIcon();
          }}
        />
      )}
      <h1
        id={titleId}
        className="ui-permission-guide-title font-sans text-title font-title text-foreground"
      >
        Allow {appName}
      </h1>
      <p className="ui-permission-guide-callout font-sans text-body text-foreground">
        <strong>Drag the icon above into the list in System Settings.</strong> If macOS offers to
        quit {appName}, choose Later. If {appName} is already listed and on but its row here still
        says Grant…, select it in System Settings, press −, and drag the icon in again.
      </p>
      <div className="ui-permission-guide-rows">{children}</div>
    </section>
  );
}
