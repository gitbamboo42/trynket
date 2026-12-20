"""Draws trynket's themes and writes src/app/themes.json. Run: python3 scripts/themes.py

A theme has three drawings:
  tall      runs up the screen's right edge; it always looks the same
  entrance  the thing on it that you click, in three looks: free, working, needs
  sticker   a small matching drawing, stuck on the chat's top-left corner

The entrance is about as large in every look, and never the color of the tall part,
so you can find it when nothing is going on. The sticker has a solid backing and a
cut edge, so the desktop never shows through it. In its corner is a small round thing
(a berry, the moon): that is the button that folds the chat away. The page draws the
button itself (panel.css), in the colors of `button`.

The first two are drawn in a box of 120 x 1200, shown at 30 x 300 px: x = 120 is
the screen's edge and y = 1200 its bottom. The entrance then grows: its point `hold`
moves to `at`, and all around it gets `grow` times larger. It may reach 40 px into the
screen (x = -40), also while it moves: over the edge of the glass, but not over its text. The
sticker is in px. Its 0, 0 is the corner of the border around the chat; it follows
that border about 70 px down and 95 px to the right, and at most 20 px stand above it.
`border` is the line around the chat. Along the bottom it ends in the tall drawing, foot px
from the screen's edge.
The design rules: calm, soft light, few colours. Nothing moves by itself. When the mouse
is on the entrance, the parts in a "move-..." group play once (src/pages/scene/moves.css); parts
that are only seen then, like sparks, have opacity 0.
"""
import json
import math
from pathlib import Path

LOOKS = ("free", "working", "needs")


# ---------------------------------------------------------------- shapes

def f(v):
    return f"{v:.1f}".rstrip("0").rstrip(".")

def dim(o):
    return f' opacity="{o}"' if o != 1 else ""

def shape(d, fill, o=1):
    return f'<path d="{d}" fill="{fill}"{dim(o)}/>'

def line(d, color, w, o=1):
    return f'<path d="{d}" fill="none" stroke="{color}" stroke-width="{f(w)}" stroke-linecap="round" stroke-linejoin="round"{dim(o)}/>'

def oval(x, y, rx, fill, ry=None, o=1, a=0):
    turn = f' transform="rotate({f(a)} {f(x)} {f(y)})"' if a else ""
    return f'<ellipse cx="{f(x)}" cy="{f(y)}" rx="{f(rx)}" ry="{f(ry or rx)}" fill="{fill}"{dim(o)}{turn}/>'

def put(inner, x=0, y=0, a=0, k=1, ky=None):
    """Move, turn and scale a drawing."""
    return f'<g transform="translate({f(x)} {f(y)}) rotate({f(a)}) scale({k} {k if ky is None else ky})">{inner}</g>'

def moves(how, inner, x=0, y=0):
    """A part that moves once when the mouse is on the entrance; x, y is the point it turns or grows around."""
    return put(f'<g class="move-{how}">{put(inner, -x, -y)}</g>', x, y) if x or y else f'<g class="move-{how}">{inner}</g>'

def stops(colors):
    out = ""
    for offset, color, *alpha in colors:
        out += f'<stop offset="{offset}" stop-color="{color}"' + (f' stop-opacity="{alpha[0]}"' if alpha else "") + "/>"
    return out

def down(name, *colors):
    """A color that changes from top to bottom."""
    return f'<linearGradient id="{name}" x1="0" y1="0" x2="0" y2="1">{stops(colors)}</linearGradient>'

def across(name, *colors):
    return f'<linearGradient id="{name}">{stops(colors)}</linearGradient>'

def ball(name, *colors, cx=.36, cy=.3, r=.75):
    """Soft light from the top left."""
    return f'<radialGradient id="{name}" cx="{cx}" cy="{cy}" r="{r}">{stops(colors)}</radialGradient>'

def defs(*parts):
    return "<defs>" + "".join(parts) + "</defs>"

def glow(name, x, y, rx, ry, color, o):
    return defs(ball(name, (0, color, o), (.45, color, round(o * .55, 2)), (1, color, 0), cx=.5, cy=.5, r=.5)) + oval(x, y, rx, f"url(#{name})", ry)

def outline(points):
    return "M" + " L".join(f"{f(x)} {f(y)}" for x, y in points)

def smooth(points, n=14):
    """A soft curve through the points."""
    q = [points[0]] + points + [points[-1]]
    out = []
    for i in range(1, len(q) - 2):
        a, b, c, d = q[i - 1:i + 3]
        for j in range(n):
            t = j / n
            out.append(tuple(.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t
                                   + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t ** 3) for k in (0, 1)))
    return out + [points[-1]]

def stem(points, w0, w1, fill, o=1):
    """A line through the points, w0 wide at the start and w1 at the end."""
    q = smooth(points)
    n = len(q)
    left, right = [], []
    for i, (x, y) in enumerate(q):
        a, b = q[min(i + 1, n - 1)], q[max(i - 1, 0)]
        dx, dy = a[0] - b[0], a[1] - b[1]
        size = math.hypot(dx, dy) or 1
        w = (w0 + (w1 - w0) * i / (n - 1)) / 2
        left.append((x - dy / size * w, y + dx / size * w))
        right.append((x + dy / size * w, y - dx / size * w))
    return shape(outline(left + right[::-1]) + " Z", fill, o)

def curl(x, y, a, k, color, w=4):
    return put(line("M0 0 C14 -10 34 -10 40 6 C45 20 30 30 22 22 C16 15 24 7 30 12", color, w / k), x, y, a, k)

def oval_leaf(size, w, color, shade):
    top = f"C{f(size * .22)} {f(-w)} {f(size * .7)} {f(-w)} {f(size)} 0"
    under = f"C{f(size * .7)} {f(w)} {f(size * .22)} {f(w)} 0 0 Z"
    return shape(f"M0 0 {top} {under}", color) + shape(f"M0 0 C{f(size * .22)} {f(w)} {f(size * .7)} {f(w)} {f(size)} 0 Z", shade)


# ---------------------------------------------------------------- stickers

VINE = "M1 70 C-2 54 2 36 0 24 C-1 8 8 0 22 0 C44 -3 62 3 92 0"  # along the border, round the corner
BUTTON = (9, 9)  # its middle; the same in panel.css

def cut(name, soft, size, color):
    """The shape of a drawing in one color, a few px larger and with smooth edges."""
    return (f'<filter id="{name}" x="-40" y="-40" width="190" height="170" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB">'
            f'<feGaussianBlur in="SourceAlpha" stdDeviation="{soft}"/><feComponentTransfer result="shape"><feFuncA type="linear" slope="12" intercept="{-12 * size:.2f}"/></feComponentTransfer>'
            f'<feFlood flood-color="{color}"/><feComposite in2="shape" operator="in"/></filter>')

def sticker(drawing, back, fill=""):
    """A drawing on a solid backing with a cut edge. fill: more shapes for the backing, where the drawing has a hole."""
    whole = '<use href="#drawing"/>' + oval(*BUTTON, 6.5, "#000") + fill
    return (defs(cut("edge", 2.7, .07, "#ffffff"), cut("back", 1.7, .13, back))
            + f'<g class="sticker-edge"><g filter="url(#edge)">{whole}</g></g><g filter="url(#back)">{whole}</g><g id="drawing">{drawing}</g>')

def fruit(x, y, r, light, dark):
    """A small berry or grape, like the button next to it."""
    name = f"fruit-{x}-{y}".replace(".", "_")
    return defs(ball(name, (0, light), (1, dark), r=.8)) + oval(x, y, r, f"url(#{name})") + put(oval(-r * .32, -r * .38, r * .28, "#fff", r * .2, .85), x, y)

def small_leaf(x, y, a, k, color, shade):
    """For the pearl's weed."""
    return put(shape("M0 0 C1 -3 4 -4 6 -2.8 C8 -1.6 8 1.6 6 2.8 C4 4 1 3 0 0 Z", color) + shape("M0 0 C2 1 5 1 7.4 0 C7.6 1.4 7 2.2 6 2.8 C4 4 1 3 0 0 Z", shade), x, y, a, k)


# ---------------------------------------------------------------- grape

def grape_leaf(color, shade):
    half = "M0 0 C12 -14 42 -6 46 -28 C48 -44 36 -52 25 -50 C26 -72 12 -88 0 -98 Z"
    return shape("M0 0 C-12 -14 -42 -6 -46 -28 C-48 -44 -36 -52 -25 -50 C-26 -72 -12 -88 0 -98 "
                 "C12 -88 26 -72 25 -50 C36 -52 48 -44 46 -28 C42 -6 12 -14 0 0 Z", color) + shape(half, shade)

GRAPE_LEAVES = (("#9db58b", "#8fa97d"), ("#b0c49f", "#a3b991"))
GRAPES = [(-17, -4), (17, -5), (0, 24), (-31, 20), (31, 19), (-19, 50), (19, 48), (0, 74), (-30, 72), (29, 70), (-15, 100), (15, 98), (1, 126)]

def bunch(look, name="b"):
    light, dark, count, r = {"free": ("#fbeac0", "#d3a862", 8, 20), "working": ("#eec3da", "#b8779f", 8, 20),
                             "needs": ("#b286c6", "#6d3f85", 13, 21.5)}[look]
    return defs(ball(name + look, (0, light), (1, dark))) + "".join(oval(x, y, r, f"url(#{name}{look})") for x, y in GRAPES[:count])

def grape():
    vine = "#a58f78"
    tall = stem([(108, 1204), (92, 1060), (110, 900), (90, 740), (104, 590), (88, 440), (102, 300), (86, 160), (92, 40)], 11, 4, vine)
    tall += stem([(94, 474), (70, 462), (44, 480), (35, 524)], 6, 5, vine) + curl(98, 860, 200, .95, "#b7a58f") + curl(94, 236, 190, .9, "#b7a58f")
    for x, y, a, k, kind in ((92, 1062, -62, .74, 0), (104, 720, -74, .7, 1), (92, 452, -40, .92, 0), (100, 316, -80, .6, 1), (90, 160, -66, .72, 0), (92, 44, -8, .5, 1)):
        tall += put(grape_leaf(*GRAPE_LEAVES[kind]), x, y, a, k)
    leaves = (("#a3c48d", "#8bb074"), ("#82a86c", "#6b9156"), ("#bcd4a8", "#a5c190"))
    leaf = lambda x, y, a, k, kind=0: put(grape_leaf(*leaves[kind]) + line("M0 -4 V-74", "#fff", 5, .45), x, y, a, k)
    corner = line(VINE, "#8a6f52", 2.2) + line("M58 1 c7 -4 14 -1 13 4 c-1 4 -7 4 -7 0", "#8a6f52", 1.3) + line("M0 48 c-5 2 -8 7 -4 9 c3 1 5 -2 3 -4", "#8a6f52", 1.2)
    corner += leaf(40, 0, 24, .15) + leaf(76, 1, 150, .12, 2) + leaf(92, 0, 84, .12, 1) + leaf(0, 38, -62, .13, 2) + leaf(1, 70, 184, .13, 1)
    corner += leaf(8, 8, -48, .2, 1) + leaf(9, 7, 18, .17) + leaf(7, 10, -112, .17, 2)
    corner += "".join(fruit(x, y, r, "#b777bb", "#6d3680") for x, y, r in ((17.5, 11, 3.1), (11, 17.5, 3.1), (18, 17.8, 2.8)))
    return dict(name="Grape", tall=tall, entrance=lambda look: moves("swing", put(bunch(look), 55, 540, 0, 1 if look == "needs" else 1.04), 55, 508), box=(56, 592, 190), hold=(55, 520), at=(34, 522), grow=1.33, sticker=sticker(corner, "#ead9f3", fill=shape("M12 12 h6 v-6 Z", "#000")),
                border=dict(color="#9a80ab", foot=7), button=dict(light="#b777bb", dark="#6d3680", sign="#ffffff"), line="#a98fba",
                chat=dict(agent="#fbfaf6", user="#e7dcee", text="#322b36", muted="#675c6d", code="#f0ece8", link="#7b429f"))


# ---------------------------------------------------------------- pearl

RIBS = ((-52, 58, 33), (52, 58, 33), (-27, 72, 35), (27, 72, 35), (0, 78, 35))
BOWL = "M-50 12 C-46 4 -36 4 -31 12 C-27 6 -14 6 -10 14 C-6 8 6 8 10 14 C14 6 27 6 31 12 C36 4 46 4 50 12 C52 36 28 52 0 52 C-28 52 -52 36 -50 12 Z"

def rib_shape(a, size, w, fill="#fff", y=42):
    d = (f"M-5 0 C{f(-w * .3)} {f(-size * .4)} {f(-w * .52)} {f(-size * .55)} {f(-w * .52)} {f(-size + w * .46)} A{f(w * .52)} {f(w * .5)} 0 0 1 {f(w * .52)} {f(-size + w * .46)} "
         f"C{f(w * .52)} {f(-size * .55)} {f(w * .3)} {f(-size * .4)} 5 0 Z")
    return f'<path d="{d}" fill="{fill}" transform="translate(0 {y}) rotate({a})"/>'

def fan(color):
    """The back half of the shell: five round, puffy ribs that meet at y = 42."""
    return shape("M-20 30 C-34 26 -34 46 -20 48 L20 48 C34 46 34 26 20 30 Z", f"url(#{color}-deep)") + "".join(rib_shape(*r, f"url(#{color})") for r in RIBS)

def bowl(color):
    """The front half: a low bowl with a wavy rim."""
    return shape(BOWL, f"url(#{color}-front)")

def shell(look):
    """Shut, then a little open, then wide open."""
    light, mid, deep = {"free": ("#fdeed6", "#eccba2", "#c99a6d"), "working": ("#fde0dd", "#efb0b2", "#cf8087"), "needs": ("#ffd9c9", "#f7a192", "#d86c66")}[look]
    s = defs(down(look, (0, light), (.45, mid), (1, deep)), down(f"{look}-deep", (0, mid), (1, deep)), down(f"{look}-front", (0, light), (.5, mid), (1, deep)),
             ball("pearl", (0, "#ffffff"), (.45, "#fbf1f1"), (.8, "#dfd6ea"), (1, "#b9c3dd"), cx=.36, cy=.32, r=.72))
    bead = lambda y, r: oval(0, y, r, "url(#pearl)") + oval(-r * .34, y - r * .4, r * .26, "#ffffff", r * .19, 1, -30)
    if look == "free":
        s += fan(look)
    elif look == "working":
        s += put(fan(look), 0, -10) + shape("M-44 14 C-40 -6 40 -6 44 14 C36 30 -36 30 -44 14 Z", "#a4585f") + bead(6, 17) + bowl(look)
    else:
        s = glow("glow", 0, -8, 55, 78, "#ffd9cf", .55) + s + put(fan(look), 0, -24) + shape("M-46 14 C-42 -10 42 -10 46 14 C38 32 -38 32 -46 14 Z", "#a94f51")
        s += bead(-3, 25) + bowl(look)
    # a soft shine slides over it, and bubbles come up
    seen = "".join(rib_shape(*r, y={"free": 42, "working": 32, "needs": 18}[look]) for r in RIBS) + (shape(BOWL, "#fff") if look != "free" else "")
    s += defs(across("shine", (0, "#ffffff", 0), (.5, "#ffffff", .75), (1, "#ffffff", 0)), f'<clipPath id="seen-{look}">{seen}</clipPath>')
    s += f'<g clip-path="url(#seen-{look})"><g class="move-shine" opacity="0">{put(shape("M-14 -60 H14 V60 H-14 Z", "url(#shine)"), a=18)}</g></g>'
    s += "".join(put(f'<g class="move-bubble{i}" opacity="0">{oval(0, 0, r, "#d9f0ee", o=.45)}{oval(-r * .3, -r * .35, r * .3, "#ffffff")}</g>', x, y) for i, (x, y, r) in enumerate(((-16, -52, 7), (10, -62, 5), (0, -46, 4)), 1))
    return put(s, 56, 908, 0, 1.12)

def star(color, shade):
    """A small, round starfish."""
    pts = [(math.cos(math.radians(36 * i - 90)) * (24 if i % 2 == 0 else 11), math.sin(math.radians(36 * i - 90)) * (24 if i % 2 == 0 else 11)) for i in range(10)]
    d = outline(pts) + " Z"
    dots = "".join(oval(x * .5, y * .5, 2.2, "#fff3e2", o=.9) for x, y in pts[::2])
    return f'<path d="{d}" fill="{color}" stroke="{color}" stroke-width="11" stroke-linejoin="round"/>' + dots

def pearl():
    tall = defs(down("weed", (0, "#6fb0a6"), (1, "#3f7f7c")), down("leaf", (0, "#9ccfc0"), (1, "#5c9f97")))
    q = smooth([(104, 1190), (116, 1000), (94, 800), (112, 600), (92, 400), (108, 210), (98, 60)])
    left, right = [], []
    for i, (x, y) in enumerate(q):
        t = i / (len(q) - 1)
        half = 24 * (.5 + .5 * math.sin(math.pi * min(1, t * 1.15 + .12))) * (1 - t ** 5) / 2 + .5
        left.append((x - half, y))
        right.append((x + half, y))
    tall += shape(outline(left + right[::-1]) + " Z", "#3a7472")
    # a soft plant with round leaves
    tall += stem([(72, 1190), (60, 1040), (82, 860), (58, 690), (76, 520), (58, 360), (66, 250)], 9, 4, "url(#weed)")
    for x, y, a, k in ((74, 830, -28, .92), (70, 780, 205, .86), (60, 700, -34, .9), (62, 650, 208, .84), (72, 560, -30, .84), (73, 500, 206, .8), (62, 410, -36, .76), (59, 360, 210, .7), (62, 290, -44, .62), (66, 256, -100, .56)):
        tall += put(shape("M0 0 C6 -20 26 -26 40 -18 C52 -11 52 11 40 18 C26 26 6 20 0 0 Z", "url(#leaf)"), x, y, a, k)
    for x, y, r, o in ((24, 590, 7, .6), (36, 545, 4.5, .5), (28, 300, 6, .5), (42, 180, 4.5, .45), (30, 150, 3, .4)):
        tall += oval(x, y, r, "#a9d0cb", o=o) + oval(x - r * .3, y - r * .3, r * .28, "#ffffff", o=o)
    # the rocks under the shell, with a starfish and a bit of coral
    tall += defs(ball("rock", (0, "#6d8d93"), (1, "#35565e")), ball("back", (0, "#5a7c83"), (1, "#2b4951")))
    coral = line("M0 0 C0 -18 -2 -30 -2 -46 M0 -14 C-12 -20 -16 -28 -16 -38 M0 -22 C10 -26 14 -34 14 -42", "#c58fa6", 9)
    for x, y, rx, ry, kind in ((100, 1010, 44, 92, "back"), (48, 1140, 42, 90, "back"), (72, 1072, 54, 114, "rock"), (110, 1160, 50, 70, "rock"), (46, 1192, 40, 46, "rock")):
        tall += (put(coral, 34, 1158, -8) if y == 1192 else "") + oval(x, y, rx, f"url(#{kind})", ry)
    tall += put(star("#eeb58a", "#d08d62"), 82, 1078, 14, .78)
    leaf = lambda *at: small_leaf(*at, "#6fb8a9", "#4f9a8f")
    corner = line(VINE, "#3f8a84", 2.4) + leaf(36, 0, -38, 1) + leaf(48, -1, 35, 1) + leaf(60, 0, -40, .9) + leaf(82, 1, -30, .8) + leaf(91, 0, 8, .8)
    corner += leaf(0, 36, 205, .9) + leaf(0, 46, 20, .8) + leaf(0, 56, 200, .8) + leaf(1, 69, 88, .8)
    corner += put("".join(put(oval(0, -2.4, 1.5, "#f3ac78", 3), a=72 * i) for i in range(5)) + oval(0, 0, 1.8, "#f3ac78") + oval(0, 0, .7, "#fff"), 72, 2, 12, 1.05)
    corner += oval(27, -6.6, 1.7, "#8cc9d2") + oval(31.5, -9.4, 1.1, "#8cc9d2")
    # a small shell; its pearl is the button
    edged = lambda svg: svg.replace("/>", ' stroke="#d3828b" stroke-width="2.4"/>')
    small = edged("".join(rib_shape(*r, "#f2b3b5" if abs(r[0]) > 30 else "#fde0dd", 32) for r in RIBS)) + shape("M-44 14 C-40 -6 40 -6 44 14 C36 30 -36 30 -44 14 Z", "#a4585f")
    small += edged(shape(BOWL, "#f2b3b5")) + line("M-20 22 C-20 34 -14 42 -10 46 M20 22 C20 34 14 42 10 46 M0 22 V48", "#d3828b", 2.4)
    corner += put(small, *BUTTON, -45, .25)
    return dict(name="Pearl", tall=tall, entrance=shell, box=(56, 904, 154), hold=(56, 963), at=(40, 966), grow=1.35, sticker=sticker(corner, "#cfe9e6"),
                border=dict(color="#5a9691", foot=28), button=dict(light="#ffffff", dark="#cfc6e2", sign="#6a4f78"), line="#5a9691", dark=True,
                chat=dict(agent="#1f3a42", user="#355963", text="#e6f0f0", muted="#b9cccd", code="#172e35", link="#7fd8cf"))


# ---------------------------------------------------------------- winter berry

def berries(look):
    light, dark = {"free": ("#e9c6cf", "#a8748a"), "working": ("#f8b9a4", "#d0705f"), "needs": ("#ff7a66", "#b3182c")}[look]
    berry = lambda x, y, r: oval(x, y, r, f"url(#{look})") + oval(x - r * .34, y - r * .38, r * .24, "#fff", r * .16, .8, -30)
    s = defs(ball(look, (0, light), (1, dark)), down("cap", (0, "#ffffff"), (1, "#c9d9ea")))
    halo = glow("glow", 0, 26, 55, 78, "#ff8a78", .45) if look == "needs" else ""
    s += line("M0 -30 C-10 -16 -20 -4 -24 8 M0 -30 C8 -18 18 -8 24 2", "#85797a", 5) + berry(25, 22, 25) + berry(-25, 28, 25) + berry(1, 60, 26)
    if look != "needs":  # still under snow
        snow = {"free": "M-49 24 C-50 -2 -24 -4 -10 4 C0 -10 46 -12 49 18 C42 26 36 14 26 20 C18 26 8 14 0 22 C-10 32 -18 20 -28 28 C-36 34 -44 30 -49 24 Z",
                "working": "M-46 16 C-42 -2 -18 -2 -8 12 C-16 18 -22 10 -30 17 C-36 22 -42 20 -46 16 Z M8 8 C14 -8 40 -8 46 10 C40 16 34 6 26 11 C20 16 14 13 8 8 Z"}[look]
        s += shape(snow, "url(#cap)")
    return put(halo + moves("dip", s, 0, -30), 54, 548)

def winter():
    tall = defs(down("bark", (0, "#a39a9b"), (1, "#75696b")), down("snow", (0, "#ffffff"), (1, "#c3d4e6")))
    tall += stem([(108, 1204), (96, 1010), (108, 790), (90, 570), (102, 360), (86, 180), (94, 24)], 19, 4, "url(#bark)")
    for points, w in (([(101, 940), (74, 890), (36, 862)], 9), ([(106, 760), (118, 720), (126, 700)], 8), ([(92, 500), (66, 474), (42, 484), (33, 522)], 8),
                      ([(100, 380), (72, 336), (36, 322)], 8), ([(88, 200), (66, 150), (44, 128)], 6)):
        tall += stem(points, w, 3, "url(#bark)")
    for points, w in (([(98, 936), (74, 888), (36, 860)], 17), ([(97, 376), (72, 334), (36, 320)], 16), ([(86, 196), (66, 148), (44, 126)], 13), ([(92, 498), (66, 472), (42, 480)], 12)):
        q = smooth(points)
        top = [(x, y - w * math.sin(math.pi * (i + .6) / (len(q) + .2))) for i, (x, y) in enumerate(q)]
        tall += shape(outline(q + top[::-1]) + " Z", "url(#snow)")
    tall += oval(74, 1202, 66, "url(#snow)", 34) + oval(44, 1206, 38, "#dbe6f1", 20)
    tall += "".join(oval(x, y, r, "#ffffff", o=.95) for x, y, r in ((24, 1040, 6), (52, 760, 5), (22, 700, 6.5), (62, 256, 5), (26, 220, 6), (68, 60, 5), (58, 1090, 4.5)))
    twig = lambda d, w: line(d, "#75666a", w)
    snow = lambda d: shape(d, "#fff")
    corner = twig("M38 -1 q8 -2 12 -10 M46 -4 q6 -1 9 -4", 1.5) + twig("M66 1 q8 1 13 7", 1.3) + twig("M0 36 q-6 -2 -9 -9", 1.4) + twig("M0 52 q5 -1 8 -7", 1.2) + twig(VINE, 2.6)
    corner += snow("M16 -.6 C22 -4.6 30 -4 36 -2.4 C38 -1.6 37 -.2 35 -.4 C29 -1.6 23 .2 18 .8 C15 1 14.6 .4 16 -.6 Z")
    corner += snow("M54 -.6 C60 -3.4 70 -1.6 80 -2 C88 -2.4 90 -1 88 -.4 C78 .8 66 .4 56 .6 C53 .6 52.6 0 54 -.6 Z") + snow("M48.6 -12.4 q3 -1.4 3.2 .8 q-1 3 -3.4 5 q-1.4 0 -.8 -1.6 Z")
    cap = "M-2.4 -1.8 C-2 -4.2 2.4 -4.2 2.6 -1.6 C1.6 -.4 .4 -1.6 -.6 -.8 C-1.6 -.2 -2.4 -.8 -2.4 -1.8 Z"
    corner += "".join(fruit(x, y, 3.3, "#f08f79", "#c04a39") + put(snow(cap), x, y) for x, y in ((17, 8.2), (8.2, 17.4)))
    return dict(name="Winter berry", tall=tall, entrance=berries, box=(54, 572, 150), hold=(54, 518), at=(33, 520), grow=1.38, sticker=sticker(corner, "#d3dfec", fill=shape("M12 12 h6 v-6 Z", "#000")),
                border=dict(color="#857a80", foot=7), button=dict(light="#f08f79", dark="#c04a39", sign="#ffffff"), line="#b9b3bd",
                chat=dict(agent="#fafbfd", user="#f5dcdc", text="#33303a", muted="#625f6c", code="#edf0f5", link="#3b62ab"))


# ---------------------------------------------------------------- lantern plant

def lantern(look):
    light, dark, k = {"free": ("#fbf0d2", "#cfb486", .98), "working": ("#f6c193", "#c97c4c", .98), "needs": ("#ffe9a0", "#d9501c", 1.02)}[look]
    rib = {"free": "#fffaf0", "working": "#fbdcb8", "needs": "#fff0bf"}[look]
    halo = glow("glow", 0, 64, 54, 96, "#ff9a3a", .6) if look == "needs" else ""
    if look == "needs":
        s = defs(ball(look, (0, light), (.35, "#ffbe55"), (.7, "#f8842c"), (1, dark), cx=.5, cy=.52, r=.62))
    else:
        s = defs(ball(look, (0, light), (1, dark), cx=.42, cy=.45, r=.7))
    s += shape("M0 0 C-35 -4 -50 30 -50 58 C-50 92 -20 108 0 132 C20 108 50 92 50 58 C50 30 35 -4 0 0 Z", f"url(#{look})")
    s += line("M0 4 C-26 30 -28 88 0 128 M0 4 C26 30 28 88 0 128", rib, 4, .55) + shape("M-13 4 C-10 -10 10 -10 13 4 C6 10 -6 10 -13 4 Z", "#7d9a80")
    return put(halo + moves("swing", s), 55, 500, 0, k)

def lantern_plant():
    def leaf(name):
        return shape("M0 0 C10 -26 38 -38 62 -26 C78 -18 88 -6 100 0 C84 10 72 26 50 28 C28 30 8 18 0 0 Z", f"url(#{name})") + line("M6 0 L84 0", "#b9ceb0", 3, .4)
    tall = defs(down("near", (0, "#8fa88a"), (1, "#4f6f63")), down("far", (0, "#769079"), (1, "#3f5b54")))
    tall += stem([(100, 1204), (108, 1020), (92, 820), (106, 620), (90, 420), (100, 220), (84, 40)], 13, 5, "url(#near)")
    tall += line("M96 490 C78 462 42 466 32 504", "#7d9a80", 7)
    for x, y, a, k, name in ((106, 1050, 206, .84, "near"), (94, 800, 160, .76, "near"), (94, 400, 206, .7, "near"),
                             (97, 250, 164, .7, "near"), (86, 80, 210, .56, "near"), (86, 60, -70, .5, "far")):
        tall += put(leaf(name), x, y, a, k)
    colors = (("#93b58c", "#6d9273"), ("#a9c79c", "#86ab80"))
    small = lambda x, y, a, k=1, kind=0: put(oval_leaf(11.5, 4, *colors[kind]), x, y, a, k)
    fruit_shape = shape("M0 0 C-35 -4 -50 30 -50 58 C-50 92 -20 108 0 132 C20 108 50 92 50 58 C50 30 35 -4 0 0 Z", "#ef9a55") + shape("M0 0 C35 -4 50 30 50 58 C50 92 20 108 0 132 C26 88 28 30 0 0 Z", "#dc7a3a")
    fruit_shape += line("M0 4 C-26 30 -28 88 0 128 M0 4 C26 30 28 88 0 128", "#ffd9a8", 4.5) + shape("M-15 6 C-12 -12 12 -12 15 6 C7 12 -7 12 -15 6 Z", "#6d9273")
    corner = line(VINE, "#6a8c6d", 2.2) + line("M52 -1 q4 3 3 6", "#6a8c6d", 1.3) + put(fruit_shape, 55, 3.5, -8, .085)
    corner += small(36, -1, -52) + small(42, 0, 38, .8, 1) + small(68, 1, -42, .9, 1) + small(78, 0, 34, .75) + small(90, 0, -6, .85)
    corner += small(0, 38, 215, .85, 1) + small(0, 48, 30, .7) + small(0, 58, 208, .75) + small(1, 68, 92, .8, 1)
    corner += small(3, 5, -128, .95) + small(6, 3, -80, .9, 1) + small(2, 8, 176, .85, 1) + put(fruit_shape, 3.4, 3.4, -45, .165)
    return dict(name="Lantern plant", tall=tall, entrance=lantern, box=(55, 564, 186), hold=(55, 500), at=(32, 502), grow=1.33, sticker=sticker(corner, "#fbe9d0"),
                border=dict(color="#7d9a80", foot=7), button=dict(light="#fff6cf", dark="#ffc64a", sign="#7a3c10"), line="#7d9a80", dark=True,
                chat=dict(agent="#2c3337", user="#4d443c", text="#ede8e0", muted="#b9bbb4", code="#22282c", link="#e6c25f"))


# ---------------------------------------------------------------- morning glory

def flower(look):
    """It always opens upward, from the same green cup."""
    cup = shape("M-6 2 C-14 -4 -16 -18 -13 -28 C-8 -24 -5 -22 0 -26 C5 -22 8 -24 13 -28 C16 -18 14 -4 6 2 Z", "#6d9a72")
    if look == "free":
        s = defs(down(look, (0, "#b79fd6"), (1, "#f0e6f6"))) + shape("M4 -136 C22 -118 40 -92 37 -66 C34 -42 18 -30 11 -12 L-11 -12 C-18 -30 -34 -42 -37 -66 C-40 -96 -16 -112 4 -136 Z", f"url(#{look})")
        s += shape("M4 -136 C-2 -104 30 -84 9 -14 L-2 -12 C10 -76 -24 -90 4 -136 Z", "#9c82c4", .5) + shape("M4 -136 C-16 -112 -40 -96 -37 -66 C-35 -48 -26 -40 -19 -28 C-24 -70 -20 -104 4 -136 Z", "#ffffff", .28)
    elif look == "working":
        s = defs(down(look, (0, "#8f98ea"), (1, "#dcdcf6")), ball("mouth", (0, "#fff6cf"), (.4, "#e9e9fc"), (1, "#a9b1f2"), cx=.5, cy=.6, r=.6))
        s += shape("M-10 -12 C-12 -42 -26 -66 -49 -88 L49 -88 C26 -66 12 -42 10 -12 Z", f"url(#{look})") + oval(0, -90, 50, "url(#mouth)", 19)
    else:
        s = glow("glow", 0, -76, 55, 70, "#9aa6ff", .5)
        s += defs(down(look, (0, "#4f57bd"), (.55, "#8a93e6"), (1, "#e2e1f8")),
                  ball("face", (0, "#fffbe0"), (.14, "#fff3c0"), (.36, "#e3e4fb"), (.66, "#929cec"), (1, "#5f66cc"), cx=.5, cy=.5, r=.5))
        s += shape("M-10 -12 C-11 -32 -18 -46 -34 -60 L34 -60 C18 -46 11 -32 10 -12 Z", f"url(#{look})")
        at = lambda r, a: f"{f(r * math.cos(math.radians(a)))} {f(r * math.sin(math.radians(a)))}"
        rim = "M" + at(48, -126) + "".join(f" Q{at(67, 72 * i - 90)} {at(48, 72 * i - 54)}" for i in range(5)) + " Z"
        rays = "".join(put(shape("M-3 -6 C-8 -20 -12 -36 -9 -50 C-4 -54 4 -54 9 -50 C12 -36 8 -20 3 -6 Z", "#ffffff", .3), a=72 * i) for i in range(5))
        s += put(shape(rim, "url(#face)") + rays + oval(0, 0, 9, "#fff6c4"), 0, -86, 0, 1.04, .84)
    return put(moves("bloom" if look == "needs" else "open", put(s, k=.92) if look == "free" else s), 57, 640) + put(cup, 57, 640)

def heart_leaf(name):
    return shape("M0 0 C-10 -12 -40 -10 -44 -36 C-46 -58 -18 -66 0 -92 C18 -66 46 -58 44 -36 C40 -10 10 -12 0 0 Z", f"url(#{name})") + line("M0 -6 L0 -70", "#cfe0c4", 3, .55)

def morning_glory():
    tall = defs(down("near", (0, "#a5c49a"), (1, "#5f8f6b")), down("far", (0, "#8fb389"), (1, "#4d7d5e")), down("vine", (0, "#8fb389"), (1, "#5f8f6b")))
    tall += stem([(98, 1204), (84, 1060), (108, 910), (86, 760), (106, 610), (88, 450), (106, 300), (86, 160), (96, 24)], 10, 4, "url(#vine)")
    tall += curl(96, 850, 190, 1, "#7ba57c") + curl(98, 360, 190, .95, "#7ba57c") + line("M89 738 C68 730 42 700 38 648", "#7ba57c", 7)
    for x, y, a, k, name in ((84, 1066, -64, .72, "near"), (92, 820, -78, .66, "near"), (90, 430, -56, .6, "near"), (104, 290, -74, .66, "near"),
                             (88, 150, -58, .54, "near"), (96, 36, -12, .44, "far")):
        tall += put(heart_leaf(name), x, y, a, k)
    half = "C18 -66 46 -58 44 -36 C40 -10 10 -12 0 0 Z"
    small = lambda x, y, a, k, color="#8fbf8c", shade="#69a075": put(shape(f"M0 0 C-10 -12 -40 -10 -44 -36 C-46 -58 -18 -66 0 -92 {half}", color) + shape(f"M0 0 L0 -92 {half}", shade) + line("M0 -6 V-68", "#e6f2dd", 4), x, y, a, k)
    pale = ("#a9d0a0", "#86b987")
    bud = lambda x, y, a: put(shape("M0 0 C-3 -2 -2.6 -8 0 -12 C2.6 -8 3 -2 0 0 Z", "#8c98ea") + shape("M0 0 C-3 -1 -2.6 -4 -1.6 -5 L0 -3 L1.6 -5 C2.6 -4 3 -1 0 0 Z", "#69a075"), x, y, a)
    corner = line(VINE, "#69a075", 2.2) + line("M66 1 c6 4 12 1 11 -3 c-1 -4 -7 -3 -6 0", "#69a075", 1.3)
    corner += small(34, 0, 28, .13) + small(46, 0, 150, .115, *pale) + bud(56, 0, 32) + small(84, 1, 150, .1, *pale) + small(91, 0, 82, .12)
    corner += small(0, 38, -64, .13, *pale) + bud(0, 49, 118) + small(0, 58, -70, .105) + small(1, 69, 182, .125) + small(3, 14, -118, .16, *pale) + small(14, 3, 22, .16)
    # a flower seen from the front; its middle is the button
    five = lambda d, color: "".join(put(shape(d, color), a=72 * i) for i in range(5))
    bloom = five("M0 0 C-7 -4 -8.6 -9.4 -4.6 -10.6 C-2.4 -11.4 -1 -10.8 0 -10 C1 -10.8 2.4 -11.4 4.6 -10.6 C8.6 -9.4 7 -4 0 0 Z", "#7f8ce6")
    bloom += oval(0, 0, 7.4, "#97a2ee") + five("M-1.7 -2 L0 -9.4 L1.7 -2 Z", "#f4f2ff") + oval(0, 0, 5.4, "#f4f2ff")
    corner += put(bloom, *BUTTON, -10, 1.08)
    return dict(name="Morning glory", tall=tall, entrance=flower, box=(57, 574, 150), hold=(57, 646), at=(38, 650), grow=1.33, sticker=sticker(corner, "#eaf3e4"),
                border=dict(color="#8089c4", foot=7), button=dict(light="#fff6c8", dark="#f3cf5e", sign="#5a4a86"), line="#9aa3d6",
                chat=dict(agent="#f9faf9", user="#dfe1f7", text="#292d3a", muted="#5b6071", code="#ebedf1", link="#4450b5"))


# ---------------------------------------------------------------- pine and moon

def bough(x, y, w, h, color):
    """One layer of a pine: its top at x, y; lit from the left."""
    left = f"C{f(x - w * .16)} {f(y + h * .45)} {f(x - w * .5)} {f(y + h * .8)} {f(x - w)} {f(y + h)} C{f(x - w * .6)} {f(y + h * 1.06)} {f(x - w * .3)} {f(y + h * 1.02)} {x} {f(y + h * .96)}"
    right = f"C{f(x + w * .3)} {f(y + h * 1.02)} {f(x + w * .6)} {f(y + h * 1.06)} {f(x + w)} {f(y + h)} C{f(x + w * .5)} {f(y + h * .8)} {f(x + w * .16)} {f(y + h * .45)} {x} {y} Z"
    return shape(f"M{x} {y} {left} {right}", f"url(#{color})") + shape(f"M{x} {y} L{x} {f(y + h * .96)} {right}", "#10262b", .22)

def moon(look):
    s = defs(ball("free", (0, "#e6f0f8"), (1, "#7ea6c8")), ball("working", (0, "#ffedbd"), (1, "#e0a94a")),
             ball("needs", (0, "#fff6cc"), (.55, "#ffd970"), (1, "#f0ae3a"), r=.8))
    if look == "needs":
        s += glow("glow", 0, 0, 49, 66, "#ffd980", .7) + oval(0, 0, 47.5, "url(#needs)")
        s += oval(-14, -10, 9, "#dda242", o=.35) + oval(12, 14, 13, "#dda242", o=.3)
    else:
        lit = {"free": "M10 -46 A47 47 0 1 0 10 46 C-30 28 -30 -28 10 -46 Z", "working": "M6 -46.6 A47 47 0 1 0 6 46.6 C26 24 26 -24 6 -46.6 Z"}[look]
        s += oval(0, 0, 47, "#456480") + shape(lit, f"url(#{look})")
    # a ring of light grows around it; the moon draws in a little, so the ring stays off the text
    light = "#dcebf8" if look == "free" else "#fff3cf"
    around = defs(ball(f"halo-{look}", (0, light, .8), (.72, light, .7), (1, light, 0), cx=.5, cy=.5, r=.5)) + oval(0, 0, 57, f"url(#halo-{look})")
    return put(f'<g class="move-light" opacity="0">{around}</g>' + moves("draw", s), 60, 250, 0, 1.22)

def pine():
    tall = defs(down("near", (0, "#6f9b8b"), (1, "#386560")), down("far", (0, "#7f9ea0"), (1, "#55757a")))
    for y, w, h in ((930, 16, 60), (972, 22, 74), (1026, 27, 86), (1088, 31, 104)):
        tall += bough(30, y, w, h, "far")
    tall += line("M84 1120 L84 1204", "#5e4c40", 13)
    for y, w, h in ((1018, 62, 140), (930, 55, 128), (846, 48, 118), (768, 41, 108), (696, 34, 100), (632, 27, 90), (576, 20, 80), (528, 12, 68)):
        tall += bough(84, y, w, h, "near")
    tall += "".join(oval(x, y, r, "#dfe7ee", o=o) for x, y, r, o in ((26, 70, 4.5, .8), (96, 110, 4, .7), (22, 400, 4, .7), (48, 500, 4.5, .6)))
    # a night hill bends round the corner: firs on top, the moon in the corner, stars down the side
    def sprig(x, y, a, size):
        """A small twig, with needles that point forward."""
        s = line(f"M0 0 H{size}", "#8a6a50", 1.2)
        for i in range(int((size - 1.4) / 2.6) + 1):
            t = 1.5 + 2.6 * i
            k = 5.2 * (1 - .35 * t / size)
            s += line(f"M{f(t)} 0 l{f(k * .75)} {f(-k * .66)}", ("#5fa08c", "#4a8a78")[i % 2], 1.25)
            s += line(f"M{f(t)} 0 l{f(k * .75)} {f(k * .66)}", ("#4a8a78", "#7fc0a8")[i % 2], 1.25)
        return put(s + line(f"M{size} 0 h3.1", "#7fc0a8", 1.25), x, y, a)
    cone = shape("M0 -1.6 C4 -4.4 9 -3 11.5 0 C9 3 4 4.4 0 1.6 Z", "#a5764f") + line("M3 -2.8 Q4.6 0 3 2.8 M6 -2.9 Q7.4 0 6 2.9 M8.6 -1.9 Q9.6 0 8.6 1.9", "#7a5236", .9)
    corner = line(VINE, "#8a6a50", 2) + sprig(33, -1, -26, 12) + sprig(50, -.4, 24, 11) + sprig(65, 1, -20, 11) + sprig(82, .6, -1, 11)
    corner += sprig(0, 33, 116, 10) + sprig(.8, 46, 64, 10) + sprig(1, 60, 91, 10) + put(cone, 42, .4, 72, .85)
    corner += sprig(8, 8, -135, 10) + sprig(8, 8, -172, 11) + sprig(8, 8, -98, 11) + oval(*BUTTON, 7.2, "#f4d98c")
    return dict(name="Pine and moon", tall=tall, entrance=moon, box=(60, 250, 140), hold=(60, 250), at=(40, 262), grow=1.35, sticker=sticker(corner, "#dcebe4"),
                border=dict(color="#6f9488", foot=28), button=dict(light="#fff0c0", dark="#e9b850", sign="#33280f"), line="#6f9488", dark=True,
                chat=dict(agent="#233034", user="#3b5450", text="#e6ecea", muted="#b8c4c1", code="#1b2629", link="#efcf7e"))


# ---------------------------------------------------------------- campfire

HIGH_FLAME = "M0 0 C-34 0 -50 -20 -46 -46 C-43 -66 -30 -74 -28 -92 C-16 -84 -12 -74 -12 -64 C-4 -84 -6 -112 10 -136 C14 -108 46 -84 46 -44 C46 -16 30 0 0 0 Z"
LOW_FLAME = "M0 0 C-34 0 -50 -14 -46 -34 C-42 -52 -22 -58 -12 -84 C0 -70 6 -62 14 -58 C20 -62 24 -66 26 -72 C40 -56 48 -44 46 -30 C44 -10 28 0 0 0 Z"

def fire(look):
    """The flames flicker; three sparks, unseen until then, fly up."""
    if look == "free":
        s = defs(down(look, (0, "#cf6a34"), (1, "#7a3119"))) + moves("flame", shape(LOW_FLAME, f"url(#{look})"))
        s += moves("inside", put(shape(LOW_FLAME, "#f3a24a", .95), 0, -2, 0, .5))
    elif look == "working":
        s = defs(down(look, (0, "#f9b040"), (1, "#dd6c20"))) + moves("flame", put(shape(LOW_FLAME, f"url(#{look})"), k=1, ky=1.25))
        s += moves("inside", put(shape(LOW_FLAME, "#ffe0a0", .85), 0, -3, 0, .5, .62))
    else:
        s = glow("glow", 0, -62, 56, 78, "#ff9a3a", .6) + defs(down(look, (0, "#ffb03c"), (1, "#e8501e")), down("inside", (0, "#ffd66a"), (1, "#fff3c4")))
        s += moves("flame", shape(HIGH_FLAME, f"url(#{look})")) + moves("inside", put(shape(HIGH_FLAME, "url(#inside)"), 1, -4, 0, .56))
    top = {"free": -70, "working": -86, "needs": -112}[look]
    s += "".join(put(f'<g class="move-spark{i}" opacity="0">{oval(0, 0, r, "#ffc46b")}</g>', x, top + y) for i, (x, y, r) in enumerate(((-10, 10, 4.5), (14, 0, 3.6), (4, 22, 3.8)), 1))
    return put(s, 58, 1106)

def campfire():
    tall = defs(down("smoke", (0, "#aab4be", 0), (.25, "#a3aeb9", .6), (1, "#8f9aa6", .85)), down("thin", (0, "#c5ccd3", 0), (.3, "#c0c8d0", .6), (1, "#b4bdc6", .7)))
    tall += stem([(70, 20), (92, 170), (56, 330), (88, 500), (54, 670), (78, 830), (60, 1010), (58, 1070)], 34, 12, "url(#smoke)")
    tall += stem([(100, 190), (72, 330), (98, 480), (66, 640), (80, 800), (62, 990), (58, 1060)], 16, 7, "url(#thin)")
    tall += defs(ball("stone", (0, "#8f9499"), (1, "#4c5258")), down("log", (0, "#9c7455"), (1, "#5f4232")))
    log = shape("M-54 -13 L54 -13 C60 -8 60 8 54 13 L-54 13 C-60 8 -60 -8 -54 -13 Z", "url(#log)")
    tall += put(log + oval(-54, 0, 7, "#c79d76", 13), 62, 1122, -12) + put(log + oval(54, 0, 7, "#c79d76", 13), 60, 1130, 13)
    tall += oval(20, 1172, 30, "url(#stone)", 25) + oval(104, 1174, 32, "url(#stone)", 26) + oval(62, 1182, 32, "url(#stone)", 25)
    def small(x, y, a, k, color, shade):
        """An oak leaf in autumn."""
        s = shape("M0 0 C1 -3 3 -3.6 4.4 -2.6 C5 -4.6 7.6 -4.6 8.2 -2.6 C10 -3.4 11.6 -1.6 12.4 0 Z", color) + shape("M0 0 C1 3 3 3.6 4.4 2.6 C5 4.6 7.6 4.6 8.2 2.6 C10 3.4 11.6 1.6 12.4 0 Z", shade)
        return put(s + line("M-2 0 H9", "#fbe3bd", .7), x, y, a, k)
    red, orange, yellow = ("#d9683a", "#b94f2b"), ("#f0a04a", "#dc7f30"), ("#f3c25c", "#dfa23e")
    corner = line(VINE, "#94694c", 2) + small(34, -1, -42, .8, *orange) + small(47, 0, 36, .75, *red) + small(62, 1, -38, .8, *yellow) + small(75, 1, 32, .7, *orange) + small(88, 0, -4, .8, *red)
    corner += small(0, 36, 150, .7, *yellow) + small(.6, 46, 30, .7, *red) + small(0, 55, 155, .7, *orange) + small(1, 66, 92, .8, *yellow)
    corner += put(shape(LOW_FLAME, "#ee7a26") + put(shape(LOW_FLAME, "#ffb347"), 0, -2, 0, .74), 9, 18, 0, .24)
    return dict(name="Campfire", tall=tall, entrance=fire, box=(58, 1044, 156), hold=(58, 1106), at=(42, 1108), grow=1.55, sticker=sticker(corner, "#fbead2"),
                border=dict(color="#b08a6c", foot=30), button=dict(light="#fff3c4", dark="#ffcf62", sign="#8a3a0c"), line="#b08a6c", dark=True,
                chat=dict(agent="#302c2b", user="#594436", text="#efe9e3", muted="#bfb6ae", code="#262221", link="#f3b36b"))


# ---------------------------------------------------------------- lake

def fishing_float(look):
    """It stands up when there is a bite."""
    light, dark, tilt = {"free": ("#4a9aa3", "#1d5863", -26), "working": ("#f7993f", "#c95a1a", -10), "needs": ("#f4684a", "#bd2a22", 0)}[look]
    s = glow("glow", 0, -20, 56, 82, "#ff8a66", .42) if look == "needs" else ""
    s += line("M0 -58 L0 -104", "#5b4a3c", 6) + oval(0, -106, 7, light) + defs(ball("low", (0, "#ffffff"), (1, "#cfd3cf")), ball(look, (0, light), (1, dark)))
    s += shape("M0 -60 C26 -58 38 -34 38 -10 C38 22 16 48 0 62 C-16 48 -38 22 -38 -10 C-38 -34 -26 -58 0 -60 Z", "url(#low)")
    s += shape("M0 -60 C26 -58 38 -34 38 -10 C20 -2 -20 -2 -38 -10 C-38 -34 -26 -58 0 -60 Z", f"url(#{look})")
    # the water covers its foot
    s = moves("bob", put(s, 56, 1034, tilt), 56, 1090) + shape("M14 1080 C26 1066 86 1066 98 1080 C96 1096 76 1103 56 1103 C36 1103 16 1096 14 1080 Z", "#a3c4c4")
    if look == "needs":
        s += '<ellipse cx="56" cy="1082" rx="46" ry="13" fill="none" stroke="#ffffff" stroke-width="5" opacity=".95"/>'
    s += put('<g class="move-ring" opacity="0"><ellipse rx="52" ry="15" fill="none" stroke="#ffffff" stroke-width="4"/></g>', 56, 1084)
    return s

def lake():
    tall = defs(down("reed", (0, "#a3ad7c"), (1, "#5f7560")), down("back", (0, "#b9c09a"), (1, "#84977e")), across("tail", (0, "#a87b52"), (1, "#6e4a32")))
    tall += oval(64, 1088, 56, "#a3c4c4", 17) + oval(52, 1122, 52, "#8bb1b3", 15) + oval(74, 1153, 46, "#739ea3", 13) + oval(50, 1181, 44, "#628e95", 11)
    for points, w0, w1, color in (([(84, 1092), (76, 900), (58, 560), (40, 300)], 11, 2, "back"), ([(108, 1092), (108, 980), (112, 700), (92, 470)], 12, 2, "back"),
                                  ([(98, 1094), (94, 800), (100, 420), (92, 90)], 9, 5, "reed"), ([(91, 1094), (82, 960), (70, 700), (74, 390)], 8, 5, "reed"),
                                  ([(103, 1094), (96, 900), (76, 640), (26, 520)], 13, 2, "reed")):
        tall += stem(points, w0, w1, f"url(#{color})")
    for x, y, h, a in ((93, 190, 62, -2), (73, 470, 54, 2)):
        tall += put(line(f"M0 {-h} L0 {-h - 34}", "#8b7a55", 4) + f'<rect x="-13" y="{-h}" width="26" height="{2 * h}" rx="13" fill="url(#tail)"/>', x, y, a)
    tall += oval(98, 1094, 20, "#5f8587", 6, .7)
    cattail = lambda x, y, a, size: put(line(f"M-10 0 H{size + 5}", "#8a9a68", 1.3) + f'<rect y="-2.6" width="{size}" height="5.2" rx="2.6" fill="#9a6a44"/>' + line(f"M3 -1 H{size - 4}", "#c59468", 1), x, y, a)
    pad = lambda x, y, a, r: put(shape("M0 0 L9.4 -3.4 A10 10 0 1 0 9.4 3.4 Z", "#7fb27a") + line("M0 0 H-8 M0 0 L-4 -6.8 M0 0 L-4 6.8", "#a9cf9f", 1.2), x, y, a, r / 10)
    lily = "".join(put(shape("M0 0 C-1.8 -1.6 -1.4 -4 0 -5 C1.4 -4 1.8 -1.6 0 0 Z", "#f7c4cf"), a=60 * i) for i in range(6)) + oval(0, 0, 1.2, "#f3cf5e")
    corner = line("M0 66 C-3 50 3 30 0 22 C0 8 8 0 22 0 C46 -4 66 3 96 -1", "#6f9160", 2.4) + line("M36 -1 C44 -4 50 -8 53 -13", "#8fa766", 1.6)
    corner += line("M20 2 C36 5 50 5 66 3 M3 26 C6 34 7 42 7 50", "#a3b574", 1.6) + cattail(64, -4, -10, 13) + cattail(80, 3.4, 6, 11)
    corner += pad(-.6, 43, -60, 5.6) + pad(.6, 66, 70, 7) + put(lily, -.4, 63.4, 0, .9) + pad(38, 2.6, 150, 4.6)
    # the float from above; its middle is the button
    corner += oval(*BUTTON, 10.4, "#8ec5c8") + oval(*BUTTON, 8.6, "#cdd8d7") + oval(*BUTTON, 7.9, "#ffffff") + oval(*BUTTON, 5.8, "#f6bd8d")
    return dict(name="Lake", tall=tall, entrance=fishing_float, box=(56, 1012, 176), hold=(56, 1090), at=(37, 1092), grow=1.38, sticker=sticker(corner, "#cfe5e6"),
                border=dict(color="#6d918f", foot=20), button=dict(light="#f99544", dark="#d8581a", sign="#ffffff"), line="#86a5a3",
                chat=dict(agent="#f7f9f8", user="#d2e0df", text="#25302f", muted="#556260", code="#e8eeec", link="#0f6c69"))


# ---------------------------------------------------------------- write them

# In the order of the theme list, which has two columns: light themes left, dark ones right.
THEMES = dict(grape=grape, pearl=pearl, winter=winter, lantern=lantern_plant, glory=morning_glory, pine=pine, lake=lake, fire=campfire)

def own_names(svg, prefix):
    """The same page can hold several drawings, so every color gets a name of its own."""
    return svg.replace('id="', f'id="{prefix}-').replace("url(#", f"url(#{prefix}-").replace('href="#', f'href="#{prefix}-')

def main():
    out = []
    for key, draw in THEMES.items():
        t = draw()
        (x, y, size), (hold_x, hold_y), (at_x, at_y), k = t["box"], t["hold"], t["at"], t["grow"]
        grown = lambda s: put(put(s, -hold_x, -hold_y), at_x, at_y, 0, k)
        x, y, size = at_x + (x - hold_x) * k, at_y + (y - hold_y) * k, size * k
        out.append(dict(
            key=key, name=t["name"], dark=t.get("dark", False), line=t["line"], chat=t["chat"],
            tall=own_names(t["tall"], f"{key}-tall"),
            entrance={look: own_names(grown(t["entrance"](look)), key) for look in LOOKS},
            box=dict(x=round(x - size / 2, 1), y=round(y - size / 2, 1), size=round(size, 1)),
            sticker=own_names(t["sticker"], f"{key}-sticker"), border=t["border"], button=t["button"],
        ))
    path = Path(__file__).parent.parent / "src" / "app" / "themes.json"
    path.write_text(json.dumps(out, indent=1) + "\n")
    print(f"wrote {len(out)} themes")

main()
