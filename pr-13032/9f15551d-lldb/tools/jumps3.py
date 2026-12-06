import lldb, os, time
LOGP = os.environ.get('JLOG', '/tmp/jumps.log')
TRP = os.environ.get('JTRACE', '/tmp/jumps.trace')
T0 = float(os.environ.get('JT0', '0'))
JUMP = 300.0
LOG = open(LOGP, 'a', buffering=1)
TR = open(TRP, 'a', buffering=1)
last = {}
size = {}
klass = {}
calls = {}
holds = [0]

def ts():
    e = time.time()
    return e, e - T0

def out(s):
    LOG.write(s + '\n')

def dreg(frame, n):
    v = frame.FindRegister(n)
    try:
        return float(v.GetValue())
    except Exception:
        return float('nan')

def xreg(frame, n):
    return frame.FindRegister(n).GetValueAsUnsigned()

def ev(frame, expr):
    o = lldb.SBExpressionOptions()
    o.SetLanguage(lldb.eLanguageTypeObjC_plus_plus)
    o.SetTimeoutInMicroSeconds(800000)
    o.SetTryAllThreads(False)
    o.SetUnwindOnError(True)
    o.SetIgnoreBreakpoints(True)
    v = frame.EvaluateExpression(expr, o)
    if v.GetError().Fail():
        return None
    return v

def cls(frame, p):
    if p not in klass:
        v = ev(frame, '(const char *)object_getClassName((id)%d)' % p)
        klass[p] = (v.GetSummary() or '?').strip('"') if v else '?'
    return klass[p]

def btlines(thread, n=12):
    r = []
    for i in range(min(n, thread.GetNumFrames())):
        f = thread.GetFrameAtIndex(i)
        nm = f.GetFunctionName() or f.GetSymbol().GetName() or ('0x%x' % f.GetPC())
        mod = f.GetModule().GetFileSpec().GetFilename() or '?'
        r.append('    #%02d %s`%s' % (i, mod, nm[:220]))
    return r

def textflag(c, lines):
    bt = any(('UITextView' in l or '_UITextLayout' in l or 'UIFieldEditor' in l or 'UITextSelection' in l or 'TextInput' in l) for l in lines)
    return ('TextView' in c or 'TextField' in c or 'FieldEditor' in c), bt

def scrollstate(frame, p):
    r = []
    for s in ('isTracking', 'isDragging', 'isDecelerating'):
        v = ev(frame, '(int)[(id)%d %s]' % (p, s))
        r.append(v.GetValue() if v else '?')
    return 'tracking=%s dragging=%s decelerating=%s' % tuple(r)

def csize(frame, p):
    v = ev(frame, '(double)[(UIScrollView *)%d contentSize].height' % p)
    return v.GetValue() if v else str(size.get(p, '?'))

def note(frame, thread, sel, p, y):
    e, t = ts()
    calls[p] = calls.get(p, 0) + 1
    TR.write('%.3f %.3f %x %s %.1f\n' % (e, t, p, sel, y))
    old = last.get(p)
    last[p] = y
    if old is not None and 140 <= old <= 150 and y > old + 50:
        out('RISE t=%.3fs epoch=%.3f sel=%s obj=0x%x old=%.1f new=%.1f contentSize.h=%s' % (t, e, sel, p, old, y, size.get(p, '?')))
        for l in btlines(thread, 40):
            out(l)
    if old is None or abs(y - old) <= JUMP:
        return
    c = cls(frame, p)
    lines = btlines(thread)
    tobj, tbt = textflag(c, lines)
    out('JUMP t=%.3fs epoch=%.3f sel=%s obj=0x%x class=%s old=%.1f new=%.1f dy=%+.1f contentSize.h=%s %s TEXTVIEW obj=%d bt=%d' % (
        t, e, sel, p, c, old, y, y - old, csize(frame, p), scrollstate(frame, p), tobj, tbt))
    for l in lines:
        out(l)

def on_offset(frame, bp_loc, extra, internal):
    note(frame, frame.GetThread(), 'setContentOffset:', xreg(frame, 'x0'), dreg(frame, 'd1'))
    return False

def on_offset_anim(frame, bp_loc, extra, internal):
    note(frame, frame.GetThread(), 'setContentOffset:animated:%d' % (xreg(frame, 'x2') & 1), xreg(frame, 'x0'), dreg(frame, 'd1'))
    return False

def on_bounds(frame, bp_loc, extra, internal):
    note(frame, frame.GetThread(), 'setBounds:', xreg(frame, 'x0'), dreg(frame, 'd1'))
    return False

def on_size(frame, bp_loc, extra, internal):
    p = xreg(frame, 'x0')
    h = dreg(frame, 'd1')
    e, t = ts()
    TR.write('%.3f %.3f %x setContentSize: h=%.1f\n' % (e, t, p, h))
    prev = size.get(p)
    if prev is not None and prev - h > 1000:
        out('COLLAPSE t=%.3fs epoch=%.3f obj=0x%x size %.1f -> %.1f offset=%s' % (t, e, p, prev, h, last.get(p, '?')))
        for l in btlines(frame.GetThread(), 40):
            out(l)
    size[p] = h
    return False

def on_srtv(frame, bp_loc, extra, internal):
    e, t = ts()
    p = xreg(frame, 'x0')
    c = cls(frame, p)
    lines = btlines(frame.GetThread())
    tobj, tbt = textflag(c, lines)
    out('SRTV t=%.3fs epoch=%.3f fn=%s obj=0x%x class=%s rect=(%.1f,%.1f,%.1f,%.1f) TEXTVIEW obj=%d bt=%d' % (
        t, e, frame.GetFunctionName(), p, c, dreg(frame, 'd0'), dreg(frame, 'd1'), dreg(frame, 'd2'), dreg(frame, 'd3'), tobj, tbt))
    for l in lines:
        out(l)
    return False

def member(v, *path):
    for n in path:
        if not v or not v.IsValid():
            return None
        v = v.GetChildMemberWithName(n)
    return v if v and v.IsValid() else None

def feedlist():
    best = None
    for p, n in calls.items():
        if 'CollectionView' in klass.get(p, '') and (best is None or n > calls[best]):
            best = p
    return best

def on_hold(frame, bp_loc, extra, internal):
    e, t = ts()
    holds[0] += 1
    selfv = frame.FindVariable('self')
    if not selfv.IsValid():
        selfv = frame.EvaluateExpression('self')
    rows = member(selfv, 'rows')
    desc = []
    for path in (('rows',), ('kept',), ('anchorTop',), ('moving',)):
        v = member(selfv, *path)
        s = (v.GetSummary() or v.GetValue() or '') if v else 'n/a'
        if v and not s:
            s = ' '.join('%s=%s' % (v.GetChildAtIndex(i).GetName(), v.GetChildAtIndex(i).GetSummary() or v.GetChildAtIndex(i).GetValue()) for i in range(min(v.GetNumChildren(), 4)))
        desc.append('%s=%s' % (path[-1], s[:160]))
    rv = member(selfv, 'rows')
    rsub = []
    if rv:
        for i in range(min(rv.GetNumChildren(), 6)):
            c = rv.GetChildAtIndex(i)
            rsub.append('%s:%s/%d' % (c.GetName(), (c.GetSummary() or c.GetValue() or '')[:40], c.GetNumChildren()))
    desc.append('rowsChildren=[%s]' % ' '.join(rsub))
    rc = member(selfv, 'rows', 'some', 'keys')
    lead = member(selfv, 'rows', 'some', 'lead')
    lp = feedlist()
    extra = ''
    if lp:
        ni = ev(frame, '(long)[(UICollectionView *)%d numberOfItemsInSection:0]' % lp)
        oy = None
        extra = 'list=0x%x numberOfItems=%s offset.y=%s contentSize.h=%s' % (lp, ni.GetValue() if ni else '?', last.get(lp, '?'), csize(frame, lp))
    out('HOLD #%d t=%.3fs epoch=%.3f rows.count=%s rows.lead=%s %s %s' % (
        holds[0], t, e, rc.GetNumChildren() if rc else 'n/a', lead.GetValue() if lead else 'n/a', ' '.join(desc), extra))
    return False

def on_watch(frame, bp_loc, extra, internal):
    e, t = ts()
    out('WATCH t=%.3fs epoch=%.3f fn=%s' % (t, e, (frame.GetFunctionName() or '')[:160]))
    return False

def __lldb_init_module(debugger, d):
    out('# jumps.py loaded T0=%.3f' % T0)
