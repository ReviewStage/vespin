import os, glob, shutil, sys
base = os.path.expanduser('~/vespin-mini-rig/out/b6/rounds/ship-4c36afe441/stills')
shots = glob.glob(os.path.expanduser('~/.maestro/tests/*/fship-busy*/takeScreenshot/ship-*.png'))
for d in sorted(glob.glob(base + '/*/busy*')):
    t0 = os.path.getmtime(d + '/.t0'); t1 = os.path.getmtime(d + '/round.txt')
    hit = [s for s in shots if t0 <= os.path.getmtime(s) <= t1 + 5]
    for s in hit: shutil.copy(s, d + '/' + os.path.basename(s))
    print(d.replace(base + '/', ''), len(hit), [os.path.basename(os.path.dirname(os.path.dirname(os.path.dirname(s)))) for s in hit])
