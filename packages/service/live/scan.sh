# run as root on a machine made straight from the snapshot. needles are one per line in /dev/shm/needles
set -u
A=/var/lib/vespin/temp.tar
echo "archive $(stat -c '%a %U %s' $A) entries=$(tar -tf $A | wc -l)"
echo "archive-ours $(tar -tf $A | grep -cE '^\./(\.vespin|vespin-|agent-|computesdk|\.computesdk|\.sandbox-env)')"
echo "archive-needles $(tar -xOf $A | grep -caF -f /dev/shm/needles)"
echo "archive-raw-needles $(grep -caF -f /dev/shm/needles $A)"
echo "disk-needles $(grep -rlaF -f /dev/shm/needles --devices=skip /data /home /root /tmp /var /etc /workspace /srv /usr/local /opt 2>/dev/null | tee /dev/shm/hits | wc -l)"; cut -c1-200 /dev/shm/hits | head
i=0; while read -r n; do i=$((i+1)); echo "needle-$i files: $(grep -rlaF --devices=skip -f <(echo "$n") /data /home /root /var /etc 2>/dev/null | cut -c1-120 | tr '\n' ' ')"; done < /dev/shm/needles
for f in $(find /var/log/journal -name '*.journal'); do i=0; while read -r n; do i=$((i+1)); journalctl --file "$f" -o json --all --no-pager 2>/dev/null | grep -F -- "$n" | N="$n" I=$i python3 -c '
import json,os,sys,collections
n=os.environ["N"]; c=collections.Counter()
for l in sys.stdin:
    e=json.loads(l)
    c[(e.get("_COMM"),e.get("SYSLOG_IDENTIFIER"),e.get("_SYSTEMD_UNIT"),",".join(k for k,v in e.items() if n in str(v)))]+=1
for k,v in c.items(): print("journal needle-"+os.environ["I"],v,*k)'; done < /dev/shm/needles; done
