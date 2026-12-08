#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Single-page comic vector lettering & SFX compositor using Pillow (2x supersampled).
Reads a full-page comic PNG and UTF-8 JSON bubble specs (--spec-stdin or --spec),
renders speech/thought/shout/narration bubbles and rotated SFX with CJK vertical
and horizontal layout, avoids busy edge regions, preserves NAI PNG metadata,
and writes the lettered PNG.
"""

import argparse
import json
import math
import os
import re
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageFont, PngImagePlugin

CJK_RE = re.compile(r"[\u4e00-\u9fff\u3040-\u30ff\u3400-\u4dbf\uff00-\uffef]")

VERTICAL_PUNCT_MAP = {
    "「": "﹁",
    "」": "﹂",
    "『": "﹃",
    "』": "﹄",
    "（": "︵",
    "）": "︶",
    "(": "︵",
    ")": "︶",
    "—": "︱",
    "―": "︱",
    "…": "︙",
    "【": "︻",
    "】": "︼",
    "《": "︽",
    "》": "︾",
    "〈": "︿",
    "〉": "﹀",
    "[": "﹇",
    "]": "﹈",
}

ROTATE_90_VERTICAL_CHARS = set("~～〜〰")
ROTATE_FALLBACK_MAP = {
    "︙": "…",
    "︱": "—",
}
SAFE_CHAR_FALLBACKS = {
    "⋮": "︙",
    "≀": "～",
}

TOP_RIGHT_SHIFT_PUNCT = set("，。、,.")

DIALOGUE_FONT_CANDIDATES = [
    r"C:\Windows\Fonts\Noto Sans SC Bold (TrueType).otf",
    r"C:\Windows\Fonts\msyhbd.ttc",
    r"C:\Windows\Fonts\Noto Sans SC Medium (TrueType).otf",
    r"C:\Windows\Fonts\msyh.ttc",
    r"C:\Windows\Fonts\simhei.ttf",
    r"C:\Windows\Fonts\NotoSerifSC-VF.ttf",
    r"C:\Windows\Fonts\seguisym.ttf",
    "/System/Library/Fonts/PingFang.ttc",
    "/System/Library/Fonts/STHeiti Medium.ttc",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
    "/usr/share/fonts/truetype/noto/NotoSansCJK-Bold.ttc",
    "/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc",
    "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc",
]

SFX_FONT_CANDIDATES = [
    r"C:\Windows\Fonts\Noto Sans SC Bold (TrueType).otf",
    r"C:\Windows\Fonts\msyhbd.ttc",
    r"C:\Windows\Fonts\Noto Sans SC Medium (TrueType).otf",
    r"C:\Windows\Fonts\simhei.ttf",
    r"C:\Windows\Fonts\NotoSerifSC-VF.ttf",
    r"C:\Windows\Fonts\seguisym.ttf",
    "/System/Library/Fonts/STHeiti Medium.ttc",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
    "/usr/share/fonts/truetype/noto/NotoSansCJK-Bold.ttc",
]

_FONT_OBJ_CACHE = {}
_NOTDEF_BYTES_CACHE = {}
_GLYPH_EXISTS_CACHE = {}


def _load_truetype(path: str, size: int):
    key = (path, size)
    if key in _FONT_OBJ_CACHE:
        return _FONT_OBJ_CACHE[key]
    try:
        font = ImageFont.truetype(path, size)
        _FONT_OBJ_CACHE[key] = font
        return font
    except Exception:
        return None


def resolve_font_chain(size: int, style: str = "speech", custom_path: str | None = None):
    candidates = []
    if custom_path:
        candidates.append(custom_path)
    if style in ("sfx", "shout"):
        env_sfx = os.environ.get("NAI5_COMIC_SFX_FONT")
        if env_sfx:
            candidates.append(env_sfx)
        env_font = os.environ.get("NAI5_COMIC_FONT")
        if env_font:
            candidates.append(env_font)
        candidates.extend(SFX_FONT_CANDIDATES)
        candidates.extend(DIALOGUE_FONT_CANDIDATES)
    else:
        env_font = os.environ.get("NAI5_COMIC_FONT")
        if env_font:
            candidates.append(env_font)
        candidates.extend(DIALOGUE_FONT_CANDIDATES)

    seen = set()
    chain = []
    for cand in candidates:
        if not cand or cand in seen or not os.path.isfile(cand):
            continue
        seen.add(cand)
        font = _load_truetype(cand, size)
        if font is not None:
            chain.append(font)

    if not chain:
        chain.append(ImageFont.load_default())
    return chain


def _render_glyph_sample(font, ch: str) -> bytes:
    im = Image.new("L", (44, 44), 0)
    d = ImageDraw.Draw(im)
    d.text((6, 6), ch, font=font, fill=255)
    return im.tobytes()


def font_has_glyph(font, ch: str) -> bool:
    if not ch or ch.isspace():
        return True
    fid = id(font)
    gkey = (fid, ch)
    if gkey in _GLYPH_EXISTS_CACHE:
        return _GLYPH_EXISTS_CACHE[gkey]
    if fid not in _NOTDEF_BYTES_CACHE:
        _NOTDEF_BYTES_CACHE[fid] = _render_glyph_sample(font, "\uffff")
    exists = _render_glyph_sample(font, ch) != _NOTDEF_BYTES_CACHE[fid]
    _GLYPH_EXISTS_CACHE[gkey] = exists
    return exists


def pick_font_for_char(font_chain: list, ch: str):
    """Return (font, char_to_draw, needs_rotate_90)."""
    for f in font_chain:
        if font_has_glyph(f, ch):
            return f, ch, False
    if ch in ROTATE_FALLBACK_MAP:
        orig = ROTATE_FALLBACK_MAP[ch]
        for f in font_chain:
            if font_has_glyph(f, orig):
                return f, orig, True
    if ch in SAFE_CHAR_FALLBACKS:
        alt = SAFE_CHAR_FALLBACKS[ch]
        for f in font_chain:
            if font_has_glyph(f, alt):
                return f, alt, False
    return font_chain[0], ch, False


def parse_hex_color(color_str: str | None, default=(24, 24, 27, 255)):
    if not color_str or not isinstance(color_str, str):
        return default
    s = color_str.strip().lstrip("#")
    if len(s) == 3:
        s = "".join(ch * 2 for ch in s)
    if len(s) == 6:
        try:
            r = int(s[0:2], 16)
            g = int(s[2:4], 16)
            b = int(s[4:6], 16)
            return (r, g, b, 255)
        except ValueError:
            return default
    if len(s) == 8:
        try:
            r = int(s[0:2], 16)
            g = int(s[2:4], 16)
            b = int(s[4:6], 16)
            a = int(s[6:8], 16)
            return (r, g, b, a)
        except ValueError:
            return default
    return default


def infer_direction(text: str, style: str, explicit_dir: str | None, default_dir: str | None):
    if explicit_dir in ("vertical", "horizontal"):
        return explicit_dir
    if default_dir in ("vertical", "horizontal") and style in ("speech", "thought"):
        return default_dir
    if style in ("narration", "sfx"):
        return "horizontal"
    if CJK_RE.search(text or ""):
        return "vertical"
    return "horizontal"


def _char_box(draw: ImageDraw.ImageDraw, ch: str, font):
    bbox = draw.textbbox((0, 0), ch, font=font)
    return max(1, bbox[2] - bbox[0]), max(1, bbox[3] - bbox[1]), bbox


def layout_vertical(text: str, font_chain: list, font_size: int, max_width_px: int | None):
    raw = str(text or "").replace("\r\n", "\n").strip()
    if not raw:
        raw = "…"
    paragraphs = [p for p in raw.split("\n") if p]
    if not paragraphs:
        paragraphs = [raw]

    columns = []
    for para in paragraphs:
        mapped = [VERTICAL_PUNCT_MAP.get(SAFE_CHAR_FALLBACKS.get(ch, ch), SAFE_CHAR_FALLBACKS.get(ch, ch)) for ch in para]
        n = len(mapped)
        if n <= 7:
            columns.append(mapped)
        else:
            target_rows = 8 if n <= 24 else 10
            ncols = max(2, math.ceil(n / target_rows))
            if max_width_px:
                max_cols = max(1, int(max_width_px // max(1, int(font_size * 1.18))))
                ncols = min(ncols, max_cols) if max_cols >= 1 else ncols
            per_col = max(1, math.ceil(n / ncols))
            for idx in range(0, n, per_col):
                columns.append(mapped[idx : idx + per_col])

    cell_w = max(int(round(font_size * 1.18)), font_size + 4)
    cell_h = max(int(round(font_size * 1.16)), font_size + 4)
    max_rows = max((len(c) for c in columns), default=1)
    text_w = len(columns) * cell_w
    text_h = max_rows * cell_h
    return {
        "mode": "vertical",
        "columns": columns,
        "cell_w": cell_w,
        "cell_h": cell_h,
        "text_w": text_w,
        "text_h": text_h,
    }


def _measure_horizontal_line(draw: ImageDraw.ImageDraw, line: str, font_chain: list) -> int:
    primary = font_chain[0]
    if all(font_has_glyph(primary, ch) for ch in line):
        bb = draw.textbbox((0, 0), line, font=primary)
        return max(1, bb[2] - bb[0])
    total = 0.0
    for ch in line:
        f, draw_ch, _ = pick_font_for_char(font_chain, ch)
        try:
            total += draw.textlength(draw_ch, font=f)
        except Exception:
            bb = draw.textbbox((0, 0), draw_ch, font=f)
            total += max(1, bb[2] - bb[0])
    return max(1, int(math.ceil(total)))


def layout_horizontal(draw: ImageDraw.ImageDraw, text: str, font_chain: list, font_size: int, max_width_px: int):
    raw = str(text or "").replace("\r\n", "\n").strip()
    if not raw:
        raw = "…"
    primary = font_chain[0]
    lines = []
    for para in raw.split("\n"):
        if not para:
            continue
        cur = ""
        for ch in para:
            ch = SAFE_CHAR_FALLBACKS.get(ch, ch)
            cand = cur + ch
            w = _measure_horizontal_line(draw, cand, font_chain)
            if w > max_width_px and cur:
                lines.append(cur)
                cur = ch
            else:
                cur = cand
        if cur:
            lines.append(cur)
    if not lines:
        lines = [raw]

    try:
        ref = primary.getbbox("测Ag")
        line_h = max(int(round(font_size * 1.28)), (ref[3] - ref[1]) + int(round(font_size * 0.34)))
    except Exception:
        line_h = int(round(font_size * 1.32))

    line_widths = [_measure_horizontal_line(draw, ln, font_chain) for ln in lines]
    text_w = max(line_widths, default=font_size)
    text_h = len(lines) * line_h
    return {
        "mode": "horizontal",
        "lines": lines,
        "line_widths": line_widths,
        "line_h": line_h,
        "text_w": text_w,
        "text_h": text_h,
    }


def compute_bubble_box(layout: dict, style: str, font_size: int):
    tw = layout["text_w"]
    th = layout["text_h"]
    if style == "sfx":
        pad_x = int(round(font_size * 0.45))
        pad_y = int(round(font_size * 0.45))
    elif style == "narration":
        pad_x = int(round(font_size * 0.72))
        pad_y = int(round(font_size * 0.56))
    elif style == "shout":
        pad_x = int(round(font_size * 1.25))
        pad_y = int(round(font_size * 1.05))
    elif style == "thought":
        pad_x = int(round(font_size * 1.15))
        pad_y = int(round(font_size * 0.92))
    else:
        pad_x = int(round(font_size * 0.95))
        pad_y = int(round(font_size * 0.78))

    bw = tw + pad_x * 2
    bh = th + pad_y * 2
    if style in ("speech", "thought"):
        bw = max(bw, int(round(font_size * 2.8)))
        bh = max(bh, int(round(font_size * 2.4)))
    return bw, bh, pad_x, pad_y


def build_edge_energy_map(img: Image.Image, target_w: int = 128):
    w, h = img.size
    sw = max(16, min(target_w, w // 8 or 16))
    sh = max(16, int(round(h * (sw / max(1, w)))))
    gray = img.convert("L").resize((sw, sh), Image.Resampling.BILINEAR)
    edges = gray.filter(ImageFilter.FIND_EDGES)
    return edges, sw, sh


def sample_edge_energy(edges: Image.Image, sw: int, sh: int, img_w: int, img_h: int, x0: float, y0: float, x1: float, y1: float):
    ex0 = max(0, min(sw - 1, int(math.floor(x0 / max(1, img_w) * sw))))
    ey0 = max(0, min(sh - 1, int(math.floor(y0 / max(1, img_h) * sh))))
    ex1 = max(ex0 + 1, min(sw, int(math.ceil(x1 / max(1, img_w) * sw))))
    ey1 = max(ey0 + 1, min(sh, int(math.ceil(y1 / max(1, img_h) * sh))))
    crop = edges.crop((ex0, ey0, ex1, ey1))
    px = list(crop.getdata())
    if not px:
        return 0.0
    return sum(px) / len(px)


def clamp_center_in_rect(
    cx: float,
    cy: float,
    bw: float,
    bh: float,
    rx0: float,
    ry0: float,
    rw: float,
    rh: float,
    pad_x: float,
    pad_y: float,
):
    min_cx = rx0 + pad_x + bw / 2.0
    max_cx = rx0 + rw - pad_x - bw / 2.0
    min_cy = ry0 + pad_y + bh / 2.0
    max_cy = ry0 + rh - pad_y - bh / 2.0
    if min_cx > max_cx:
        cx = rx0 + rw / 2.0
    else:
        cx = max(min_cx, min(max_cx, cx))
    if min_cy > max_cy:
        cy = ry0 + rh / 2.0
    else:
        cy = max(min_cy, min(max_cy, cy))
    return cx, cy


def clamp_center(cx: float, cy: float, bw: float, bh: float, img_w: float, img_h: float, margin_ratio: float = 0.03):
    return clamp_center_in_rect(cx, cy, bw, bh, 0.0, 0.0, img_w, img_h, img_w * margin_ratio, img_h * margin_ratio)


SLOT_POSITIONS_SPEECH = {
    "top-right": (0.80, 0.22),
    "top-left": (0.20, 0.22),
    "top-center": (0.50, 0.20),
    "bottom-right": (0.80, 0.78),
    "bottom-left": (0.20, 0.78),
    "bottom-center": (0.50, 0.80),
    "left": (0.20, 0.50),
    "right": (0.80, 0.50),
    "center": (0.50, 0.50),
}

SLOT_POSITIONS_NARRATION = {
    "top-right": (0.82, 0.14),
    "top-left": (0.18, 0.14),
    "top-center": (0.50, 0.14),
    "bottom-right": (0.82, 0.86),
    "bottom-left": (0.18, 0.86),
    "bottom-center": (0.50, 0.86),
    "left": (0.18, 0.50),
    "right": (0.82, 0.50),
    "center": (0.50, 0.50),
}


def resolve_slot_position(slot: str | None, rx0: float, ry0: float, rw: float, rh: float, style: str):
    key = str(slot or "").strip().lower()
    if not key:
        if style == "narration":
            key = "top-left"
        elif style == "sfx":
            key = "center"
        else:
            key = "top-right"
    table = SLOT_POSITIONS_NARRATION if style == "narration" else SLOT_POSITIONS_SPEECH
    fx, fy = table.get(key, (0.50, 0.50))
    return rx0 + rw * fx, ry0 + rh * fy


def _load_panel_boxes_map(spec: dict, orig_info: dict, img_w: int, img_h: int) -> dict[int, tuple[float, float, float, float]]:
    raw_boxes = spec.get("panelBoxes")
    if not isinstance(raw_boxes, list):
        raw_meta = orig_info.get("NAI5_ComicLayout")
        if isinstance(raw_meta, bytes):
            raw_meta = raw_meta.decode("utf-8", errors="ignore")
        if isinstance(raw_meta, str) and raw_meta.strip():
            try:
                parsed = json.loads(raw_meta)
                if isinstance(parsed, dict) and isinstance(parsed.get("panelBoxes"), list):
                    raw_boxes = parsed["panelBoxes"]
            except Exception:
                raw_boxes = None

    boxes_map: dict[int, tuple[float, float, float, float]] = {}
    if not isinstance(raw_boxes, list):
        return boxes_map

    for idx, entry in enumerate(raw_boxes, start=1):
        if not isinstance(entry, dict):
            continue
        try:
            p_num = int(entry.get("panel") or idx)
            bx = float(entry["x"])
            by = float(entry["y"])
            bw = float(entry["w"])
            bh = float(entry["h"])
        except (KeyError, TypeError, ValueError):
            continue
        px0 = bx * img_w if bx <= 1.0 else bx
        py0 = by * img_h if by <= 1.0 else by
        pw = bw * img_w if bw <= 1.0 else bw
        ph = bh * img_h if bh <= 1.0 else bh
        if pw > 1 and ph > 1:
            boxes_map[p_num] = (px0, py0, pw, ph)
    return boxes_map


def resolve_tail_direction(tail: str | None, cx: float, cy: float, img_w: float, img_h: float):
    if tail and tail != "auto":
        return tail
    horiz = "left" if cx > img_w * 0.5 else "right"
    vert = "bottom" if cy < img_h * 0.55 else "top"
    return f"{vert}-{horiz}"


def _draw_rotated_vertical_char(
    canvas: Image.Image,
    ch: str,
    font,
    font_size: int,
    cell_cx: float,
    cell_cy: float,
    fill,
    stroke_width: int = 0,
    stroke_fill=None,
):
    pad = stroke_width * 2 + 12
    box_dim = max(font_size * 2, 48) + pad * 2
    local = Image.new("RGBA", (box_dim, box_dim), (0, 0, 0, 0))
    ldraw = ImageDraw.Draw(local)
    kwargs = {"font": font, "fill": fill}
    if stroke_width > 0 and stroke_fill is not None:
        kwargs["stroke_width"] = stroke_width
        kwargs["stroke_fill"] = stroke_fill
    ldraw.text((box_dim / 2.0, box_dim / 2.0), ch, anchor="mm", **kwargs)
    bbox = local.getbbox()
    if not bbox:
        return
    cropped = local.crop(bbox)
    rotated = cropped.rotate(-90, resample=Image.Resampling.BICUBIC, expand=True)
    rw, rh = rotated.size
    px = int(round(cell_cx - rw / 2.0))
    py = int(round(cell_cy - rh / 2.0))
    canvas.alpha_composite(rotated, (px, py))


def draw_text_in_box(
    canvas: Image.Image,
    draw: ImageDraw.ImageDraw,
    layout: dict,
    font_chain: list,
    font_size: int,
    bx: float,
    by: float,
    bw: float,
    bh: float,
    fill=(20, 20, 24, 255),
    stroke_width: int = 0,
    stroke_fill=None,
):
    tw = layout["text_w"]
    th = layout["text_h"]
    ox = bx + (bw - tw) / 2.0
    oy = by + (bh - th) / 2.0
    primary = font_chain[0]

    if layout["mode"] == "vertical":
        columns = layout["columns"]
        cw = layout["cell_w"]
        ch_h = layout["cell_h"]
        ncols = len(columns)
        for col_idx, col_chars in enumerate(columns):
            col_x = ox + (ncols - 1 - col_idx) * cw
            for row_idx, ch in enumerate(col_chars):
                f, draw_ch, fallback_rotate = pick_font_for_char(font_chain, ch)
                cell_cx = col_x + cw / 2.0
                cell_cy = oy + row_idx * ch_h + ch_h / 2.0
                if (draw_ch in ROTATE_90_VERTICAL_CHARS) or fallback_rotate:
                    _draw_rotated_vertical_char(
                        canvas,
                        draw_ch,
                        f,
                        font_size,
                        cell_cx,
                        cell_cy,
                        fill=fill,
                        stroke_width=stroke_width,
                        stroke_fill=stroke_fill,
                    )
                    continue

                gw, gh, bb = _char_box(draw, draw_ch, f)
                px = col_x + (cw - gw) / 2.0 - bb[0]
                py = oy + row_idx * ch_h + (ch_h - gh) / 2.0 - bb[1]
                if draw_ch in TOP_RIGHT_SHIFT_PUNCT:
                    px += cw * 0.24
                    py -= ch_h * 0.22
                kwargs = {"font": f, "fill": fill}
                if stroke_width > 0 and stroke_fill is not None:
                    kwargs["stroke_width"] = stroke_width
                    kwargs["stroke_fill"] = stroke_fill
                draw.text((px, py), draw_ch, **kwargs)
    else:
        lines = layout["lines"]
        widths = layout["line_widths"]
        lh = layout["line_h"]
        curr_y = oy
        for ln, lw in zip(lines, widths):
            if all(font_has_glyph(primary, ch) for ch in ln):
                bb = draw.textbbox((0, 0), ln, font=primary)
                lx = bx + (bw - lw) / 2.0 - bb[0]
                ly = curr_y - bb[1] * 0.35
                kwargs = {"font": primary, "fill": fill}
                if stroke_width > 0 and stroke_fill is not None:
                    kwargs["stroke_width"] = stroke_width
                    kwargs["stroke_fill"] = stroke_fill
                draw.text((lx, ly), ln, **kwargs)
            else:
                bb0 = draw.textbbox((0, 0), ln, font=primary)
                curr_x = bx + (bw - lw) / 2.0
                ly = curr_y - bb0[1] * 0.35
                for ch in ln:
                    f, draw_ch, _ = pick_font_for_char(font_chain, ch)
                    kwargs = {"font": f, "fill": fill}
                    if stroke_width > 0 and stroke_fill is not None:
                        kwargs["stroke_width"] = stroke_width
                        kwargs["stroke_fill"] = stroke_fill
                    draw.text((curr_x, ly), draw_ch, **kwargs)
                    try:
                        curr_x += draw.textlength(draw_ch, font=f)
                    except Exception:
                        cbb = draw.textbbox((0, 0), draw_ch, font=f)
                        curr_x += max(1, cbb[2] - cbb[0])
            curr_y += lh


def draw_speech_bubble(draw: ImageDraw.ImageDraw, bx: float, by: float, bw: float, bh: float, tail: str, scale_factor: int):
    s = scale_factor
    stroke_w = max(2, int(round(2.4 * s)))
    sh_dx, sh_dy = 3 * s, 4 * s
    radius = max(12 * s, min(bw, bh) * 0.40)

    draw.rounded_rectangle(
        [bx + sh_dx, by + sh_dy, bx + bw + sh_dx, by + bh + sh_dy],
        radius=radius,
        fill=(0, 0, 0, 44),
    )

    draw.rounded_rectangle(
        [bx, by, bx + bw, by + bh],
        radius=radius,
        fill=(255, 255, 255, 246),
        outline=(24, 24, 27, 255),
        width=stroke_w,
    )

    if tail == "none":
        return

    tail_len = max(14 * s, min(30 * s, min(bw, bh) * 0.26))
    p1 = p2 = p3 = None
    if tail == "bottom-left":
        p1 = (bx + bw * 0.22, by + bh - stroke_w * 0.5)
        p2 = (bx + bw * 0.38, by + bh - stroke_w * 0.5)
        p3 = (bx + bw * 0.14, by + bh + tail_len)
    elif tail == "bottom-right":
        p1 = (bx + bw * 0.62, by + bh - stroke_w * 0.5)
        p2 = (bx + bw * 0.78, by + bh - stroke_w * 0.5)
        p3 = (bx + bw * 0.86, by + bh + tail_len)
    elif tail == "top-left":
        p1 = (bx + bw * 0.22, by + stroke_w * 0.5)
        p2 = (bx + bw * 0.38, by + stroke_w * 0.5)
        p3 = (bx + bw * 0.14, by - tail_len)
    elif tail == "top-right":
        p1 = (bx + bw * 0.62, by + stroke_w * 0.5)
        p2 = (bx + bw * 0.78, by + stroke_w * 0.5)
        p3 = (bx + bw * 0.86, by - tail_len)
    elif tail == "left":
        p1 = (bx + stroke_w * 0.5, by + bh * 0.38)
        p2 = (bx + stroke_w * 0.5, by + bh * 0.58)
        p3 = (bx - tail_len, by + bh * 0.66)
    elif tail == "right":
        p1 = (bx + bw - stroke_w * 0.5, by + bh * 0.38)
        p2 = (bx + bw - stroke_w * 0.5, by + bh * 0.58)
        p3 = (bx + bw + tail_len, by + bh * 0.66)

    if p1 and p2 and p3:
        draw.polygon([p1, p2, p3], fill=(255, 255, 255, 246))
        draw.line([p1, p3], fill=(24, 24, 27, 255), width=stroke_w)
        draw.line([p2, p3], fill=(24, 24, 27, 255), width=stroke_w)
        draw.line([p1, p2], fill=(255, 255, 255, 246), width=stroke_w + 3)


def draw_thought_bubble(draw: ImageDraw.ImageDraw, bx: float, by: float, bw: float, bh: float, tail: str, scale_factor: int):
    s = scale_factor
    stroke_w = max(2, int(round(2.2 * s)))
    cx = bx + bw / 2.0
    cy = by + bh / 2.0
    rx = bw / 2.0
    ry = bh / 2.0

    lobes = []
    num_lobes = 14
    lobe_r = max(12 * s, min(bw, bh) * 0.19)
    for i in range(num_lobes):
        ang = (2.0 * math.pi * i) / num_lobes
        lx = cx + (rx - lobe_r * 0.38) * math.cos(ang)
        ly = cy + (ry - lobe_r * 0.38) * math.sin(ang)
        r_var = lobe_r * (0.92 if i % 2 == 0 else 1.05)
        lobes.append((lx, ly, r_var))

    sh_dx, sh_dy = 3 * s, 4 * s
    for lx, ly, r in lobes:
        draw.ellipse([lx - r + sh_dx, ly - r + sh_dy, lx + r + sh_dx, ly + r + sh_dy], fill=(0, 0, 0, 38))

    for lx, ly, r in lobes:
        ro = r + stroke_w
        draw.ellipse([lx - ro, ly - ro, lx + ro, ly + ro], fill=(40, 40, 48, 255))

    draw.ellipse([bx + stroke_w, by + stroke_w, bx + bw - stroke_w, by + bh - stroke_w], fill=(255, 255, 255, 246))
    for lx, ly, r in lobes:
        draw.ellipse([lx - r, ly - r, lx + r, ly + r], fill=(255, 255, 255, 246))

    if tail == "none":
        return

    dir_vecs = {
        "bottom-left": (-0.45, 0.95),
        "bottom-right": (0.45, 0.95),
        "top-left": (-0.45, -0.95),
        "top-right": (0.45, -0.95),
        "left": (-1.0, 0.25),
        "right": (1.0, 0.25),
    }
    dx, dy = dir_vecs.get(tail, (-0.45, 0.95))
    start_x = cx + dx * (rx * 0.55)
    start_y = cy + dy * (ry * 0.95)
    for step, dot_r in enumerate((8 * s, 5 * s), start=1):
        px = start_x + dx * step * (13 * s)
        py = start_y + dy * step * (13 * s)
        draw.ellipse(
            [px - dot_r, py - dot_r, px + dot_r, py + dot_r],
            fill=(255, 255, 255, 246),
            outline=(40, 40, 48, 255),
            width=stroke_w,
        )


def draw_shout_bubble(draw: ImageDraw.ImageDraw, bx: float, by: float, bw: float, bh: float, scale_factor: int):
    s = scale_factor
    stroke_w = max(3, int(round(3.0 * s)))
    cx = bx + bw / 2.0
    cy = by + bh / 2.0
    rx = bw / 2.0
    ry = bh / 2.0

    spikes = 20
    pts = []
    sh_pts = []
    sh_dx, sh_dy = 3 * s, 4 * s
    for i in range(spikes * 2):
        ang = (2.0 * math.pi * i) / (spikes * 2)
        if i % 2 == 0:
            factor = 1.24 if (i // 2) % 2 == 0 else 1.15
        else:
            factor = 0.88
        px = cx + rx * factor * math.cos(ang)
        py = cy + ry * factor * math.sin(ang)
        pts.append((px, py))
        sh_pts.append((px + sh_dx, py + sh_dy))

    draw.polygon(sh_pts, fill=(0, 0, 0, 48))
    draw.polygon(pts, fill=(255, 255, 255, 248))
    draw.line(pts + [pts[0]], fill=(18, 18, 22, 255), width=stroke_w, joint="curve")


def draw_narration_box(draw: ImageDraw.ImageDraw, bx: float, by: float, bw: float, bh: float, scale_factor: int):
    s = scale_factor
    stroke_w = max(2, int(round(2.2 * s)))
    sh_dx, sh_dy = 3 * s, 3 * s
    draw.rectangle([bx + sh_dx, by + sh_dy, bx + bw + sh_dx, by + bh + sh_dy], fill=(0, 0, 0, 42))
    draw.rounded_rectangle(
        [bx, by, bx + bw, by + bh],
        radius=3 * s,
        fill=(255, 253, 246, 245),
        outline=(24, 24, 27, 255),
        width=stroke_w,
    )


def draw_sfx(layer: Image.Image, layout: dict, font_chain: list, font_size: int, cx: float, cy: float, bw: float, bh: float, color, angle: float, scale_factor: int):
    stroke_w = max(4, int(round(font_size * 0.14)))
    pad = stroke_w * 2 + 10 * scale_factor
    cw = int(math.ceil(bw + pad * 2))
    ch = int(math.ceil(bh + pad * 2))
    local = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    ldraw = ImageDraw.Draw(local)
    draw_text_in_box(
        local,
        ldraw,
        layout,
        font_chain,
        font_size,
        pad,
        pad,
        bw,
        bh,
        fill=color,
        stroke_width=stroke_w,
        stroke_fill=(255, 255, 255, 246),
    )
    if abs(angle) > 0.1:
        local = local.rotate(-angle, resample=Image.Resampling.BICUBIC, expand=True)
    rw, rh = local.size
    px = int(round(cx - rw / 2.0))
    py = int(round(cy - rh / 2.0))
    layer.alpha_composite(local, (px, py))


def typeset_comic_page(input_path: str, output_path: str | None, spec: dict):
    src_path = Path(input_path).resolve()
    if not src_path.is_file():
        raise FileNotFoundError(f"Input image not found: {src_path}")

    img = Image.open(src_path)
    orig_mode = img.mode
    orig_info = dict(img.info or {})
    img_rgba = img.convert("RGBA")
    img_w, img_h = img_rgba.size

    if output_path:
        out_path = Path(output_path).resolve()
    else:
        out_path = src_path.with_name(f"{src_path.stem}_lettered.png")
    out_path.parent.mkdir(parents=True, exist_ok=True)

    bubbles = spec.get("bubbles") or []
    default_dir = spec.get("defaultDirection")
    avoid_busy = spec.get("avoidBusy", True)
    global_font_path = spec.get("fontPath")
    panel_boxes_map = _load_panel_boxes_map(spec, orig_info, img_w, img_h)

    S = 2
    layer = Image.new("RGBA", (img_w * S, img_h * S), (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)

    edges, ew, eh = build_edge_energy_map(img_rgba) if avoid_busy else (None, 0, 0)
    base_font_1x = max(18, int(round(img_w * 0.025)))

    placed = []
    for raw_b in bubbles:
        if not isinstance(raw_b, dict):
            continue
        text = str(raw_b.get("text") or "").strip()
        if not text:
            continue

        style = str(raw_b.get("style") or "speech").strip().lower()
        if style not in ("speech", "thought", "shout", "narration", "sfx"):
            style = "speech"

        raw_panel = raw_b.get("panel")
        panel_rect = None
        if raw_panel is not None:
            try:
                panel_rect = panel_boxes_map.get(int(raw_panel))
            except (TypeError, ValueError):
                panel_rect = None

        allow_overflow = bool(raw_b.get("overflow", False))
        if panel_rect is not None and not allow_overflow:
            bound_x0, bound_y0, bound_w, bound_h = panel_rect
            pad_x = max(6.0, min(14.0, bound_w * 0.03))
            pad_y = max(6.0, min(14.0, bound_h * 0.03))
        else:
            bound_x0, bound_y0, bound_w, bound_h = 0.0, 0.0, float(img_w), float(img_h)
            pad_x = img_w * 0.03
            pad_y = img_h * 0.03

        raw_scale = raw_b.get("scale")
        scale = float(raw_scale) if raw_scale is not None else 1.0
        if raw_scale is None and panel_rect is not None:
            pr_w, pr_h = panel_rect[2], panel_rect[3]
            if pr_w < img_w * 0.42 or pr_h < img_h * 0.24:
                auto_s = min(pr_w / max(1.0, img_w * 0.48), pr_h / max(1.0, img_h * 0.26))
                scale = max(0.76, min(1.0, auto_s))
        scale = max(0.6, min(2.0, scale))
        style_mult = 1.12 if style == "shout" else (1.45 if style == "sfx" else 1.0)
        font_size_1x = max(14, int(round(base_font_1x * scale * style_mult)))
        font_size_2x = font_size_1x * S

        font_chain = resolve_font_chain(font_size_2x, style=style, custom_path=raw_b.get("fontPath") or global_font_path)
        direction = infer_direction(text, style, raw_b.get("direction"), default_dir)

        raw_max_w = raw_b.get("maxWidth")
        if raw_max_w is not None:
            mw = float(raw_max_w)
            max_w_1x = int(round(mw * img_w)) if mw <= 1.0 else int(round(mw))
        else:
            default_page_max_w = int(round(img_w * (0.44 if style == "narration" else 0.34)))
            if panel_rect is not None and not allow_overflow:
                panel_cap = int(round(panel_rect[2] * (0.82 if style == "narration" else 0.62)))
                max_w_1x = max(font_size_1x * 2, min(default_page_max_w, panel_cap))
            else:
                max_w_1x = default_page_max_w
        max_w_2x = max(font_size_2x * 2, max_w_1x * S)

        if direction == "vertical":
            layout = layout_vertical(text, font_chain, font_size_2x, max_w_2x)
        else:
            layout = layout_horizontal(draw, text, font_chain, font_size_2x, max_w_2x)

        bw_2x, bh_2x, _, _ = compute_bubble_box(layout, style, font_size_2x)
        bw_1x = bw_2x / S
        bh_1x = bh_2x / S

        has_xy = raw_b.get("x") is not None and raw_b.get("y") is not None
        if panel_rect is not None and not has_xy:
            pr_x0, pr_y0, pr_w, pr_h = panel_rect
            req_cx, req_cy = resolve_slot_position(raw_b.get("slot"), pr_x0, pr_y0, pr_w, pr_h, style)
        else:
            rx = float(raw_b.get("x", 0.5))
            ry = float(raw_b.get("y", 0.2))
            if panel_rect is not None and bool(raw_b.get("panelRelative")):
                pr_x0, pr_y0, pr_w, pr_h = panel_rect
                req_cx = pr_x0 + (rx * pr_w if rx <= 1.0 else rx)
                req_cy = pr_y0 + (ry * pr_h if ry <= 1.0 else ry)
            else:
                req_cx = rx * img_w if rx <= 1.0 else rx
                req_cy = ry * img_h if ry <= 1.0 else ry

        req_cx, req_cy = clamp_center_in_rect(req_cx, req_cy, bw_1x, bh_1x, bound_x0, bound_y0, bound_w, bound_h, pad_x, pad_y)

        best_cx, best_cy = req_cx, req_cy
        if avoid_busy and edges is not None and style != "narration":
            step_x = bound_w * (0.035 if panel_rect is not None and not allow_overflow else 0.025)
            step_y = bound_h * (0.035 if panel_rect is not None and not allow_overflow else 0.020)
            mid_x = bound_x0 + bound_w * 0.5
            mid_y = bound_y0 + bound_h * 0.5
            best_score = float("inf")
            near_mid_x = abs(req_cx - mid_x) <= bound_w * 0.03
            near_mid_y = abs(req_cy - mid_y) <= bound_h * 0.03
            for gx in range(-2, 3):
                for gy in range(-2, 3):
                    cand_cx = req_cx + gx * step_x
                    cand_cy = req_cy + gy * step_y
                    if not near_mid_x and (req_cx - mid_x) * (cand_cx - mid_x) < 0:
                        continue
                    if not near_mid_y and (req_cy - mid_y) * (cand_cy - mid_y) < 0:
                        continue
                    cand_cx, cand_cy = clamp_center_in_rect(cand_cx, cand_cy, bw_1x, bh_1x, bound_x0, bound_y0, bound_w, bound_h, pad_x, pad_y)
                    energy = sample_edge_energy(
                        edges, ew, eh, img_w, img_h,
                        cand_cx - bw_1x / 2.0, cand_cy - bh_1x / 2.0,
                        cand_cx + bw_1x / 2.0, cand_cy + bh_1x / 2.0,
                    )
                    dist_norm = math.hypot((cand_cx - req_cx) / max(1.0, bound_w), (cand_cy - req_cy) / max(1.0, bound_h))
                    score = energy + dist_norm * 40.0
                    if score < best_score:
                        best_score = score
                        best_cx, best_cy = cand_cx, cand_cy

        placed.append({
            "raw": raw_b,
            "style": style,
            "font_chain": font_chain,
            "font_size_2x": font_size_2x,
            "layout": layout,
            "bw_1x": bw_1x,
            "bh_1x": bh_1x,
            "bw_2x": bw_2x,
            "bh_2x": bh_2x,
            "cx": best_cx,
            "cy": best_cy,
            "bound": (bound_x0, bound_y0, bound_w, bound_h, pad_x, pad_y),
        })

    pad_sep = max(8.0, img_w * 0.012)
    for _ in range(4):
        for i in range(len(placed)):
            for j in range(i + 1, len(placed)):
                a, b = placed[i], placed[j]
                dx = b["cx"] - a["cx"]
                dy = b["cy"] - a["cy"]
                need_x = (a["bw_1x"] + b["bw_1x"]) / 2.0 + pad_sep
                need_y = (a["bh_1x"] + b["bh_1x"]) / 2.0 + pad_sep
                ov_x = need_x - abs(dx)
                ov_y = need_y - abs(dy)
                if ov_x > 0 and ov_y > 0:
                    if ov_x < ov_y:
                        sign = 1.0 if dx >= 0 else -1.0
                        shift = ov_x * 0.52
                        a["cx"] -= sign * shift
                        b["cx"] += sign * shift
                    else:
                        sign = 1.0 if dy >= 0 else -1.0
                        shift = ov_y * 0.52
                        a["cy"] -= sign * shift
                        b["cy"] += sign * shift
                    a["cx"], a["cy"] = clamp_center_in_rect(a["cx"], a["cy"], a["bw_1x"], a["bh_1x"], *a["bound"])
                    b["cx"], b["cy"] = clamp_center_in_rect(b["cx"], b["cy"], b["bw_1x"], b["bh_1x"], *b["bound"])

    for item in placed:
        style = item["style"]
        cx2 = item["cx"] * S
        cy2 = item["cy"] * S
        bw2 = item["bw_2x"]
        bh2 = item["bh_2x"]
        bx2 = cx2 - bw2 / 2.0
        by2 = cy2 - bh2 / 2.0
        raw_b = item["raw"]
        bx0, by0, bnd_w, bnd_h, _, _ = item["bound"]
        tail = resolve_tail_direction(raw_b.get("tail"), item["cx"] - bx0, item["cy"] - by0, bnd_w, bnd_h)
        text_color = parse_hex_color(raw_b.get("color"), default=(20, 20, 24, 255))

        if style == "speech":
            draw_speech_bubble(draw, bx2, by2, bw2, bh2, tail, S)
            draw_text_in_box(layer, draw, item["layout"], item["font_chain"], item["font_size_2x"], bx2, by2, bw2, bh2, fill=text_color)
        elif style == "thought":
            draw_thought_bubble(draw, bx2, by2, bw2, bh2, tail, S)
            draw_text_in_box(layer, draw, item["layout"], item["font_chain"], item["font_size_2x"], bx2, by2, bw2, bh2, fill=text_color)
        elif style == "shout":
            draw_shout_bubble(draw, bx2, by2, bw2, bh2, S)
            draw_text_in_box(layer, draw, item["layout"], item["font_chain"], item["font_size_2x"], bx2, by2, bw2, bh2, fill=text_color)
        elif style == "narration":
            draw_narration_box(draw, bx2, by2, bw2, bh2, S)
            draw_text_in_box(layer, draw, item["layout"], item["font_chain"], item["font_size_2x"], bx2, by2, bw2, bh2, fill=text_color)
        elif style == "sfx":
            ang = raw_b.get("angle")
            angle = float(ang) if ang is not None else -8.0
            sfx_color = parse_hex_color(raw_b.get("color"), default=(24, 24, 27, 255))
            draw_sfx(layer, item["layout"], item["font_chain"], item["font_size_2x"], cx2, cy2, bw2, bh2, sfx_color, angle, S)

    downscaled = layer.resize((img_w, img_h), Image.Resampling.LANCZOS)
    composited = Image.alpha_composite(img_rgba, downscaled)
    if orig_mode != "RGBA":
        composited = composited.convert("RGB")

    pnginfo = PngImagePlugin.PngInfo()
    for k, v in orig_info.items():
        if k in ("icc_profile", "dpi", "gamma", "transparency"):
            continue
        if isinstance(v, bytes):
            try:
                v = v.decode("utf-8", errors="ignore")
            except Exception:
                continue
        if isinstance(v, str):
            try:
                v.encode("latin-1")
                pnginfo.add_text(str(k), v)
            except UnicodeEncodeError:
                pnginfo.add_itxt(str(k), v)

    composited.save(out_path, format="PNG", pnginfo=pnginfo)
    return {
        "ok": True,
        "filePath": str(out_path).replace("\\", "/"),
        "sourcePath": str(src_path).replace("\\", "/"),
        "width": img_w,
        "height": img_h,
        "bubbleCount": len(placed),
    }


def main():
    parser = argparse.ArgumentParser(description="NAI5 Studio Single-Page Comic Auto-Lettering")
    parser.add_argument("--input", required=True, help="Source full-page comic PNG path")
    parser.add_argument("--output", default="", help="Optional output PNG path")
    parser.add_argument("--spec", default="", help="JSON specification string")
    parser.add_argument("--spec-stdin", action="store_true", help="Read UTF-8 JSON spec from stdin")
    args = parser.parse_args()

    if args.spec_stdin:
        raw_spec = sys.stdin.buffer.read().decode("utf-8")
    elif args.spec:
        raw_spec = args.spec
    else:
        raw_spec = "{}"

    spec = json.loads(raw_spec) if raw_spec.strip() else {}
    res = typeset_comic_page(args.input, args.output or None, spec)
    sys.stdout.buffer.write((json.dumps(res, ensure_ascii=False) + "\n").encode("utf-8"))


if __name__ == "__main__":
    main()
