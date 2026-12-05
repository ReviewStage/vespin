import { Image } from "@expo/ui/swift-ui";
import { accessibilityLabel, frame, resizable } from "@expo/ui/swift-ui/modifiers";
import { PRODUCT_NAME } from "@repo/features/product-name";

export const BRAND_MARK_ASSET = "BrandMark";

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
