# run as root on a machine made straight from the snapshot. args: needles
set -u
A=/var/lib/vespin/temp.tar
printf '%s\n' "$@" > /dev/shm/needles
echo "archive $(stat -c '%a %U %s' $A) entries=$(tar -tf $A | wc -l)"
echo "archive-ours $(tar -tf $A | grep -cE '^\./(\.vespin|vespin-|agent-|computesdk|\.computesdk|\.sandbox-env)')"
echo "archive-needles $(tar -xOf $A | grep -caF -f /dev/shm/needles)"
echo "archive-raw-needles $(grep -caF -f /dev/shm/needles $A)"
echo "disk-needles $(grep -rlaF -f /dev/shm/needles --devices=skip /home /root /tmp /var /etc /workspace /srv /usr/local /opt/vespin 2>/dev/null | tee /dev/shm/hits | wc -l)"; cut -c1-200 /dev/shm/hits | head
