#!/usr/bin/env python3
"""Regenerate the PWA icons in ../icons from the inline SVG mark.
Droplet in the green accent on the A-dark sheet colour (#14181f over
#0b0e13), matching the dark theme and manifest theme/background colours.

Requires: pip install cairosvg
Icons are already committed, so this only needs running if you change the artwork.
"""
import pathlib
import cairosvg

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "icons"

DROPLET = (
    "M50 18c-16 18-26 30-26 42a26 26 0 0052 0c0-12-10-24-26-42z"
)
GLOSS = (
    "M39 62a11 11 0 0011 11"
)

DEFS = """
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="{bg0}"/><stop offset="1" stop-color="{bg1}"/>
    </linearGradient>
    <linearGradient id="drop" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#34d399"/><stop offset="1" stop-color="#059669"/>
    </linearGradient>
  </defs>
"""

def squircle_svg():
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 100 100">'
        + DEFS.format(bg0="#14181f", bg1="#0b0e13")
        + '<rect width="100" height="100" rx="22" fill="url(#bg)"/>'
        + f'<path d="{DROPLET}" fill="url(#drop)"/>'
        + f'<path d="{GLOSS}" fill="none" stroke="#d1fae5" stroke-opacity="0.55" stroke-width="3.2" stroke-linecap="round"/>'
        + "</svg>"
    )

def maskable_svg():
    # Full-bleed square, artwork inside the 80% safe zone for Android masks.
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 100 100">'
        + DEFS.format(bg0="#14181f", bg1="#0b0e13")
        + '<rect width="100" height="100" fill="url(#bg)"/>'
        + '<g transform="translate(50 50) scale(0.72) translate(-50 -50)">'
        + f'<path d="{DROPLET}" fill="url(#drop)"/>'
        + f'<path d="{GLOSS}" fill="none" stroke="#d1fae5" stroke-opacity="0.55" stroke-width="3.2" stroke-linecap="round"/>'
        + "</g></svg>"
    )

def write(svg, name, size):
    cairosvg.svg2png(bytestring=svg.encode(), write_to=str(OUT / name), output_width=size, output_height=size)
    print("wrote", OUT / name)

OUT.mkdir(exist_ok=True)
write(squircle_svg(), "icon-512.png", 512)
write(squircle_svg(), "icon-192.png", 192)
write(squircle_svg(), "apple-touch-icon-180.png", 180)
write(maskable_svg(), "maskable-512.png", 512)
write(maskable_svg(), "maskable-192.png", 192)
