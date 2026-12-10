if (typeof Range !== "undefined" && !Reflect.has(Range.prototype, "getClientRects")) {
  Range.prototype.getClientRects = () => document.createElement("span").getClientRects();
}

if (typeof Range !== "undefined" && !Reflect.has(Range.prototype, "getBoundingClientRect")) {
  Range.prototype.getBoundingClientRect = () =>
    document.createElement("span").getBoundingClientRect();
}
