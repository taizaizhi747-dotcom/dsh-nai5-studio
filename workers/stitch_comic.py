#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Publication-grade manga & comic page stitcher using Pillow (2x supersampled polygons & borders).

Supports:
- Tankobon storyboarded manga page presets (B5 2:3 canvas, asymmetric row/col splits,
  L-shaped tall+stacked tiers, diagonal/slanted gutters, overlapping inset close-ups, full bleed):
    tankobon-auto, tankobon-4-focus, tankobon-4-lshape,
    tankobon-5-story, tankobon-5-drama, tankobon-5-action,
    tankobon-6-story, tankobon-6-climax, tankobon-7-epic, custom (via layoutSpec)
- Legacy strip/grid layouts (backward-compatible):
    4koma, vertical-3, grid-2x2, manga-classic
- Outputs normalized inner `panelBoxes` both in JSON stdout and embedded `NAI5_ComicLayout`
  PNG metadata so `typeset_comic` can lock speech/thought/shout/narration/SFX bubbles per panel.
"""

import argparse
import copy
import json
import math
import os
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, PngImagePlugin

LEGACY_LAYOUTS = {"4koma", "vertical-3", "grid-2x2", "manga-classic"}

TANKOBON_PRESETS = {
    "tankobon-4-focus": {
        "rows": [
            {"height": 0.44, "cols": [{"width": 1.0}]},
            {"height": 0.27, "cols": [{"width": 1.35}, {"width": 1.0}]},
            {"height": 0.29, "cols": [{"width": 1.0}]},
        ],
    },
    "tankobon-4-lshape": {
        "rows": [
            {"height": 0.28, "cols": [{"width": 1.0}]},
            {
                "height": 0.72,
                "cols": [
                    {"width": 0.45, "stack": [{"height": 1.0}, {"height": 1.0}]},
                    {"width": 0.55},
                ],
            },
        ],
    },
    "tankobon-5-story": {
        "rows": [
            {"height": 0.28, "cols": [{"width": 1.0}]},
            {"height": 0.34, "cols": [{"width": 1.45}, {"width": 1.0}]},
            {"height": 0.38, "cols": [{"width": 1.0}, {"width": 1.5}]},
        ],
    },
    "tankobon-5-drama": {
        "rows": [
            {"height": 0.25, "cols": [{"width": 1.0}]},
            {
                "height": 0.45,
                "cols": [
                    {"width": 0.56},
                    {"width": 0.44, "stack": [{"height": 1.0}, {"height": 1.0}]},
                ],
            },
            {"height": 0.30, "cols": [{"width": 1.0}]},
        ],
    },
    "tankobon-5-action": {
        "rows": [
            {"height": 0.27, "bottomSlant": 32, "cols": [{"width": 1.0}]},
            {
                "height": 0.35,
                "bottomSlant": -28,
                "cols": [{"width": 1.35, "colSlant": -34}, {"width": 1.0}],
            },
            {"height": 0.38, "cols": [{"width": 1.0, "colSlant": 34}, {"width": 1.45}]},
        ],
    },
    "tankobon-6-story": {
        "rows": [
            {"height": 0.26, "cols": [{"width": 1.5}, {"width": 1.0}]},
            {
                "height": 0.39,
                "cols": [
                    {"width": 0.44, "stack": [{"height": 1.0}, {"height": 1.0}]},
                    {"width": 0.56},
                ],
            },
            {"height": 0.35, "cols": [{"width": 1.0}]},
        ],
    },
    "tankobon-6-climax": {
        "rows": [
            {"height": 0.26, "cols": [{"width": 1.0}, {"width": 1.4}]},
            {"height": 0.32, "cols": [{"width": 1.3, "colSlant": -30}, {"width": 1.0}]},
            {"height": 0.42, "cols": [{"width": 1.0}]},
        ],
        "insets": [
            {"x": 0.68, "y": 0.74, "w": 0.27, "h": 0.21, "halo": 10, "border": 4}
        ],
    },
    "tankobon-7-epic": {
        "rows": [
            {"height": 0.27, "cols": [{"width": 1.25}, {"width": 1.0}, {"width": 1.0}]},
            {"height": 0.29, "cols": [{"width": 1.0}]},
            {
                "height": 0.44,
                "cols": [
                    {"width": 0.55},
                    {"width": 0.45, "stack": [{"height": 1.0}, {"height": 1.0}]},
                ],
            },
        ],
    },
}

COMIC_LAYOUTS = LEGACY_LAYOUTS | set(TANKOBON_PRESETS.keys()) | {"tankobon-auto", "custom"}

ALIGN_PRESETS = {
    "auto": (0.50, 0.28),
    "center": (0.50, 0.50),
    "top": (0.50, 0.10),
    "bottom": (0.50, 0.90),
    "left": (0.15, 0.50),
    "right": (0.85, 0.50),
    "top-left": (0.15, 0.15),
    "top-right": (0.85, 0.15),
    "bottom-left": (0.15, 0.85),
    "bottom-right": (0.85, 0.85),
}


def get_default_font(size: int = 24, font_path: str | None = None):
    candidates = [
        font_path,
        os.environ.get("NAI5_COMIC_FONT"),
        r"C:\Windows\Fonts\Noto Sans SC Bold (TrueType).otf",
        r"C:\Windows\Fonts\msyhbd.ttc",
        r"C:\Windows\Fonts\msyh.ttc",
        r"C:\Windows\Fonts\simhei.ttf",
        "/System/Library/Fonts/PingFang.ttc",
        "/System/Library/Fonts/STHeiti Medium.ttc",
        "/System/Library/Fonts/Supplemental/Arial Unicode.ttf",
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
        "/usr/share/fonts/truetype/noto/NotoSansCJK-Bold.ttc",
        "/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc",
        "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        r"C:\Windows\Fonts\arial.ttf",
    ]
    for candidate in candidates:
        if candidate and os.path.isfile(candidate):
            try:
                return ImageFont.truetype(candidate, size)
            except Exception:
                pass
    return ImageFont.load_default()


def render_speech_bubble(draw, text: str, box_x: int, box_y: int, box_w: int, box_h: int, pos: str = "top-right", font=None):
    if not text:
        return
    if font is None:
        font = get_default_font(24)

    max_text_w = min(int(box_w * 0.45), 340)
    lines = []
    for paragraph in str(text).split("\n"):
        line = ""
        for char in paragraph:
            test_line = line + char
            bbox = draw.textbbox((0, 0), test_line, font=font)
            w = bbox[2] - bbox[0]
            if w > max_text_w and line:
                lines.append(line)
                line = char
            else:
                line = test_line
        if line:
            lines.append(line)

    try:
        ref_box = font.getbbox("Ag")
        line_h = max(16, (ref_box[3] - ref_box[1]) + 8)
    except Exception:
        line_h = 32
    text_w = max((draw.textbbox((0, 0), l, font=font)[2] - draw.textbbox((0, 0), l, font=font)[0]) for l in lines) if lines else 0
    text_h = len(lines) * line_h

    pad_x, pad_y = 20, 14
    bw = text_w + pad_x * 2
    bh = text_h + pad_y * 2

    offset = 24
    if pos in ("top-right", "tr"):
        bx = box_x + box_w - bw - offset
        by = box_y + offset
        tail = "bottom-left"
    elif pos in ("top-left", "tl"):
        bx = box_x + offset
        by = box_y + offset
        tail = "bottom-right"
    elif pos in ("bottom-right", "br"):
        bx = box_x + box_w - bw - offset
        by = box_y + box_h - bh - offset - 20
        tail = "bottom-left"
    elif pos in ("bottom-left", "bl"):
        bx = box_x + offset
        by = box_y + box_h - bh - offset - 20
        tail = "bottom-right"
    else:
        bx = box_x + (box_w - bw) // 2
        by = box_y + offset
        tail = "bottom-left"

    radius = max(4, min(bw, bh) // 3)
    draw.rounded_rectangle([bx, by, bx + bw, by + bh], radius=radius, fill=(255, 255, 255), outline=(0, 0, 0), width=3)

    tail_len = 18
    if tail == "bottom-left":
        p1 = (bx + bw * 0.2, by + bh)
        p2 = (bx + bw * 0.4, by + bh)
        p3 = (bx + bw * 0.1, by + bh + tail_len)
    else:
        p1 = (bx + bw * 0.6, by + bh)
        p2 = (bx + bw * 0.8, by + bh)
        p3 = (bx + bw * 0.9, by + bh + tail_len)

    draw.polygon([p1, p2, p3], fill=(255, 255, 255))
    draw.line([p1, p3], fill=(0, 0, 0), width=3)
    draw.line([p2, p3], fill=(0, 0, 0), width=3)
    draw.line([p1, p2], fill=(255, 255, 255), width=5)

    curr_y = by + pad_y
    for l in lines:
        l_box = draw.textbbox((0, 0), l, font=font)
        l_w = l_box[2] - l_box[0]
        curr_x = bx + (bw - l_w) / 2
        draw.text((curr_x, curr_y), l, font=font, fill=(0, 0, 0))
        curr_y += line_h


def _parse_color(color_val, default=(255, 255, 255)):
    if isinstance(color_val, (list, tuple)) and len(color_val) >= 3:
        return tuple(max(0, min(255, int(c))) for c in color_val[:3])
    if isinstance(color_val, str):
        s = color_val.strip().lstrip("#")
        if len(s) == 3:
            s = "".join(ch * 2 for ch in s)
        if len(s) >= 6:
            try:
                return (int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16))
            except ValueError:
                pass
    return default


def _resolve_align(align) -> tuple[float, float]:
    if isinstance(align, (list, tuple)) and len(align) >= 2:
        try:
            fx = max(0.0, min(1.0, float(align[0])))
            fy = max(0.0, min(1.0, float(align[1])))
            return fx, fy
        except (TypeError, ValueError):
            pass
    if isinstance(align, str):
        key = align.strip().lower()
        if key in ALIGN_PRESETS:
            return ALIGN_PRESETS[key]
    return ALIGN_PRESETS["auto"]


def _fit_contain(img: Image.Image, box_w: int, box_h: int) -> Image.Image:
    scale = min(box_w / max(1, img.width), box_h / max(1, img.height))
    new_size = (max(1, int(round(img.width * scale))), max(1, int(round(img.height * scale))))
    return img.resize(new_size, Image.Resampling.LANCZOS)


def _fit_cover(img: Image.Image, box_w: int, box_h: int, align="auto") -> Image.Image:
    box_w = max(1, int(round(box_w)))
    box_h = max(1, int(round(box_h)))
    scale = max(box_w / max(1, img.width), box_h / max(1, img.height))
    rw = max(box_w, int(math.ceil(img.width * scale)))
    rh = max(box_h, int(math.ceil(img.height * scale)))
    resized = img.resize((rw, rh), Image.Resampling.LANCZOS)
    fx, fy = _resolve_align(align)
    # When image matches or barely exceeds target height horizontally, preserve upper third on "auto"
    left = max(0, min(rw - box_w, int(round((rw - box_w) * fx))))
    top = max(0, min(rh - box_h, int(round((rh - box_h) * fy))))
    return resized.crop((left, top, left + box_w, top + box_h))


def _count_spec_slots(layout_spec: dict) -> tuple[int, int]:
    rows = layout_spec.get("rows") or []
    base_count = 0
    for row in rows:
        for col in row.get("cols") or []:
            stack = col.get("stack")
            base_count += len(stack) if isinstance(stack, list) and stack else 1
    insets = layout_spec.get("insets") or []
    return base_count, len(insets)


def _build_dynamic_tankobon_spec(n: int) -> tuple[str, dict]:
    if n == 1:
        return "tankobon-auto", {"rows": [{"height": 1.0, "cols": [{"width": 1.0}]}]}
    if n == 2:
        return "tankobon-auto", {"rows": [{"height": 1.0, "cols": [{"width": 0.36}, {"width": 0.64}]}]}
    if n == 3:
        return "tankobon-auto", {
            "rows": [
                {"height": 0.32, "cols": [{"width": 1.0}]},
                {"height": 0.68, "cols": [{"width": 0.42}, {"width": 0.58}]},
            ]
        }
    auto_map = {
        4: "tankobon-4-focus",
        5: "tankobon-5-drama",
        6: "tankobon-6-story",
        7: "tankobon-7-epic",
    }
    if n in auto_map:
        name = auto_map[n]
        return name, copy.deepcopy(TANKOBON_PRESETS[name])

    # >= 8 panels: build dynamic 4-tier asymmetric tankobon page
    ratios = [0.23, 0.27, 0.27, 0.23]
    counts = [2, 2, 2, 2]
    rem = n - 8
    tier_order = [1, 2, 0, 3]
    idx = 0
    while rem > 0:
        counts[tier_order[idx % 4]] += 1
        rem -= 1
        idx += 1

    width_patterns = {
        1: [1.0],
        2: [1.38, 1.0],
        3: [1.28, 1.0, 1.0],
        4: [1.2, 1.0, 1.15, 0.95],
    }
    rows = []
    for r_i, (rh, cnt) in enumerate(zip(ratios, counts)):
        if cnt in width_patterns:
            ws = list(width_patterns[cnt])
            if r_i % 2 == 1:
                ws.reverse()
            cols = [{"width": w} for w in ws]
        else:
            # Split excess into stacked side panel
            extra = cnt - 2
            cols = [
                {"width": 0.55},
                {"width": 0.45, "stack": [{"height": 1.0} for _ in range(extra + 1)]},
            ]
        rows.append({"height": rh, "cols": cols})
    return "tankobon-auto", {"rows": rows}


def _resolve_tankobon_spec(layout: str, n_panels: int, raw_spec: dict | None) -> tuple[str, dict]:
    if layout == "custom":
        if not isinstance(raw_spec, dict) or not raw_spec.get("rows"):
            raise ValueError("layout 'custom' requires a non-empty layoutSpec with 'rows'")
        spec = copy.deepcopy(raw_spec)
        base_cnt, inset_cnt = _count_spec_slots(spec)
        total = base_cnt + inset_cnt
        if total != n_panels:
            raise ValueError(f"custom layoutSpec defines {total} slots ({base_cnt} base + {inset_cnt} inset), but {n_panels} panels were provided")
        return "custom", spec

    if layout in TANKOBON_PRESETS:
        spec = copy.deepcopy(TANKOBON_PRESETS[layout])
        base_cnt, inset_cnt = _count_spec_slots(spec)
        if base_cnt + inset_cnt == n_panels:
            return layout, spec
        # Auto-adapt gracefully if panel count does not match the named preset
        return _build_dynamic_tankobon_spec(n_panels)

    # tankobon-auto
    return _build_dynamic_tankobon_spec(n_panels)


def _lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def _lerp_pt(p0: tuple[float, float], p1: tuple[float, float], t: float) -> tuple[float, float]:
    return (_lerp(p0[0], p1[0], t), _lerp(p0[1], p1[1], t))


def _clamp_safe_rect(poly: list[tuple[float, float]]) -> tuple[float, float, float, float]:
    # poly = [TL, TR, BR, BL]
    min_x = min(pt[0] for pt in poly)
    max_x = max(pt[0] for pt in poly)
    min_y = min(pt[1] for pt in poly)
    max_y = max(pt[1] for pt in poly)
    sx0 = max(poly[0][0], poly[3][0])
    sx1 = min(poly[1][0], poly[2][0])
    sy0 = max(poly[0][1], poly[1][1])
    sy1 = min(poly[3][1], poly[2][1])
    bw = max(1.0, max_x - min_x)
    bh = max(1.0, max_y - min_y)
    if (sx1 - sx0) < bw * 0.45 or (sy1 - sy0) < bh * 0.45:
        sx0 = min_x + bw * 0.08
        sx1 = max_x - bw * 0.08
        sy0 = min_y + bh * 0.08
        sy1 = max_y - bh * 0.08
    return sx0, sy0, max(1.0, sx1 - sx0), max(1.0, sy1 - sy0)


def _mirror_poly_x(poly: list[tuple[float, float]], page_w: float, bled_edges: set[int]) -> tuple[list[tuple[float, float]], set[int]]:
    # Canonical clockwise: 0=TL, 1=TR, 2=BR, 3=BL (edges: 0=top, 1=right, 2=bottom, 3=left)
    tl, tr, br, bl = poly
    mirrored = [
        (page_w - tr[0], tr[1]),  # new TL <- old TR
        (page_w - tl[0], tl[1]),  # new TR <- old TL
        (page_w - bl[0], bl[1]),  # new BR <- old BL
        (page_w - br[0], br[1]),  # new BL <- old BR
    ]
    edge_map = {0: 0, 1: 3, 2: 2, 3: 1}
    new_bled = {edge_map[e] for e in bled_edges if e in edge_map}
    return mirrored, new_bled


def _normalize_bleed_edges(raw_bleed, row_idx: int, num_rows: int, col_idx: int, num_cols: int, stack_idx: int = 0, stack_len: int = 1, global_bleed: bool = False) -> set[int]:
    # Edges: 0=top, 1=right, 2=bottom, 3=left
    edges = set()
    if global_bleed:
        if row_idx == 0 and stack_idx == 0:
            edges.add(0)
        if row_idx == num_rows - 1 and stack_idx == stack_len - 1:
            edges.add(2)
        if col_idx == 0:
            edges.add(3)
        if col_idx == num_cols - 1:
            edges.add(1)
    if raw_bleed is True:
        if row_idx == 0 and stack_idx == 0:
            edges.add(0)
        if row_idx == num_rows - 1 and stack_idx == stack_len - 1:
            edges.add(2)
        if col_idx == 0:
            edges.add(3)
        if col_idx == num_cols - 1:
            edges.add(1)
    elif isinstance(raw_bleed, (list, tuple)):
        name_map = {"top": 0, "right": 1, "bottom": 2, "left": 3}
        for item in raw_bleed:
            idx = name_map.get(str(item).strip().lower())
            if idx is not None:
                edges.add(idx)
    elif isinstance(raw_bleed, str):
        name_map = {"top": 0, "right": 1, "bottom": 2, "left": 3}
        idx = name_map.get(raw_bleed.strip().lower())
        if idx is not None:
            edges.add(idx)
    return edges


def _render_tankobon(images: list[Image.Image], spec: dict, cfg: dict):
    page_w = max(400, int(spec.get("pageWidth") or cfg["page_w"]))
    page_h = max(400, int(spec.get("pageHeight") or cfg["page_h"]))
    global_bleed = bool(spec.get("bleed", cfg["bleed"]))
    margin = 0 if global_bleed else max(0, int(spec.get("margin") if spec.get("margin") is not None else cfg["margin"]))
    row_gutter = max(4, int(spec.get("rowGutter") if spec.get("rowGutter") is not None else cfg["row_gutter"]))
    col_gutter = max(2, int(spec.get("colGutter") if spec.get("colGutter") is not None else cfg["col_gutter"]))
    border = max(0, int(spec.get("border") if spec.get("border") is not None else cfg["border"]))
    reading_order = str(spec.get("readingOrder") or cfg["reading_order"]).strip().lower()
    if reading_order not in ("ltr", "rtl"):
        reading_order = "ltr"
    paper_color = _parse_color(spec.get("paperColor") or cfg["paper_color"], default=(255, 255, 255))
    border_color = _parse_color(spec.get("borderColor"), default=(20, 20, 24))
    panel_aligns = cfg["panel_aligns"] or []

    rows = spec.get("rows") or []
    num_rows = len(rows)
    if num_rows == 0:
        raise ValueError("Tankobon spec must contain at least one row")

    inner_x0 = float(margin)
    inner_x1 = float(page_w - margin)
    inner_w = max(10.0, inner_x1 - inner_x0)
    inner_y0 = float(margin)
    inner_y1 = float(page_h - margin)
    inner_h = max(10.0, inner_y1 - inner_y0)

    usable_h = max(10.0, inner_h - max(0, num_rows - 1) * row_gutter)
    r_weights = [max(0.05, float(r.get("height") or 1.0)) for r in rows]
    r_total = sum(r_weights)
    r_heights = [usable_h * (w / r_total) for w in r_weights]

    # Build row top/bottom boundary lines across x in [inner_x0, inner_x1]
    row_boundaries = []
    y_cur = inner_y0
    for r_idx, rh in enumerate(r_heights):
        y_top_base = y_cur
        y_bot_base = (inner_y1 if r_idx == num_rows - 1 else y_cur + rh)
        row_boundaries.append([y_top_base, y_top_base, y_bot_base, y_bot_base])  # [topL, topR, botL, botR]
        y_cur = y_bot_base + row_gutter

    for r_idx in range(num_rows - 1):
        raw_dy = float(rows[r_idx].get("bottomSlant") or 0.0)
        max_dy = 0.18 * min(r_heights[r_idx], r_heights[r_idx + 1])
        dy = max(-max_dy, min(max_dy, raw_dy))
        cos_theta = inner_w / max(1.0, math.hypot(inner_w, 2.0 * dy))
        dy_shift = row_gutter / max(0.5, cos_theta)
        y_mid = (row_boundaries[r_idx][2] + row_boundaries[r_idx + 1][0]) * 0.5
        row_boundaries[r_idx][2] = y_mid - dy_shift * 0.5 - dy
        row_boundaries[r_idx][3] = y_mid - dy_shift * 0.5 + dy
        row_boundaries[r_idx + 1][0] = y_mid + dy_shift * 0.5 - dy
        row_boundaries[r_idx + 1][1] = y_mid + dy_shift * 0.5 + dy

    def row_y_at(r_idx: int, is_bottom: bool, x: float) -> float:
        t = (x - inner_x0) / inner_w
        b = row_boundaries[r_idx]
        return _lerp(b[2], b[3], t) if is_bottom else _lerp(b[0], b[1], t)

    # Construct panels in logical story reading order
    base_slots = []
    panel_idx = 0
    for r_idx, row in enumerate(rows):
        cols = row.get("cols") or [{"width": 1.0}]
        num_cols = len(cols)
        usable_w = max(10.0, inner_w - max(0, num_cols - 1) * col_gutter)
        c_weights = [max(0.05, float(c.get("width") or 1.0)) for c in cols]
        c_total = sum(c_weights)
        c_widths = [usable_w * (w / c_total) for w in c_weights]

        # Compute column x bounds along row top and bottom edges
        col_x_spans = []  # list of (top_xL, top_xR, bot_xL, bot_xR)
        x_cur = inner_x0
        left_top = inner_x0
        left_bot = inner_x0
        for c_idx, cw in enumerate(c_widths):
            if c_idx == num_cols - 1:
                right_top = inner_x1
                right_bot = inner_x1
            else:
                x_mid = x_cur + cw + col_gutter * 0.5
                raw_dx = float(cols[c_idx].get("colSlant") or 0.0)
                max_dx = 0.22 * min(c_widths[c_idx], c_widths[c_idx + 1])
                dx = max(-max_dx, min(max_dx, raw_dx))
                tx_mid = x_mid + dx
                bx_mid = x_mid - dx
                ty_mid = row_y_at(r_idx, False, tx_mid)
                by_mid = row_y_at(r_idx, True, bx_mid)
                half_gx = (col_gutter * 0.5) * math.hypot(bx_mid - tx_mid, by_mid - ty_mid) / max(1.0, abs(by_mid - ty_mid))
                right_top = tx_mid - half_gx
                right_bot = bx_mid - half_gx
                next_left_top = tx_mid + half_gx
                next_left_bot = bx_mid + half_gx
            col_x_spans.append((left_top, right_top, left_bot, right_bot))
            if c_idx < num_cols - 1:
                left_top = next_left_top
                left_bot = next_left_bot
                x_cur += cw + col_gutter

        for c_idx, col in enumerate(cols):
            txL, txR, bxL, bxR = col_x_spans[c_idx]
            pt_TL = (txL, row_y_at(r_idx, False, txL))
            pt_TR = (txR, row_y_at(r_idx, False, txR))
            pt_BR = (bxR, row_y_at(r_idx, True, bxR))
            pt_BL = (bxL, row_y_at(r_idx, True, bxL))

            stack = col.get("stack")
            if isinstance(stack, list) and len(stack) > 0:
                s_len = len(stack)
                s_weights = [max(0.05, float(st.get("height") or 1.0)) for st in stack]
                s_total = sum(s_weights)
                col_avg_h = ((pt_BL[1] - pt_TL[1]) + (pt_BR[1] - pt_TR[1])) * 0.5
                sub_gutter = min(row_gutter, max(6.0, row_gutter * 0.58))
                sub_gap_t = min(0.12, sub_gutter / max(1.0, col_avg_h))
                usable_t = max(0.2, 1.0 - (s_len - 1) * sub_gap_t)
                t_cur = 0.0
                for s_idx, st in enumerate(stack):
                    t_top = t_cur
                    t_bot = 1.0 if s_idx == s_len - 1 else t_cur + usable_t * (s_weights[s_idx] / s_total)
                    sub_poly = [
                        _lerp_pt(pt_TL, pt_BL, t_top),
                        _lerp_pt(pt_TR, pt_BR, t_top),
                        _lerp_pt(pt_TR, pt_BR, t_bot),
                        _lerp_pt(pt_TL, pt_BL, t_bot),
                    ]
                    bled = _normalize_bleed_edges(
                        st.get("bleed") if st.get("bleed") is not None else col.get("bleed"),
                        r_idx, num_rows, c_idx, num_cols, s_idx, s_len, global_bleed,
                    )
                    align = panel_aligns[panel_idx] if panel_idx < len(panel_aligns) else (st.get("align") or col.get("align") or "auto")
                    base_slots.append((panel_idx, sub_poly, bled, align))
                    panel_idx += 1
                    t_cur = t_bot + sub_gap_t
            else:
                bled = _normalize_bleed_edges(col.get("bleed"), r_idx, num_rows, c_idx, num_cols, 0, 1, global_bleed)
                align = panel_aligns[panel_idx] if panel_idx < len(panel_aligns) else (col.get("align") or "auto")
                base_slots.append((panel_idx, [pt_TL, pt_TR, pt_BR, pt_BL], bled, align))
                panel_idx += 1

    # Apply per-edge bleed extensions & RTL horizontal reflection
    processed_base = []
    for p_idx, poly, bled, align in base_slots:
        p = list(poly)
        if 0 in bled:
            p[0] = (p[0][0], 0.0)
            p[1] = (p[1][0], 0.0)
        if 2 in bled:
            p[2] = (p[2][0], float(page_h))
            p[3] = (p[3][0], float(page_h))
        if 3 in bled:
            p[0] = (0.0, p[0][1])
            p[3] = (0.0, p[3][1])
        if 1 in bled:
            p[1] = (float(page_w), p[1][1])
            p[2] = (float(page_w), p[2][1])
        if reading_order == "rtl":
            p, bled = _mirror_poly_x(p, float(page_w), bled)
        processed_base.append((p_idx, p, bled, align))

    canvas = Image.new("RGB", (page_w, page_h), paper_color)
    S = 2
    border_layer = Image.new("RGBA", (page_w * S, page_h * S), (0, 0, 0, 0))
    border_draw = ImageDraw.Draw(border_layer)

    panel_boxes_norm = [None] * len(images)
    panel_boxes_px = [None] * len(images)

    for p_idx, poly, bled, align in processed_base:
        if p_idx >= len(images):
            break
        im = images[p_idx]
        min_x = max(0, int(math.floor(min(pt[0] for pt in poly))))
        min_y = max(0, int(math.floor(min(pt[1] for pt in poly))))
        max_x = min(page_w, int(math.ceil(max(pt[0] for pt in poly))))
        max_y = min(page_h, int(math.ceil(max(pt[1] for pt in poly))))
        bw = max(1, max_x - min_x)
        bh = max(1, max_y - min_y)

        fitted = _fit_cover(im, bw, bh, align=align)
        mask_2x = Image.new("L", (bw * S, bh * S), 0)
        mask_draw = ImageDraw.Draw(mask_2x)
        local_pts_2x = [((pt[0] - min_x) * S, (pt[1] - min_y) * S) for pt in poly]
        mask_draw.polygon(local_pts_2x, fill=255)
        mask_1x = mask_2x.resize((bw, bh), Image.Resampling.LANCZOS)
        canvas.paste(fitted, (min_x, min_y), mask_1x)

        if border > 0:
            pts_2x = [(pt[0] * S, pt[1] * S) for pt in poly]
            stroke_2x = max(2, border * S)
            rgba_border = (*border_color, 255)
            for edge_i in range(4):
                if edge_i in bled:
                    continue
                a = pts_2x[edge_i]
                b = pts_2x[(edge_i + 1) % 4]
                border_draw.line([a, b], fill=rgba_border, width=stroke_2x, joint="curve")
                # Clean miter corner dots to prevent tiny corner notches on acute angles
                r = stroke_2x * 0.45
                border_draw.ellipse([a[0] - r, a[1] - r, a[0] + r, a[1] + r], fill=rgba_border)
                border_draw.ellipse([b[0] - r, b[1] - r, b[0] + r, b[1] + r], fill=rgba_border)

        sx0, sy0, sw, sh = _clamp_safe_rect(poly)
        panel_boxes_px[p_idx] = (int(round(sx0)), int(round(sy0)), int(round(sw)), int(round(sh)))
        panel_boxes_norm[p_idx] = {
            "panel": p_idx + 1,
            "x": round(sx0 / page_w, 4),
            "y": round(sy0 / page_h, 4),
            "w": round(sw / page_w, 4),
            "h": round(sh / page_h, 4),
            "cx": round((sx0 + sw * 0.5) / page_w, 4),
            "cy": round((sy0 + sh * 0.5) / page_h, 4),
            "isInset": False,
        }

    if border > 0:
        border_1x = border_layer.resize((page_w, page_h), Image.Resampling.LANCZOS)
        rgba_canvas = canvas.convert("RGBA")
        rgba_canvas.alpha_composite(border_1x)
        canvas = rgba_canvas.convert("RGB")

    # Draw overlapping inset panels AFTER base panels & base borders
    insets = spec.get("insets") or []
    inset_start_idx = len(processed_base)
    for k, inset in enumerate(insets):
        p_idx = inset_start_idx + k
        if p_idx >= len(images):
            break
        im = images[p_idx]
        ix = float(inset.get("x", 0.68))
        iy = float(inset.get("y", 0.72))
        iw = float(inset.get("w", 0.26))
        ih = float(inset.get("h", 0.22))
        if reading_order == "rtl":
            ix = 1.0 - ix - iw

        px0 = max(4, min(page_w - 40, int(round(ix * page_w if ix <= 1.0 else ix))))
        py0 = max(4, min(page_h - 40, int(round(iy * page_h if iy <= 1.0 else iy))))
        pw = max(32, min(page_w - px0 - 4, int(round(iw * page_w if iw <= 1.0 else iw))))
        ph = max(32, min(page_h - py0 - 4, int(round(ih * page_h if ih <= 1.0 else ih))))
        halo = max(0, int(inset.get("halo", 10)))
        in_border = max(0, int(inset.get("border", border or 4)))
        align = panel_aligns[p_idx] if p_idx < len(panel_aligns) else (inset.get("align") or "auto")

        # Soft shadow + opaque paper halo separating inset from underlying climax panel
        if halo > 0:
            sh_rgba = canvas.convert("RGBA")
            sh_ov = Image.new("RGBA", (page_w, page_h), (0, 0, 0, 0))
            sh_d = ImageDraw.Draw(sh_ov)
            sh_d.rectangle(
                [px0 - halo + 5, py0 - halo + 6, px0 + pw + halo + 5, py0 + ph + halo + 6],
                fill=(0, 0, 0, 46),
            )
            sh_rgba.alpha_composite(sh_ov)
            canvas = sh_rgba.convert("RGB")
            draw_h = ImageDraw.Draw(canvas)
            draw_h.rectangle([px0 - halo, py0 - halo, px0 + pw + halo, py0 + ph + halo], fill=paper_color)

        fitted = _fit_cover(im, pw, ph, align=align)
        canvas.paste(fitted, (px0, py0))
        if in_border > 0:
            draw_b = ImageDraw.Draw(canvas)
            draw_b.rectangle([px0, py0, px0 + pw - 1, py0 + ph - 1], outline=border_color, width=in_border)

        panel_boxes_px[p_idx] = (px0, py0, pw, ph)
        panel_boxes_norm[p_idx] = {
            "panel": p_idx + 1,
            "x": round(px0 / page_w, 4),
            "y": round(py0 / page_h, 4),
            "w": round(pw / page_w, 4),
            "h": round(ph / page_h, 4),
            "cx": round((px0 + pw * 0.5) / page_w, 4),
            "cy": round((py0 + ph * 0.5) / page_h, 4),
            "isInset": True,
        }

    return (
        canvas,
        reading_order,
        [b for b in panel_boxes_norm if b is not None],
        [b for b in panel_boxes_px if b is not None],
    )


def stitch_comic_page(
    panel_image_paths,
    layout: str = "tankobon-auto",
    out_path: str = "comic_page.png",
    page_w: int = 1600,
    page_h: int = 2400,
    margin: int | None = None,
    gutter: int = 16,
    row_gutter: int = 28,
    col_gutter: int = 14,
    border: int | None = None,
    reading_order: str = "ltr",
    layout_spec: dict | None = None,
    panel_aligns: list | None = None,
    bleed: bool = False,
    paper_color=(255, 255, 255),
    dialogues=None,
    font_path: str | None = None,
    font_size: int = 24,
) -> dict:
    paths = [Path(p).resolve() for p in panel_image_paths]
    if not paths:
        raise ValueError("at least one panel image is required")
    for p in paths:
        if not p.is_file():
            raise ValueError(f"panel image not found: {p}")

    requested_layout = str(layout or "tankobon-auto").strip().lower()
    if requested_layout not in COMIC_LAYOUTS:
        raise ValueError(f"unknown layout: {requested_layout}, allowed: {', '.join(sorted(COMIC_LAYOUTS))}")

    images = [Image.open(p).convert("RGB") for p in paths]
    panel_boxes_px = []
    panel_boxes_norm = []
    actual_layout = requested_layout
    eff_reading_order = str(reading_order or "ltr").strip().lower()
    if eff_reading_order not in ("ltr", "rtl"):
        eff_reading_order = "ltr"

    if requested_layout in LEGACY_LAYOUTS:
        expected_counts = {
            "4koma": 4,
            "vertical-3": 3,
            "grid-2x2": 4,
            "manga-classic": 4,
        }
        if len(paths) != expected_counts[requested_layout]:
            raise ValueError(f"layout '{requested_layout}' requires exactly {expected_counts[requested_layout]} panels, but {len(paths)} were provided")

        leg_margin = 40 if margin is None else int(margin)
        leg_border = 2 if border is None else int(border)

        if requested_layout in ("4koma", "vertical-3"):
            n = len(images)
            cell_w = page_w - 2 * leg_margin
            aspect = images[0].height / images[0].width
            row_h = int(cell_w * aspect)
            actual_h = 2 * leg_margin + n * row_h + (n - 1) * gutter
            canvas = Image.new("RGB", (page_w, actual_h), "white")
            draw = ImageDraw.Draw(canvas)
            y = leg_margin
            for img in images:
                fitted = _fit_contain(img, cell_w, row_h)
                ox = leg_margin + (cell_w - fitted.width) // 2
                oy = y + (row_h - fitted.height) // 2
                canvas.paste(fitted, (ox, oy))
                panel_boxes_px.append((ox, oy, fitted.width, fitted.height))
                if leg_border > 0:
                    draw.rectangle([ox - leg_border, oy - leg_border, ox + fitted.width + leg_border - 1, oy + fitted.height + leg_border - 1], outline=(0, 0, 0), width=leg_border)
                y += row_h + gutter
        elif requested_layout == "grid-2x2":
            cols, rows = 2, 2
            cell_w = (page_w - 2 * leg_margin - gutter) // 2
            aspect = images[0].height / images[0].width
            cell_h = int(cell_w * aspect)
            actual_h = 2 * leg_margin + rows * cell_h + gutter
            canvas = Image.new("RGB", (page_w, actual_h), "white")
            draw = ImageDraw.Draw(canvas)
            for idx, img in enumerate(images[:4]):
                r, c = divmod(idx, cols)
                x = leg_margin + c * (cell_w + gutter)
                y = leg_margin + r * (cell_h + gutter)
                fitted = _fit_contain(img, cell_w, cell_h)
                ox = x + (cell_w - fitted.width) // 2
                oy = y + (cell_h - fitted.height) // 2
                canvas.paste(fitted, (ox, oy))
                panel_boxes_px.append((ox, oy, fitted.width, fitted.height))
                if leg_border > 0:
                    draw.rectangle([ox - leg_border, oy - leg_border, ox + fitted.width + leg_border - 1, oy + fitted.height + leg_border - 1], outline=(0, 0, 0), width=leg_border)
        else:  # manga-classic
            row_specs = [([images[0]], 1), ([images[1], images[2]], 2), ([images[3]], 1)]
            row_heights = []
            for p_imgs, cols in row_specs:
                cell_w = (page_w - 2 * leg_margin - (cols - 1) * gutter) // cols
                h_candidates = [int(cell_w * im.height / im.width) for im in p_imgs]
                row_heights.append(min(h_candidates) if cols > 1 else h_candidates[0])
            actual_h = 2 * leg_margin + sum(row_heights) + (len(row_specs) - 1) * gutter
            canvas = Image.new("RGB", (page_w, actual_h), "white")
            draw = ImageDraw.Draw(canvas)
            y = leg_margin
            for (p_imgs, cols), rh in zip(row_specs, row_heights):
                cell_w = (page_w - 2 * leg_margin - (cols - 1) * gutter) // cols
                x = leg_margin
                for im in p_imgs:
                    fitted = _fit_contain(im, cell_w, rh)
                    ox = x + (cell_w - fitted.width) // 2
                    oy = y + (rh - fitted.height) // 2
                    canvas.paste(fitted, (ox, oy))
                    panel_boxes_px.append((ox, oy, fitted.width, fitted.height))
                    if leg_border > 0:
                        draw.rectangle([ox - leg_border, oy - leg_border, ox + fitted.width + leg_border - 1, oy + fitted.height + leg_border - 1], outline=(0, 0, 0), width=leg_border)
                    x += cell_w + gutter
                y += rh + gutter

        for idx, (ox, oy, pw, ph) in enumerate(panel_boxes_px):
            panel_boxes_norm.append({
                "panel": idx + 1,
                "x": round(ox / page_w, 4),
                "y": round(oy / actual_h, 4),
                "w": round(pw / page_w, 4),
                "h": round(ph / actual_h, 4),
                "cx": round((ox + pw * 0.5) / page_w, 4),
                "cy": round((oy + ph * 0.5) / actual_h, 4),
                "isInset": False,
            })
    else:
        actual_layout, spec = _resolve_tankobon_spec(requested_layout, len(images), layout_spec)
        canvas, eff_reading_order, panel_boxes_norm, panel_boxes_px = _render_tankobon(
            images,
            spec,
            {
                "page_w": int(page_w or 1600),
                "page_h": int(page_h or 2400),
                "margin": 44 if margin is None else int(margin),
                "row_gutter": int(row_gutter if row_gutter is not None else 28),
                "col_gutter": int(col_gutter if col_gutter is not None else 14),
                "border": 4 if border is None else int(border),
                "reading_order": eff_reading_order,
                "panel_aligns": panel_aligns,
                "bleed": bleed,
                "paper_color": paper_color,
            },
        )

    if dialogues:
        draw = ImageDraw.Draw(canvas)
        bubble_font = get_default_font(size=font_size, font_path=font_path)
        for idx, box in enumerate(panel_boxes_px):
            if idx < len(dialogues) and dialogues[idx]:
                d_val = dialogues[idx]
                text_str = d_val if isinstance(d_val, str) else d_val.get("text", "")
                pos_str = d_val.get("pos", "top-right" if idx % 2 == 0 else "top-left") if isinstance(d_val, dict) else ("top-right" if idx % 2 == 0 else "top-left")
                render_speech_bubble(draw, text_str, box[0], box[1], box[2], box[3], pos=pos_str, font=bubble_font)

    out = Path(out_path).resolve()
    out.parent.mkdir(parents=True, exist_ok=True)

    meta_payload = {
        "layout": actual_layout,
        "requestedLayout": requested_layout,
        "readingOrder": eff_reading_order,
        "width": canvas.width,
        "height": canvas.height,
        "panelCount": len(panel_boxes_norm),
        "panelBoxes": panel_boxes_norm,
    }
    pnginfo = PngImagePlugin.PngInfo()
    pnginfo.add_text("NAI5_ComicLayout", json.dumps(meta_payload, ensure_ascii=False))
    canvas.save(out, format="PNG", pnginfo=pnginfo)

    return {
        "ok": True,
        "filePath": str(out).replace("\\", "/"),
        "layout": actual_layout,
        "requestedLayout": requested_layout,
        "readingOrder": eff_reading_order,
        "width": canvas.width,
        "height": canvas.height,
        "panelCount": len(panel_boxes_norm),
        "panelBoxes": panel_boxes_norm,
    }


def main():
    parser = argparse.ArgumentParser(description="Stitch panel PNGs into a tankobon manga or comic page.")
    parser.add_argument("--panels", nargs="+", default=None, help="Panel image file paths")
    parser.add_argument("--layout", default="tankobon-auto", choices=sorted(COMIC_LAYOUTS))
    parser.add_argument("--out", default="comic_page.png", help="Output PNG file path")
    parser.add_argument("--dialogues", nargs="*", default=None, help="Optional legacy dialogue lines per panel")
    parser.add_argument("--page-w", "--page-width", dest="page_w", type=int, default=1600)
    parser.add_argument("--page-h", "--page-height", dest="page_h", type=int, default=2400)
    parser.add_argument("--margin", type=int, default=None)
    parser.add_argument("--gutter", type=int, default=16)
    parser.add_argument("--row-gutter", type=int, default=28)
    parser.add_argument("--col-gutter", type=int, default=14)
    parser.add_argument("--border", type=int, default=None)
    parser.add_argument("--reading-order", choices=("ltr", "rtl"), default="ltr")
    parser.add_argument("--bleed", action="store_true")
    parser.add_argument("--font-size", type=int, default=24)
    parser.add_argument("--font-path", default=None)
    parser.add_argument("--spec", default="", help="JSON spec string")
    parser.add_argument("--spec-stdin", action="store_true", help="Read UTF-8 JSON spec from stdin")
    parser.add_argument("--json", dest="emit_json", action="store_true", help="Emit JSON result to stdout")
    args = parser.parse_args()

    if args.spec_stdin or args.spec:
        raw_spec = sys.stdin.buffer.read().decode("utf-8") if args.spec_stdin else args.spec
        spec = json.loads(raw_spec) if raw_spec.strip() else {}
        res = stitch_comic_page(
            spec.get("panels") or args.panels or [],
            layout=spec.get("layout") or args.layout,
            out_path=spec.get("outPath") or args.out,
            page_w=int(spec.get("pageWidth") or args.page_w),
            page_h=int(spec.get("pageHeight") or args.page_h),
            margin=spec.get("margin") if spec.get("margin") is not None else args.margin,
            gutter=int(spec.get("gutter") if spec.get("gutter") is not None else args.gutter),
            row_gutter=int(spec.get("rowGutter") if spec.get("rowGutter") is not None else args.row_gutter),
            col_gutter=int(spec.get("colGutter") if spec.get("colGutter") is not None else args.col_gutter),
            border=spec.get("border") if spec.get("border") is not None else args.border,
            reading_order=spec.get("readingOrder") or args.reading_order,
            layout_spec=spec.get("layoutSpec"),
            panel_aligns=spec.get("panelAligns"),
            bleed=bool(spec.get("bleed", args.bleed)),
            paper_color=spec.get("paperColor") or (255, 255, 255),
            dialogues=spec.get("dialogues") or args.dialogues,
            font_path=spec.get("fontPath") or args.font_path,
            font_size=int(spec.get("fontSize") or args.font_size),
        )
        sys.stdout.buffer.write((json.dumps(res, ensure_ascii=False) + "\n").encode("utf-8"))
        return

    if not args.panels:
        raise ValueError("--panels or --spec-stdin is required")

    res = stitch_comic_page(
        args.panels,
        layout=args.layout,
        out_path=args.out,
        page_w=args.page_w,
        page_h=args.page_h,
        margin=args.margin,
        gutter=args.gutter,
        row_gutter=args.row_gutter,
        col_gutter=args.col_gutter,
        border=args.border,
        reading_order=args.reading_order,
        bleed=args.bleed,
        dialogues=args.dialogues,
        font_path=args.font_path,
        font_size=args.font_size,
    )
    if args.emit_json:
        sys.stdout.buffer.write((json.dumps(res, ensure_ascii=False) + "\n").encode("utf-8"))
    else:
        print(res["filePath"])


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        sys.stderr.write(f"Error: {exc}\n")
        sys.exit(1)
