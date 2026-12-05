#!/bin/bash
# Rebuild the layered Laowuu sprites from the single source PNG.
#
# Why: the cat is one flat image. To animate limbs we need a body layer with
# the legs removed plus one sprite per leg. Everything is cut at the belly
# line (y = 127) so no hole ever opens *inside* the body silhouette, and the
# leg sprites get a feathered top edge so they blend back into the body.
#
# Requires ImageMagick (magick). Output: src/assets/parts/*.png
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$ROOT/src/assets/laowuu.png"
OUT="$ROOT/src/assets/parts"
TMP="$OUT/.tmp"
W=227
H=170

mkdir -p "$OUT" "$TMP"

magick "$SRC" -alpha extract "$TMP/src-alpha.png"

# ---- body: erase the legs, but only below the belly line -------------------
magick -size "${W}x${H}" xc:white \
  -fill black -draw "rectangle 31,128 103,170" \
  -fill black -draw "rectangle 146,128 214,170" \
  "$TMP/erase-legs.png"

magick "$TMP/src-alpha.png" "$TMP/erase-legs.png" \
  -compose Multiply -composite "$TMP/body-alpha.png"

magick "$SRC" "$TMP/body-alpha.png" \
  -alpha off -compose CopyOpacity -composite "$OUT/body.png"

# ---- legs: one sprite per paw, feathered top edge --------------------------
# name x0 x1
LEGS="leg-fl 29 67
leg-fr 65 102
leg-rl 147 175
leg-rr 174 214"

while read -r name x0 x1; do
  [ -z "$name" ] && continue
  band_w=$((x1 - x0 - 1))

  # Solid from the belly line down, fading in over the 8px above it.
  magick -size "${W}x${H}" xc:black \
    -fill white -draw "rectangle ${x0},124 ${x1},170" \
    \( -size "${band_w}x8" gradient:black-white -geometry "+$((x0 + 1))+116" \) \
    -compose over -composite \
    "$TMP/mask-$name.png"

  magick "$TMP/src-alpha.png" "$TMP/mask-$name.png" \
    -compose Multiply -composite "$TMP/alpha-$name.png"

  magick "$SRC" "$TMP/alpha-$name.png" \
    -alpha off -compose CopyOpacity -composite "$OUT/$name.png"
done <<< "$LEGS"

# ---- verification ---------------------------------------------------------
magick "$OUT/body.png" "$OUT/leg-fl.png" "$OUT/leg-fr.png" "$OUT/leg-rl.png" "$OUT/leg-rr.png" \
  -background none -compose over -layers merge "$TMP/recomposed.png"

echo -n "recomposition pixel difference vs source: "
compare -metric AE "$SRC" "$TMP/recomposed.png" null: 2>&1 | head -1 || true
echo

magick "$TMP/recomposed.png" -background '#333333' -alpha Remove -alpha off \
  -filter point -resize 400% "$OUT/_preview-recomposed.png"

rm -rf "$TMP"
echo "parts written to $OUT"
