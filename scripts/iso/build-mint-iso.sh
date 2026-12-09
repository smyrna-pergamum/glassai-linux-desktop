#!/usr/bin/env bash
# Build a GlassAI live/install ISO on top of the official Linux Mint XFCE ISO.
#
#   sudo scripts/iso/build-mint-iso.sh <linuxmint.iso> <GlassAI-Desktop.deb> <out.iso>
#
# The Mint ISO is opened, its live file system gets the GlassAI deb (Wine is
# left out: the Windows Programs app installs it on request) and the GlassAI
# session becomes the default, then the ISO is written again with Mint's own
# boot setup (BIOS + UEFI) replayed unchanged.  The live session starts
# GlassAI; Mint's installer ("Install Linux Mint" in the Start menu) copies
# this system to disk.
#
# Needs: root, xorriso, squashfs-tools, ~20 GB free in $WORK (default /tmp).
set -euo pipefail

ISO=${1:?Mint ISO}
DEB=${2:?GlassAI deb}
OUT=${3:?output ISO}
WORK=${WORK:-/tmp/glassai-iso}
VERSION=$(dpkg-deb -f "$DEB" Version)

[ "$(id -u)" = 0 ] || { echo "run as root" >&2; exit 1; }
for t in xorriso mksquashfs unsquashfs; do command -v $t >/dev/null || { echo "missing: $t" >&2; exit 1; }; done

ROOT=$WORK/root
cleanup() {
  for m in dev/pts dev proc sys run; do umount -lf "$ROOT/$m" 2>/dev/null || true; done
}
trap cleanup EXIT

rm -rf "$WORK"
mkdir -p "$WORK/iso"
echo "==> extracting the live file system"
xorriso -osirrox on -indev "$ISO" \
  -extract /casper/filesystem.squashfs "$WORK/filesystem.squashfs" \
  -extract /md5sum.txt "$WORK/iso/md5sum.txt" \
  -extract /boot/grub/grub.cfg "$WORK/iso/grub.cfg" \
  -extract /isolinux/live.cfg "$WORK/iso/live.cfg" \
  -extract /.disk/info "$WORK/iso/info" 2>&1 | grep -v '^xorriso : UPDATE' || true
unsquashfs -q -d "$ROOT" "$WORK/filesystem.squashfs"
rm -f "$WORK/filesystem.squashfs"

echo "==> installing GlassAI $VERSION"
for m in dev dev/pts proc sys; do mount --bind "/$m" "$ROOT/$m"; done
# a private /run: with the host's, systemctl in the chroot would reach the host
mount -t tmpfs tmpfs "$ROOT/run"
# no services start inside the chroot
printf '#!/bin/sh\nexit 101\n' > "$ROOT/usr/sbin/policy-rc.d"
chmod +x "$ROOT/usr/sbin/policy-rc.d"
cp "$DEB" "$ROOT/tmp/glassai.deb"
# the live image ships a stub resolv.conf link; give apt a real one meanwhile
mv "$ROOT/etc/resolv.conf" "$ROOT/etc/resolv.conf.glassai" 2>/dev/null || true
cp -L /etc/resolv.conf "$ROOT/etc/resolv.conf"
chroot "$ROOT" /bin/bash -euc '
  export DEBIAN_FRONTEND=noninteractive
  sed -i "/^deb cdrom:/d" /etc/apt/sources.list 2>/dev/null || true
  apt-get update -qq
  apt-get install -y -q /tmp/glassai.deb wine- winetricks-
  apt-get clean
  rm -f /tmp/glassai.deb
'
rm -f "$ROOT/usr/sbin/policy-rc.d" "$ROOT/etc/resolv.conf"
mv "$ROOT/etc/resolv.conf.glassai" "$ROOT/etc/resolv.conf" 2>/dev/null || true

# GlassAI is the default session, live and after installing to disk.
# lightdm.conf.d is read before the lightdm.conf that the live boot writes,
# and that file only sets the autologin user.
mkdir -p "$ROOT/etc/lightdm/lightdm.conf.d"
cat > "$ROOT/etc/lightdm/lightdm.conf.d/90-glassai.conf" <<'EOF'
[Seat:*]
user-session=glassai
autologin-session=glassai
EOF

chroot "$ROOT" dpkg-query -W --showformat='${Package} ${Version}\n' > "$WORK/iso/filesystem.manifest"
du -sx --block-size=1 "$ROOT" | cut -f1 > "$WORK/iso/filesystem.size"
cleanup

echo "==> packing the live file system (xz, takes a while)"
mksquashfs "$ROOT" "$WORK/iso/filesystem.squashfs" -comp xz -b 1M -noappend -no-progress -quiet
rm -rf "$ROOT"

echo "==> boot menu and checksums"
sed -i 's/Start Linux Mint/Start GlassAI Desktop on Linux Mint/g' "$WORK/iso/grub.cfg" "$WORK/iso/live.cfg"
echo "GlassAI Desktop $VERSION - $(cat "$WORK/iso/info")" > "$WORK/iso/info"
(
  cd "$WORK/iso"
  upd() { # md5sum.txt line for an ISO path
    local f=$1 path=$2 sum
    sum=$(md5sum "$f" | cut -d' ' -f1)
    if grep -q " \./$path\$" md5sum.txt; then
      sed -i "s|^[0-9a-f]*  \./$path\$|$sum  ./$path|" md5sum.txt
    else
      echo "$sum  ./$path" >> md5sum.txt
    fi
  }
  upd filesystem.squashfs casper/filesystem.squashfs
  upd filesystem.manifest casper/filesystem.manifest
  upd filesystem.size casper/filesystem.size
  upd grub.cfg boot/grub/grub.cfg
  upd live.cfg isolinux/live.cfg
)

echo "==> writing $OUT"
rm -f "$OUT"
xorriso -indev "$ISO" -outdev "$OUT" \
  -map "$WORK/iso/filesystem.squashfs" /casper/filesystem.squashfs \
  -map "$WORK/iso/filesystem.manifest" /casper/filesystem.manifest \
  -map "$WORK/iso/filesystem.size" /casper/filesystem.size \
  -map "$WORK/iso/grub.cfg" /boot/grub/grub.cfg \
  -map "$WORK/iso/live.cfg" /isolinux/live.cfg \
  -map "$WORK/iso/info" /.disk/info \
  -map "$WORK/iso/md5sum.txt" /md5sum.txt \
  -boot_image any replay 2>&1 | grep -v '^xorriso : UPDATE' || true
rm -rf "$WORK"
ls -l "$OUT"
