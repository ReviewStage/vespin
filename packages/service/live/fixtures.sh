# run as agent, HOME set. $1 = marker
set -eu
R=$HOME/live/repo; mkdir -p "$HOME/live"; cd "$HOME/live"
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@app.test GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@app.test
git init -q --bare origin.git; git init -q -b main repo; cd repo
git config user.name t; git config user.email t@app.test
printf 'ignored/\n*.log\n' > .gitignore
for i in 1 2 3 4 5; do echo "file $i" > f$i.txt; done
mkdir -p src; head -c 300000 /dev/urandom > src/blob.bin; echo '#!/bin/sh' > run.sh; chmod 755 run.sh; ln -s f1.txt link-in
git add -A; git commit -qm base; git remote add origin "$HOME/live/origin.git"; git push -q -u origin main
echo unpushed1 >> f1.txt; git commit -qam unpushed-1; echo new > unpushed.txt; git add unpushed.txt; git commit -qm unpushed-2
echo stashed >> f2.txt; git stash push -q -m live-stash
echo staged >> f3.txt; git add f3.txt; echo unstaged >> f4.txt; echo both >> f5.txt; git add f5.txt; echo both2 >> f5.txt
echo untracked > untracked.txt; mkdir ignored; head -c 100000 /dev/urandom > ignored/data.bin; echo x > a.log
echo private > private.key; chmod 600 private.key; chmod 444 a.log
ln -s /etc/hostname link-out; ln -s nowhere link-broken; mkfifo pipe; mkdir empty; chmod 700 empty; echo sp > "name with space é.txt"
touch -d '2020-01-02 03:04:05.123456789' untracked.txt
mkdir -p "$HOME/outside"; head -c 200000 /dev/urandom > "$HOME/outside/file.bin"; chmod 640 "$HOME/outside/file.bin"
git worktree add -q -b wt /tmp/live-wt
cd /tmp/live-wt; echo ws >> f1.txt; git add f1.txt; echo wu >> f2.txt; echo wn > wt-untracked.txt; mkdir -p ignored; echo wi > ignored/i; chmod 750 run.sh
mkdir -p /tmp/live-misc/deep/er; cd /tmp/live-misc; head -c 5000000 /dev/urandom > big.bin; ln big.bin hard.bin; ln -s /tmp/live-wt towt; echo q > .hidden; chmod 4755 .hidden
touch -d '2021-05-06 07:08:09' deep/er; truncate -s 50M sparse.bin; echo l > $'odd\nname'
