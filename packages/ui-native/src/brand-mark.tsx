import { Image } from "@expo/ui/swift-ui";
import { accessibilityLabel, frame, resizable } from "@expo/ui/swift-ui/modifiers";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { BRAND_MARK_ASSET } from "./mark-look.js";

export { BRAND_MARK_ASSET };

export function BrandMark({ size }: { readonly size: number }) {
  return (
    <Image
      assetName={BRAND_MARK_ASSET}
      modifiers={[
        resizable(),
        frame({ width: size, height: size }),
        accessibilityLabel(PRODUCT_NAME),
      ]}
    />
  );
}
