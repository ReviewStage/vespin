import React from "react";
import { ProductMark } from "../../marks/product-mark.js";

void React;

export function BootFrame(): React.JSX.Element {
  return (
    <div className="ui-boot-frame" aria-hidden="true" hidden>
      <span className="ui-boot-frame-mark">
        <ProductMark fill />
      </span>
    </div>
  );
}
