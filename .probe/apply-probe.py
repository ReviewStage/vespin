import sys, os
root = sys.argv[1]
fl = sys.argv[2]

def rep(text, old, new):
    assert text.count(old) == 1, (old, text.count(old))
    return text.replace(old, new)

p = os.path.join(root, 'packages/ui-native/src/transcript.tsx')
s = open(p).read()
s = rep(s, 'const SENT_BY_YOU = "You";', '''const SENT_BY_YOU = "You";

const PROBE_T0 = Date.now();
const probe = (...said: unknown[]) =>
  console.error("SNAPBACK", Date.now() - PROBE_T0, ...said.map((each) => JSON.stringify(each)));
setInterval(() => {
  const until = Date.now() + 70;
  while (Date.now() < until) {}
}, 100);''')
s = rep(s, '''  const anchored = useRef(reveal === undefined);''', '''  const anchored = useRef(reveal === undefined);
  const [bump, setBump] = useState(0);
  const bumped = useMemo(() => (bump === 0 ? items : [...items]), [items, bump]);
  const bumpLater = () => {
    setTimeout(() => {
      probe("bump", { anchored: anchored.current });
      setBump((was) => was + 1);
    }, 1500);
  };
  const lastY = useRef<number | undefined>(undefined);
  const dragging = useRef(false);''')
s = rep(s, '''              data={items}''', '''              data={bumped}''')
s = rep(s, '''              onScroll={onScroll}''', '''              onScroll={(event) => {
                const y = event.nativeEvent.contentOffset.y;
                if (!dragging.current && lastY.current !== undefined && Math.abs(y - lastY.current) > 30)
                  probe("jump", { from: lastY.current, to: y, fromEnd: fromEnd(event.nativeEvent), anchored: anchored.current });
                lastY.current = y;
                onScroll(event);
              }}''')
s = rep(s, '''              onScrollBeginDrag={onScrollBegin}''', '''              onScrollBeginDrag={(event) => {
                dragging.current = true;
                probe("dragBegin", { y: event.nativeEvent.contentOffset.y, fromEnd: fromEnd(event.nativeEvent) });
                onScrollBegin();
              }}''')
s = rep(s, '''              onScrollEndDrag={onDragEnd}''', '''              onScrollEndDrag={(event) => {
                dragging.current = false;
                lastY.current = event.nativeEvent.contentOffset.y;
                probe("dragEnd", { y: event.nativeEvent.contentOffset.y, v: event.nativeEvent.velocity?.y, fromEnd: fromEnd(event.nativeEvent), inset: event.nativeEvent.contentInset.bottom, h: event.nativeEvent.layoutMeasurement.height });
                onDragEnd(event);
                probe("afterDragEnd", { anchored: anchored.current });
                bumpLater();
              }}''')
s = rep(s, '''              onContentSizeChange={onContentSize}''', '''              onContentSizeChange={(width, height) => {
                probe("contentSize", { height, anchored: anchored.current, opened: opened.current?.key });
                onContentSize();
              }}''')
s = rep(s, '''                onScrollSettled(event);
                focusSentTo();''', '''                probe("momentumEnd", { y: event.nativeEvent.contentOffset.y, fromEnd: fromEnd(event.nativeEvent) });
                lastY.current = event.nativeEvent.contentOffset.y;
                onScrollSettled(event);
                probe("afterSettle", { anchored: anchored.current });
                focusSentTo();''')
s = rep(s, '''  return (
    <SafeAreaView edges={SIDE_EDGES} style={[styles.list, { backgroundColor: colors.GROUND }]}>''', '''  useEffect(() => {
    probe("mvcp", { followsEnd });
  }, [followsEnd]);
  useEffect(() => {
    const ref = list.current as unknown as Record<string, unknown> | null;
    if (ref === null || ref.__probed === true) return;
    ref.__probed = true;
    for (const name of ["scrollToEnd", "scrollToOffset", "scrollToIndex"]) {
      const was = ref[name] as (...args: unknown[]) => unknown;
      ref[name] = (...args: unknown[]) => {
        probe("ours." + name, { args, anchored: anchored.current, opened: opened.current?.key });
        return was(...args);
      };
    }
  });

  return (
    <SafeAreaView edges={SIDE_EDGES} style={[styles.list, { backgroundColor: colors.GROUND }]}>''')
open(p, 'w').write(s)

b = os.path.join(fl, 'dist/recyclerview/hooks/useBoundDetection.js')
t = open(b).read()
t = rep(t, '''                if (isNearBottom) {
                    pendingAutoscrollToBottom.current = true;''', '''                if (isNearBottom !== pendingAutoscrollToBottom.current) console.error("SNAPBACK fl pending", JSON.stringify({ isNearBottom, lastScrollOffset, visibleLength, contentLength, zone: autoscrollToBottomThresholdDistance, first: recyclerViewManager.firstItemOffset }));
                if (isNearBottom) {
                    pendingAutoscrollToBottom.current = true;''')
t = rep(t, '''        if (pendingAutoscrollToBottom.current) {
            pendingAutoscrollToBottom.current = false;
            requestAnimationFrame(() => {''', '''        if (pendingAutoscrollToBottom.current) {
            console.error("SNAPBACK fl autoscroll fires", JSON.stringify({ trigger: globalThis.__snapTrigger, offset: recyclerViewManager.getAbsoluteLastScrollOffset(), content: recyclerViewManager.getChildContainerDimensions().height, threshold: recyclerViewManager.props.maintainVisibleContentPosition && recyclerViewManager.props.maintainVisibleContentPosition.autoscrollToBottomThreshold }));
            pendingAutoscrollToBottom.current = false;
            requestAnimationFrame(() => {''')
t = rep(t, '''    useEffect(() => {
        runAutoScrollToBottomCheck();
    }, [data,''', '''    useEffect(() => {
        globalThis.__snapTrigger = "data";
        runAutoScrollToBottomCheck();
    }, [data,''')
t = rep(t, '''        if (Date.now() - lastCheckBoundsTime.current >= 100) {
            runAutoScrollToBottomCheck();''', '''        if (Date.now() - lastCheckBoundsTime.current >= 100) {
            globalThis.__snapTrigger = "content";
            runAutoScrollToBottomCheck();''')
open(b, 'w').write(t)

c = os.path.join(fl, 'dist/recyclerview/hooks/useRecyclerViewController.js')
t = open(c).read()
t = rep(t, '''                        if (PlatformConfig.supportsOffsetCorrection) {''', '''                        console.error("SNAPBACK fl correction", JSON.stringify({ diff, hasDataChanged, key: firstVisibleItemKey.current }));
                        if (PlatformConfig.supportsOffsetCorrection) {''')
open(c, 'w').write(t)

r = os.path.join(fl, 'dist/recyclerview/RecyclerView.js')
t = open(r).read()
t = rep(t, '''    const onScrollHandler = useCallback((event) => {
        var _a, _b, _c;
        if (recyclerViewManager.ignoreScrollEvents) {''', '''    const onScrollHandler = useCallback((event) => {
        var _a, _b, _c;
        if (recyclerViewManager.ignoreScrollEvents) {
            console.error("SNAPBACK fl scroll dropped", event.nativeEvent.contentOffset.y);''')
open(r, 'w').write(t)
print("probe applied")
