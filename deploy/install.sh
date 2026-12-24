#!/bin/sh
# Run once as the owner of the existing Trayform site on Ubuntu.
set -eu
umask 077
cd "$HOME/trayform/deploy"
test -f ../site/index.html
test -f update.sh
for tool in crontab flock git curl ssh-keygen; do
  command -v "$tool" >/dev/null || { echo "Missing $tool" >&2; exit 1; }
done
systemctl is-active --quiet cron
chmod 700 . update.sh
if [ ! -f github ]; then
  ssh-keygen -q -t ed25519 -N '' -C trayform-read-only -f github
fi
# GitHub's published Ed25519 host key from https://api.github.com/meta.
printf '%s\n' '[ssh.github.com]:443 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl' > known_hosts
git init -q --bare repo.git
git --git-dir=repo.git config remote.origin.url ssh://git@ssh.github.com:443/agent192007/trayform.git
git --git-dir=repo.git config core.sshCommand "ssh -F /dev/null -i '$PWD/github' -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile='$PWD/known_hosts' -o ConnectTimeout=15"

# Preserve unrelated jobs and avoid duplicates on repeat installations.
jobs=$(mktemp)
trap 'rm -f "$jobs" "$jobs.err"' EXIT
if ! LC_ALL=C crontab -l > "$jobs" 2>"$jobs.err"; then
  grep -q '^no crontab for ' "$jobs.err" || { cat "$jobs.err" >&2; exit 1; }
fi
job='*/2 * * * * cd "$HOME/trayform/deploy" && ./update.sh > last-run.log 2>&1'
if ! grep -Fxq "$job" "$jobs"; then
  printf '\n%s\n' "$job" >> "$jobs"
  crontab "$jobs"
fi
cat github.pub
