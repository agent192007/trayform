#!/bin/sh
set -eu

scripts=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd -P)
temp_base=$(CDPATH='' cd -- "${TMPDIR:-/tmp}" && pwd -P)
fixture=$(mktemp -d "$temp_base/trayform-update-test.XXXXXXXX")
cleanup() {
    case "$fixture" in
        "$temp_base"/trayform-update-test.*) rm -rf -- "$fixture" ;;
    esac
}
trap cleanup 0
trap 'exit 1' HUP INT TERM

source="$fixture/source"
origin="$fixture/origin.git"
deploy="$fixture/server/deploy"
site="$fixture/server/site"
live="$site/index.html"
previous="$deploy/previous-index.html"
log="$fixture/update.log"

mkdir -p "$source" "$deploy" "$site" "$fixture/bin"
cp "$scripts/update.sh" "$deploy/update.sh"
git init -q --bare "$origin"
git init -q --bare "$deploy/repo.git"
git --git-dir="$deploy/repo.git" remote add origin "$origin"
git init -q -b main "$source"
git -C "$source" config user.name "Trayform test"
git -C "$source" config user.email "trayform-test@example.invalid"
git -C "$source" config core.autocrlf false
git -C "$source" config commit.gpgsign false

# Simulate reading the origin after the atomic file switch. An incorrect body
# with a successful status must still trigger a rollback.
cat > "$fixture/bin/curl" <<'SH'
#!/bin/sh
set -eu
while [ "$#" -gt 0 ]; do
    case "$1" in
        --output) output=$2; shift ;;
        --write-out) shift ;;
        http://127.0.0.1:8089/) origin=yes ;;
    esac
    shift
done
[ "${origin:-}" = yes ]
if [ -s "$TRAYFORM_TEST_BAD_PAGE" ] && cmp -s "$TRAYFORM_TEST_BAD_PAGE" "$TRAYFORM_TEST_LIVE"; then
    printf '%s\n' "Unexpected response body" > "$output"
else
    cp "$TRAYFORM_TEST_LIVE" "$output"
fi
printf 200
SH
chmod +x "$fixture/bin/curl"
PATH="$fixture/bin:$PATH"
TRAYFORM_TEST_LIVE="$live"
TRAYFORM_TEST_BAD_PAGE="$fixture/bad-page"
export PATH TRAYFORM_TEST_LIVE TRAYFORM_TEST_BAD_PAGE

fail() {
    cat "$log" >&2
    printf '%s\n' "Updater test failed: $*" >&2
    exit 1
}
record_page() {
    printf '%s\n' "$1" > "$source/index.html"
    git -C "$source" add index.html
    git -C "$source" commit -qm "$1"
    git -C "$source" push -q "$origin" main
}
approve() {
    git -C "$source" push -q "$origin" main:production
}
run_update() {
    sh "$deploy/update.sh" > "$log" 2>&1
}
assert_page() {
    [ "$(cat "$1")" = "$2" ] || fail "Expected $1 to contain $2."
}

printf '%s\n' "Current page" > "$live"
record_page "First approved page"
if run_update; then fail "A missing production ref should block the update."; fi
assert_page "$live" "Current page"

approve
run_update || fail "The approved page should deploy."
assert_page "$live" "First approved page"
assert_page "$previous" "Current page"
[ "$(stat -c '%a' "$live")" = 644 ] || fail "The page should be readable by Nginx."
inode=$(stat -c '%i' "$live")
run_update || fail "An unchanged page should succeed."
[ "$(stat -c '%i' "$live")" = "$inode" ] || fail "The unchanged page was replaced."
assert_page "$previous" "Current page"

record_page "Second approved page"
run_update || fail "Waiting for approval should succeed."
assert_page "$live" "First approved page"
assert_page "$previous" "Current page"

approve
(
    exec 8>"$deploy/update.lock"
    flock -n 8
    run_update || fail "A concurrent updater should skip this run."
)
assert_page "$live" "First approved page"
run_update || fail "The released lock should allow the update."
assert_page "$live" "Second approved page"
assert_page "$previous" "First approved page"

record_page "Bad approved page"
cp "$source/index.html" "$TRAYFORM_TEST_BAD_PAGE"
approve
if run_update; then fail "The health check should reject the incorrect response."; fi
assert_page "$live" "Second approved page"
assert_page "$previous" "First approved page"
grep -Fq "Restored the previous page." "$log" || fail "Expected rollback confirmation."

blob=$(git -C "$source" rev-parse HEAD:index.html)
git -C "$source" update-index --cacheinfo "120000,$blob,index.html"
git -C "$source" commit -qm "Symlink instead of a regular page"
git -C "$source" push -q "$origin" main
approve
if run_update; then fail "A symlink entry should be refused."; fi
grep -Fq "does not contain a regular index.html" "$log" || fail "Expected the invalid entry error."
assert_page "$live" "Second approved page"

printf '%s\n' "Updater checks passed."
