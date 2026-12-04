if (typeof Range !== "undefined" && !Reflect.has(Range.prototype, "getClientRects")) {
  Range.prototype.getClientRects = () => document.createElement("span").getClientRects();
}
