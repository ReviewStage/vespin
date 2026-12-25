# run as root on a machine made straight from the snapshot. needles are one per line in /dev/shm/needles
set -u
A=/var/lib/vespin/temp.tar
echo "archive $(stat -c '%a %U %s' $A) entries=$(tar -tf $A | wc -l)"
echo "archive-ours $(tar -tf $A | grep -cE '^\./(\.vespin|vespin-|agent-|computesdk|\.computesdk|\.sandbox-env)')"
echo "archive-needles $(tar -xOf $A | grep -caF -f /dev/shm/needles)"
echo "archive-raw-needles $(grep -caF -f /dev/shm/needles $A)"
df -h / /data | tail -2
time grep -rlaF -f /dev/shm/needles --devices=skip --exclude-dir=proc --exclude-dir=sys --exclude-dir=dev --exclude-dir=run / 2>/dev/null | sort -u > /dev/shm/hits
echo "disk-needles $(wc -l < /dev/shm/hits) of $(find / -xdev -type f 2>/dev/null | wc -l) root and $(find /data -xdev -type f | wc -l) data files"; cut -c1-200 /dev/shm/hits | head
i=0; while read -r n; do i=$((i+1)); echo "needle-$i files: $(while read -r f; do grep -qaF -- "$n" "$f" && echo "$f"; done < /dev/shm/hits | cut -c1-120 | tr '\n' ' ')"; done < /dev/shm/needles
echo "logs $(ls /var/log/auth.log* /var/log/syslog* /var/log/secure* 2>/dev/null | wc -l) journal-files $(find /var/log/journal -type f | wc -l) histories $(find / -xdev -name '.*_history' -type f 2>/dev/null | wc -l) $(find /data -xdev -name '.*_history' -type f | wc -l)"
echo "journal from before this boot: $(journalctl --list-boots --no-pager 2>/dev/null | wc -l) boots"
for f in $(find /var/log/journal -name '*.journal'); do i=0; while read -r n; do i=$((i+1)); journalctl --file "$f" -o json --all --no-pager 2>/dev/null | grep -F -- "$n" | N="$n" I=$i python3 -c '
import json,os,sys,collections
n=os.environ["N"]; c=collections.Counter()
for l in sys.stdin:
    e=json.loads(l)
    c[(e.get("_COMM"),e.get("SYSLOG_IDENTIFIER"),e.get("_SYSTEMD_UNIT"),",".join(k for k,v in e.items() if n in str(v)))]+=1
for k,v in c.items(): print("journal needle-"+os.environ["I"],v,*k)'; done < /dev/shm/needles; done
