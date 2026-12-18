#!/bin/sh
# SPDX-License-Identifier: MIT
# Exercise the packaged Flowseal presets without a router or network access.
set -eu
cd "$(dirname "$0")/.."
. ./zapret2/files/env.sh
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
ZAPRET_BASE="$work/base"
ZAPRET_RW="$work/etc"
mkdir -p "$ZAPRET_BASE/files/flowseal" "$ZAPRET_RW/lists" "$ZAPRET_RW/presets/user"
cp -R zapret2/flowseal/lists "$ZAPRET_BASE/files/flowseal/"
cp -R zapret2/presets "$ZAPRET_BASE/"
lists="$ZAPRET_RW/lists"
preset="$(zapret_preset_path general-alt-games-ws)"

# No UCI sections on first boot. Simulate an optional custom source for fs_google.
uci() {
	[ "$1" = -q ] && [ "$2" = get ] && [ -n "${google_url:-}" ] || return 1
	case "$3" in
		zapret2.fs_google) echo userlist ;;
		zapret2.fs_google.url) echo "$google_url" ;;
		*) return 1 ;;
	esac
}

printf '# old list\r\nnonexistent.domain\r\n' >"$lists/fs_general.txt"
: >"$lists/fs_exclude.txt"
umask 077
zapret_preset_lists_ensure "$preset"
assert_list_mode() {
	[ "$(find "$1" -type f -perm 0644 -print)" = "$1" ]
}
assert_list_mode "$lists/fs_ip_exclude.txt"
[ ! -s "$lists/fs_ip_exclude.txt" ]
printf '%s\n' '192.0.2.0/24' >"$lists/fs_ip_exclude.txt"
chmod 0600 "$lists/fs_ip_exclude.txt"
zapret_preset_lists_ensure "$preset"
assert_list_mode "$lists/fs_ip_exclude.txt"
[ "$(cat "$lists/fs_ip_exclude.txt")" = '192.0.2.0/24' ]
for id in fs_general fs_google fs_exclude; do
	assert_list_mode "$lists/$id.txt"
	cmp "zapret2/flowseal/lists/$id.txt" "$lists/$id.txt"
	grep -Fq "#@list: $id hosts $(zapret_flowseal_url "$id") " "$preset"
done
grep -qx 'discord\.com' "$lists/fs_general.txt"
grep -qx 'googlevideo\.com' "$lists/fs_google.txt"

# IPSet any doesn't create, read or modify the include list used by other presets.
[ ! -e "$lists/fs_ips.txt" ]
! grep -q -e '--ipset=' "$preset" || exit 1
grep -Fq -e '--ipset-exclude=<LIST:fs_ip_exclude>' "$preset"
[ "$(zapret_preset_header "$preset" tcp_ports)" = '80,1024-65535' ]
[ "$(zapret_preset_header "$preset" tcp_ports_keepalive)" = '443' ]
[ "$(zapret_preset_header "$preset" udp_ports)" = '443,1024-65535' ]
grep -Fq -e '--lua-desync=multidisorder:pos=1,midsld-1:ip_id=zero' "$preset"
grep -Fq -e '--lua-desync=wssize_fixer:wsize=1:scale=1' "$preset"
names="$(sed -n 's/^--name=\([^ ]*\).*/\1/p' "$preset" | tr '\n' ' ')"
[ "$names" = 'GooglevideoWS Domain-Quic Discord-Voice Discord-Media Youtube Domain-TLS IP-Quic IP-TLS GameFilter-TCP GameFilter-UDP ' ]

echo custom.test >"$lists/fs_general.txt"
echo nonexistent.domain >"$lists/fs_google.txt"
google_url=https://example.com/mylist
zapret_preset_lists_ensure "$(zapret_preset_path general-alt)"
grep -qx 'custom\.test' "$lists/fs_general.txt"
grep -qx 'nonexistent\.domain' "$lists/fs_google.txt"
grep -qx '203\.0\.113\.113/32' "$lists/fs_ips.txt"
assert_list_mode "$lists/fs_ips.txt"
google_url="$(zapret_flowseal_url fs_google)"
cp "$preset" "$ZAPRET_RW/presets/user/general-alt-games-ws.preset"
zapret_preset_lists_ensure "$(zapret_preset_path general-alt-games-ws)"
grep -qx 'nonexistent\.domain' "$lists/fs_google.txt"
zapret_preset_lists_ensure "$preset"
cmp zapret2/flowseal/lists/fs_google.txt "$lists/fs_google.txt"
echo 'Flowseal profiles, offline lists and custom overrides OK'
