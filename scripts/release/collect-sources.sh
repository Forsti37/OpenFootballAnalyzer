#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-only
# GPL: collects the source of the ffmpeg and yt-dlp binaries in the installer. Upstream deletes old
# builds, so a link would not be enough. Needs Linux with Docker; about as slow as the downloads.
#   scripts/release/collect-sources.sh <output folder>
set -euo pipefail

out="$(realpath -m "$1")"
root="$(cd "$(dirname "$0")/../.." && pwd)"
pin() { (cd "$root" && node -p "require('./scripts/$1').$2"); }

tag="$(pin ffmpeg/ffmpeg-pin.ts FFMPEG_PIN.releaseTag)"
commit="$(pin ffmpeg/ffmpeg-pin.ts FFMPEG_PIN.commit)"
builder="$(pin ffmpeg/ffmpeg-pin.ts FFMPEG_PIN.builderCommit)"
ytdlp="$(pin ytdlp/ytdlp-pin.ts YTDLP_PIN.version)"

mkdir -p "$out"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# The build scripts with all patches, at the commit our binary was built from …
git clone --quiet --depth 1 --branch "$tag" https://github.com/BtbN/FFmpeg-Builds.git "$work/builder"
test "$(git -C "$work/builder" rev-parse HEAD)" = "$builder"
# … download the source of every library at the exact commit they pin.
# On GitHub it would look for its Docker image under the name of our repo.
(cd "$work/builder" && env -u GITHUB_REPOSITORY ./download.sh)
test "$(find "$work/builder/.cache/downloads" -type f -name '*.tar.xz' | wc -l)" -ge 50

curl -fsSL --retry 5 -o "$work/builder/.cache/downloads/ffmpeg-$commit.tar.gz" \
  "https://github.com/FFmpeg/FFmpeg/archive/$commit.tar.gz"

# GitHub takes files up to 2 GB.
tar -C "$work" --exclude=.git -cf - builder | split -b 1900M -d - "$out/ffmpeg-sources.tar.part"

curl -fsSL --retry 5 -o "$out/yt-dlp-$ytdlp.tar.gz" \
  "https://github.com/yt-dlp/yt-dlp/releases/download/$ytdlp/yt-dlp.tar.gz"
# The only GPL library inside yt-dlp.exe is mutagen; certifi (MPL) is a file of its own.
requirements="$(curl -fsSL --retry 5 "https://raw.githubusercontent.com/yt-dlp/yt-dlp/$ytdlp/bundle/requirements/default.txt")"
for package in mutagen certifi; do
  version="$(grep -oP "^$package==\K[0-9][0-9.]*" <<<"$requirements")"
  url="$(curl -fsSL --retry 5 "https://pypi.org/pypi/$package/$version/json" |
    jq -er '.urls[] | select(.packagetype == "sdist") | .url')"
  curl -fsSL --retry 5 --output-dir "$out" -O "$url"
done

(cd "$out" && sha256sum -- * >"$work/sums" && mv "$work/sums" SHA256SUMS.txt)
ls -l "$out"
