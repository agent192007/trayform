#!/bin/sh
set -eu
umask 077

deploy_dir=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd -P)
repo="$deploy_dir/repo.git"
site="$deploy_dir/../site"
live="$site/index.html"
previous="$deploy_dir/previous-index.html"

fail() {
    printf '%s\n' "Trayform deploy: $*" >&2
    exit 1
}

exec 9>"$deploy_dir/update.lock"
if flock -n -E 75 9; then
    :
else
    status=$?
    if [ "$status" -eq 75 ]; then exit 0; fi
    exit "$status"
fi

git --git-dir="$repo" fetch --atomic --no-tags --no-recurse-submodules origin \
    +refs/heads/main:refs/remotes/origin/main \
    +refs/heads/production:refs/remotes/origin/production
main=$(git --git-dir="$repo" rev-parse --verify refs/remotes/origin/main^{commit})
production=$(git --git-dir="$repo" rev-parse --verify refs/remotes/origin/production^{commit})
[ "$main" = "$production" ] || exit 0

entry=$(git --git-dir="$repo" ls-tree "$main" -- index.html)
case "$entry" in
    "100644 blob "*|"100755 blob "*) ;;
    *) fail "The verified commit does not contain a regular index.html." ;;
esac
[ -f "$live" ] && [ ! -L "$live" ] && [ -s "$live" ] ||
    fail "Expected an existing nonempty $live."
blob=$(git --git-dir="$repo" rev-parse --verify "$main:index.html")
[ "$(git --git-dir="$repo" hash-object --no-filters "$live")" != "$blob" ] || exit 0

work=''
candidate=''
restore=''
rollback_pending=0
cleanup() {
    exit_status=$?
    trap - 0
    trap '' HUP INT TERM
    set +e
    if [ "$rollback_pending" -eq 1 ]; then
        if mv -f -- "$restore" "$live"; then
            printf '%s\n' "Trayform deploy: Restored the previous page." >&2
        else
            # Keep the backup recoverable if the filesystem refuses the rename.
            printf '%s\n' "Trayform deploy: Rollback failed. The backup is at $restore." >&2
            restore=''
            exit_status=1
        fi
    fi
    if [ -n "$candidate" ]; then rm -f -- "$candidate"; fi
    if [ -n "$restore" ]; then rm -f -- "$restore"; fi
    if [ -n "$work" ]; then
        rm -f -- "$work/response" "$work/previous"
        rmdir -- "$work"
    fi
    exit "$exit_status"
}
trap cleanup 0
trap 'exit 1' HUP INT TERM

work=$(mktemp -d "$deploy_dir/.update.XXXXXXXX")
check_origin() {
    status_code=$(curl --disable --noproxy '*' --fail --silent --show-error \
        --connect-timeout 2 --max-time 10 --output "$work/response" \
        --write-out '%{http_code}' http://127.0.0.1:8089/) || return 1
    [ "$status_code" = 200 ] && cmp -s "$1" "$work/response"
}
check_origin "$live" || fail "The running page did not pass the pre-deployment health check."

# Keep both temporary pages on the same filesystem as the live file so the
# switch and any rollback each take effect in a single rename.
candidate=$(mktemp "$site/.trayform-new.XXXXXXXX")
restore=$(mktemp "$site/.trayform-restore.XXXXXXXX")
git --git-dir="$repo" show "$main:index.html" > "$candidate"
[ -s "$candidate" ] || fail "The verified page is empty."
cp -- "$live" "$restore"
cp -- "$restore" "$work/previous"
chmod 644 "$candidate" "$restore"
rollback_pending=1
mv -f -- "$candidate" "$live"
check_origin "$live" || fail "The new page did not pass the health check."
mv -f -- "$work/previous" "$previous"
rollback_pending=0
printf '%s\n' "Trayform deploy: Published $main."
