import type { Frame } from './comicLayout'
type Ink = CanvasRenderingContext2D
type Palette = ReturnType<typeof pencil>
function pencil(g: Ink, color: boolean) {
    const ink = color ? '#303149' : '#374253',
        mid = color ? '#797d9b' : '#8294a6',
        pale = color ? '#a7aec4' : '#bfcdd3'
    const paper = color ? '#fff3e2' : '#fffefa',
        white = '#fff',
        shade = color ? '#e3ceca' : '#e1e8e9',
        dark = color ? '#3f405b' : '#49596d'
    function path(s: string, fill = '', stroke = ink, width = 1.7) {
        const shape = new Path2D(s)
        if (fill) {
            g.fillStyle = fill
            g.fill(shape)
        }
        if (stroke) {
            g.lineWidth = width
            g.strokeStyle = stroke
            g.stroke(shape)
        }
        return shape
    }
    function line(x: number, y: number, b: number, c: number, tone = ink, width = 1) {
        g.beginPath()
        g.moveTo(x, y)
        g.lineTo(b, c)
        g.strokeStyle = tone
        g.lineWidth = width
        g.stroke()
    }
    function oval(x: number, y: number, w: number, h: number, tone = ink, border = '', width = 1) {
        g.beginPath()
        g.ellipse(x, y, w, h, 0, 0, Math.PI * 2)
        if (tone) {
            g.fillStyle = tone
            g.fill()
        }
        if (border) {
            g.strokeStyle = border
            g.lineWidth = width
            g.stroke()
        }
    }
    function box(x: number, y: number, w: number, h: number, tone = ink) {
        g.fillStyle = tone
        g.fillRect(x, y, w, h)
    }
    function hatch(shape: Path2D, spacing = 5, stroke = pale) {
        g.save()
        g.clip(shape)
        for (let i = -500; i < 600; i += spacing) line(i, -220, i - 305, 416, stroke, 0.65)
        g.restore()
    }
    return { g, color, ink, mid, pale, paper, white, shade, dark, path, line, oval, box, hatch }
}
function eye(p: Palette, x: number, y: number, size: number, dir: number, reaction: boolean) {
    const { g, ink, mid, white, path, oval, line, dark } = p
    g.save()
    g.translate(x, y)
    g.scale(size, size)
    path(reaction ? 'M-21 -21 Q-5 -34 19 -22' : 'M-22 -15 Q-10 -23 18 -17', '', ink, 1.7)
    const aperture = path(
        reaction ? 'M-17 -2 Q-4 -16 15 -5 L19 5 Q10 17 -11 12 Z' : 'M-19 -1 Q-8 -11 13 -6 L18 2 Q13 13 -11 9 Z',
        white,
        ''
    )
    g.save()
    g.clip(aperture)
    const cx = dir * 4 + (reaction ? 0 : 2)
    oval(cx, 1, 10.5, 13, mid, ink, 1.3)
    oval(cx, -3, 9.9, 10.8, dark)
    oval(cx, -1, 5.4, 8.4, ink)
    for (let i = 0; i < 8; i++) line(cx - 6 + i * 1.6, 9, cx - 4 + i * 1.3, 7, white, 0.45)
    oval(cx - 5, -4, 3.7, 3.2, white)
    oval(cx + 4, 5, 1.7, 1.6, white)
    g.restore()
    path(
        reaction
            ? 'M-24 -6 Q-17 -3 -12 -10 Q1 -16 15 -6 L18 1 Q7 -11 -7 -7 L-17 1 Z'
            : 'M-25 -5 L-20 -5 Q-4 -14 14 -7 L18 -1 Q3 -10 -8 -5 L-17 1 Z',
        ink,
        ink,
        0.5
    )
    path('M-18 -2 L-24 -8 M-16 -3 L-20 -9 M-12 -4 L-17 -9 M-13 8 Q-6 12 3 11 M9 10 L13 9 M-13 9 L-16 11', '', ink, 0.92)
    for (let i = 0; i < 6; i++) line(-17 + i * 4, 14, -19 + i * 4, 19, mid, 0.6)
    g.restore()
}
function person(
    p: Palette,
    x: number,
    y: number,
    scale: number,
    flip: number,
    mode: 'front' | 'back' | 'profile',
    surprise = false,
    long = true,
    lean = 0
) {
    const { g, ink, white, mid, pale, paper, shade, dark, path, line, hatch } = p
    g.save()
    g.translate(x, y)
    g.scale(scale * flip, scale)
    g.rotate(lean)
    const back = mode === 'back',
        profile = mode === 'profile'
    if (long) {
        path(
            'M-60 -40 Q-103 -61 -100 10 Q-99 69 -154 119 Q-126 112 -96 80 Q-112 117 -159 153 Q-87 141 -70 109 Q-79 148 -118 182 Q-49 158 -26 109 L-11 -28Z',
            dark
        )
        path(
            'M-63 -32 C-114 -36 -64 98 -155 139 M-94 -13 Q-69 76 -124 107 M-80 96 Q-98 137 -122 137 M-51 -33 Q-11 22 -88 169',
            '',
            pale,
            0.9
        )
        line(-78, -36, -63, -42, paper, 5)
    }
    path('M-27 30 L-27 85 L-82 128 L58 128 L26 75 L25 38Z', shade)
    path('M-28 37 L-9 88 L24 66 L24 37Z', mid, '')
    path(
        'M-30 68 L-46 84 L-88 96 Q-105 102 -111 141 L-134 335 L105 332 L97 133 Q95 108 74 97 L36 86 L25 68 L-3 104 Z',
        paper
    )
    const jacket = path(
        'M-43 76 L-83 95 Q-113 101 -116 145 L-133 350 L-86 350 L-71 234 L-79 323 L87 323 L79 213 L98 315 L134 321 L99 130 Q94 111 82 101 L39 84 L9 216Z',
        p.color ? '#77859e' : shade
    )
    hatch(jacket, 6, p.color ? '#9aa6b6' : pale)
    path(
        'M-52 83 L-64 117 L-49 125 L-61 134 L5 225 L-31 74 L-44 68Z M28 68 L50 83 L65 117 L50 125 L58 136 L10 226 L16 126Z',
        paper
    )
    path('M-24 76 L6 115 L29 78 L34 102 L16 130 L6 115 L-12 130 L-39 96Z', white)
    path('M0 119 L12 120 L15 129 L11 140 L20 182 L8 219 L-9 153 L4 137Z', ink)
    path(
        'M-95 109 Q-67 141 -78 189 L-103 239 M-106 165 L-84 188 L-98 191 M85 115 Q63 145 77 207 M72 180 L87 146 M-58 192 L-11 220 M45 170 L68 172 M33 179 L69 181',
        '',
        mid,
        1.3
    )
    g.save()
    g.translate(0, 0)
    g.rotate(surprise ? -0.085 : 0.035)
    if (back) {
        const base = path(
            'M-72 -17 Q-73 -89 2 -88 Q67 -89 73 -14 L66 33 L55 72 L55 45 L33 88 L29 68 L3 96 L-3 77 L-29 87 L-27 72 L-58 82 L-53 61 L-72 69Z',
            dark
        )
        hatch(base, 5.4, mid)
        path(
            'M-56 -44 Q-83 29 -54 62 M-24 -66 Q-61 39 -20 78 M26 -67 Q49 2 28 72 M50 -45 Q83 30 55 54 M-54 -32 Q-13 -53 56 -27',
            '',
            pale,
            1.2
        )
    } else {
        path('M-56 -29 Q-66 -79 -7 -81 Q54 -90 64 -33 L58 26 Q57 55 13 77 L-21 51 L-48 73Z', dark)
        const face = profile
            ? 'M-42 -37 Q-23 -80 38 -44 L52 -12 L58 4 L69 16 L60 21 L59 34 Q54 40 52 54 Q50 64 32 61 L9 60 Q-37 32 -35 12Z'
            : 'M-47 -27 Q-30 -75 38 -51 Q65 -36 56 -4 L54 25 Q51 47 22 64 Q16 70 5 65 Q-26 52 -41 27Z'
        path(face, paper)
        path('M-46 -29 L-30 26 L-26 40 L-10 54 L-17 36 L-20 1 L5 -24 L22 -11 L49 -28 L57 4 L57 -40Z', shade, '')
        path('M-41 2 Q-60 -8 -56 13 Q-50 36 -33 31 M-48 20 Q-49 6 -43 17', '', ink, 1.7)
        eye(p, profile ? 39 : 1, 5, profile ? 0.67 : 0.91, 1, surprise)
        if (!profile) eye(p, 43, 4, 0.55, 1, surprise)
        if (!profile) path('M27 16 L30 21 L26 22 M25 25 L28 24', '', mid, 1)
        if (surprise)
            path(profile ? 'M47 37 Q52 33 58 36 L54 41 L48 40 Z' : 'M12 40 Q21 35 29 38 Q21 49 12 40Z', white, ink, 1.2)
        else path(profile ? 'M43 37 L56 35 M49 39 L53 39' : 'M9 39 Q18 43 30 37 M21 44 L25 43', '', ink, 1.2)
        const hair = path(
            'M-69 41 L-65 19 Q-83 -28 -57 -59 L-69 -54 Q-49 -80 -18 -81 L-39 -85 Q-18 -94 4 -85 Q22 -102 39 -95 L26 -83 Q59 -79 68 -52 L75 -60 L71 -40 L82 -28 L66 -32 L74 -7 Q63 -13 45 -34 L49 -19 Q31 -25 24 -41 Q24 -23 8 -12 L11 -32 Q-5 -11 -25 -6 L-14 -23 Q-39 -3 -25 45 L-41 24 L-39 63 L-53 42 L-55 62Z',
            dark
        )
        hatch(hair, 5.5, mid)
        path(
            'M-72 -31 Q-42 -86 1 -80 Q47 -86 62 -60 M8 -74 Q7 -32 -31 -20 M-57 -40 Q-32 -55 -47 22 M-49 -51 Q-20 -56 -54 28 M21 -72 Q15 -46 30 -25 M41 -72 L63 -33 M-22 -8 Q-42 35 -15 58 M-27 -14 Q-48 40 -32 73',
            '',
            pale,
            1.05
        )
        path(
            'M-61 -38 L-43 -49 L-44 -44 L-17 -54 L-20 -49 L1 -54 L-10 -48 L-46 -40Z M20 -58 L46 -53 L42 -56 L58 -49 L38 -53 L40 -49 Z',
            pale,
            ''
        )
        path(
            'M-68 15 Q-85 -75 -11 -90 M-59 64 Q-43 42 -49 12 M30 -50 Q56 -4 86 -25 M31 -10 Q18 -28 23 -48 M-15 55 Q10 71 17 67',
            '',
            ink,
            0.7
        )
    }
    g.restore()
    g.restore()
}

function insert(p: Palette, hasPaper: boolean, key: boolean) {
    const { g, shade, ink, pale, paper, dark, mid, path, line, oval, hatch } = p
    g.save()
    g.rotate(-0.27)
    for (let i = -10; i < 11; i++) line(-320, i * 27, 320, i * 28.5, mid, i % 4 ? 1 : 2)
    if (key) {
        g.rotate(0.56)
        g.scale(1.12, 1.12)
        const steel = path(
            'M-49 -20 L102 -20 L119 -10 L119 0 L110 8 L102 7 L95 18 L79 9 L68 16 L52 7 L43 22 L12 22 L12 14 L-49 14Z',
            shade
        )
        hatch(steel, 4, mid)
        oval(-76, 1, 60, 54, paper, ink, 5)
        oval(-95, 1, 15, 23, shade, ink, 4)
        line(-21, -9, 110, -9, dark, 4)
        path('M-95 -18 C-146 -71 -233 0 -171 64 Q-113 96 -89 17', '', dark, 5)
        g.restore()
        return
    }
    path('M-340 45 L-60 19 L44 143 L-210 241Z', mid, '')
    path('M-232 147 L-127 36 Q-87 -2 -34 -6 L51 -72 Q103 -123 125 -57 L81 43 Q44 110 1 129 L-68 190Z', shade)
    if (hasPaper) {
        const paperEdge = path('M-96 -168 L142 -145 L117 106 L-112 80 Z', paper, ink, 3)
        path(
            'M-96 -168 L-75 -61 L142 -145 M-96 -168 L17 -18 L142 -145 M-112 80 L-24 -51 M117 106 L55 -58',
            '',
            mid,
            1.6
        )
        path('M-86 -160 L48 -144 M-102 70 L106 91 M131 -120 L115 66', '', pale, 1)
        g.save()
        g.clip(paperEdge)
        const fold = path('M-91 6 L34 54 L64 103 L-108 97Z', shade, '')
        hatch(fold, 6, pale)
        g.restore()
        oval(12, -20, 21, 20, dark, ink, 3)
        oval(12, -20, 15, 14, '', pale, 1)
        path('M3 -18 L10 -29 L21 -19 L11 -13Z', '', pale)
    } else {
        path(
            'M-87 -135 Q-85 -157 -60 -157 L76 -153 Q99 -151 98 -131 L92 110 Q92 132 78 133 L-70 128 Q-91 127 -91 109Z',
            mid,
            ink,
            4
        )
        path('M-79 -131 L89 -126 L83 101 L-81 96Z', paper)
        line(-66, -115, 78, 82, pale, 2)
    }
    const hand = path(
        'M-228 151 L-153 47 L-140 -16 Q-131 -31 -91 -57 L-64 -87 Q-49 -100 -42 -85 Q-32 -64 -65 -26 L-82 -6 L-57 3 Q-14 17 25 -3 Q50 -18 62 -1 Q70 15 35 36 L-21 58 Q-11 85 -44 123 L-95 200Z',
        paper,
        ink,
        3
    )
    g.save()
    g.clip(hand)
    const sh = path('M-181 61 L-120 18 L-109 73 L-21 33 L53 26 L-22 58 L-66 208 L-156 201Z', shade, '')
    hatch(sh, 5, pale)
    g.restore()
    path(
        'M-81 -8 L-98 8 M-96 -37 L-75 -33 M13 3 L23 15 L53 2 M-31 11 L-34 26 M-41 11 L-43 22 M-15 61 Q-60 64 -79 94 M-144 18 L-122 26 M-68 -80 L-53 -69',
        '',
        mid,
        1.9
    )
    path('M-225 80 L-64 176 L-166 266 L-320 201Z', dark, ink, 3)
    path('M-205 100 L-68 190 M-219 108 L-75 205', '', pale, 3)
    g.restore()
}
function backdrop(p: Palette, w: number, h: number, horizon: number, harbor: boolean, window: boolean) {
    const { g, ink, mid, pale, shade, paper, dark, white, line, path, box, oval } = p
    const sky = g.createLinearGradient(0, 0, 0, h * 0.7)
    sky.addColorStop(0, p.color ? '#92acc7' : '#c0d1dd')
    sky.addColorStop(0.88, p.color ? '#fce0c6' : '#faf9f3')
    sky.addColorStop(1, paper)
    g.fillStyle = sky
    g.fillRect(-w, -h, w * 3, h * 3)
    for (let i = 1; i <= 8; i++) {
        const y = horizon - i * i * h * 0.012,
            x = (i * 231) % Math.ceil(w)
        line(x - w * 0.3, y, x + w * 0.17, y, white, 2)
        line(x - w * 0.22, y + 3, x + w * 0.26, y + 3, pale)
    }
    box(-w, horizon, w * 3, 2 * h, shade)
    const step = w / 36
    for (let i = 0; i <= 36; i++) {
        const height = (1 + Math.cos(i * 9) * 0.28) * h * (0.06 + ((i * 17) % 8) * 0.008)
        box(i * step, horizon - height, step + 1, height, i % 2 ? pale : mid)
        if (i % 4 === 1) box(i * step, horizon - height - 6, step * 0.4, 6, mid)
    }
    line(-w, horizon, w * 2, horizon, ink, 1.4)
    const vp = w * 0.64
    if (harbor) {
        for (let i = 0; i < 45; i++) {
            const dx = (i * 101) % Math.ceil(w)
            line(dx, horizon + 4 + i * 2, dx + ((i * 37) % 128), horizon + 4 + i * 2, i % 3 ? white : pale, 1.8)
        }
        g.save()
        g.translate(vp, horizon)
        const s = Math.min(w / 560, h / 360, horizon / 215)
        g.scale(s, s)
        path('M-152 12 L-89 -7 L48 -3 L118 18 L760 82 L870 1250 L-1380 1250Z', pale)
        path('M-152 12 L-1380 1250 L-1380 1300 L-127 14Z', dark)
        for (let k = 1; k < 13; k++) {
            const z = k * k * 4.2
            line(-143 - z, z + 8, 750, z + 15, mid, 1 + Math.min(k * 0.15, 1.8))
        }
        for (let k = -4; k < 11; k++) line(-91 + k * 14, 5, -90 + k * 230, 850, mid, 1.3)
        for (let k = 0; k < 9; k++) {
            const z = k * k * 5
            const x = -132 - z
            box(x, -25 + z * 0.64, 4 + z * 0.075, 42 + z * 0.36, dark)
            line(x, -21 + z * 0.64, x + 3 + z * 0.068, -21 + z * 0.64, paper, 2)
            if (k) {
                const a = (k - 1) * (k - 1) * 5
                path(
                    'M' +
                        (-132 - a) +
                        ' ' +
                        (-14 + a * 0.64) +
                        ' Q' +
                        (x + 9) +
                        ' ' +
                        (18 + z * 0.9) +
                        ' ' +
                        x +
                        ' ' +
                        (-14 + z * 0.64),
                    '',
                    ink,
                    1 + z / 100
                )
            }
        }
        path('M-31 -1 L-21 -142 L13 -142 L24 -1Z', paper)
        path('M-16 -139 L-5 -139 L-7 -6 L-18 -6Z', shade, '')
        path('M-24 -107 L15 -107 L16 -83 L-25 -83 Z M-28 -57 L19 -57 L21 -31 L-29 -31 Z', dark)
        box(-31, -143, 56, 5)
        box(-20, -165, 34, 23, white)
        for (let i = -20; i < 20; i += 9) box(i, -168, 2, 26)
        for (let i = -31; i < 29; i += 9) box(i, -153, 2, 12)
        line(-32, -154, 26, -154)
        line(-4, -168, -4, -190)
        path('M-28 -165 L-4 -182 L20 -165Z', dark)
        box(-6, -77, 6, 9)
        box(-5, -132, 5, 12)
        path('M-260 6 L-196 -24 L-138 -19 L-105 8Z M45 3 L55 -46 L140 -34 L157 14Z', shade)
        for (let i = 0; i < 9; i++) line(43 + i * 14, 4 + i * 1.62, 43 + i * 14, -9 + i * 1.62, dark, 2)
        line(43, -9, 155, 4, dark, 2)
        for (let i = 0; i < 3; i++) {
            const x = -265 + i * 73,
                y = -65 - ((i * 57) % 55)
            path('M' + x + ' ' + y + ' q11 -3 19 6 q7 -8 19 -7 q-10 0 -19 12Z', ink, ink, 0.5)
        }
        g.restore()
    } else {
        for (let i = -9; i < 12; i++) line(vp, horizon, i * w * 0.18, h, mid, 0.9)
        for (let i = 0; i < 9; i++)
            line(-60, horizon + (h - horizon) * (i / 8) ** 2, w + 60, horizon + (h - horizon) * (i / 8) ** 2, pale)
        for (const side of [-1, 1]) {
            const edge = side < 0 ? 0 : w
            for (let n = 0; n < 6; n++) {
                const f = 1 / (1 + n * 0.58)
                const x = vp + (edge - vp) * f
                const base = horizon + (h - horizon) * f * 0.52
                box(x - 8 * f, horizon - 1.2 * h * f, 14 * f, h * 1.2 * f + base - horizon, mid)
                for (const k of [0.24, 0.46, 0.7]) line(vp, horizon, x, horizon - h * k * f, pale, 1)
                line(vp, horizon, x, base, dark, 1.35)
            }
        }
    }
    if (window) {
        box(w * 0.22 - 10, -20, 18, h + 100, dark)
        box(w * 0.22 + 4, -20, 4, h + 100, paper)
        box(-24, h * 0.83, w + 50, 16, dark)
        box(-24, h * 0.83 - 3, w + 50, 3, white)
        for (let i = 0; i < 48; i++) {
            const x = (i * 1337) % w,
                y = (i * i * 2957) % h,
                r = 1 + ((i * 7) % 6)
            oval(x, y, r * 0.58, r, shade, mid, 0.6)
            oval(x - r * 0.19, y - r * 0.35, r * 0.32, r * 0.38, white)
            if (i % 4 === 1) line(x, y, x + 4, y - 23, white, 0.9)
        }
    }
}

/** Disposable camera thumbnails. These never enter the artwork library or
 * the export path. The pose and props are guides, not a claim about a cast. */
export function sketch(ctx: Ink, { box: b, cut }: Frame, manga: boolean) {
    ctx.save()
    const scale = Math.min(b.w / 480, b.h / 340)
    ctx.translate(b.x, b.y)
    ctx.scale(scale, scale)
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    const w = b.w / scale,
        h = b.h / scale
    const c = cut.composition,
        shot = cut.shot,
        p = pencil(ctx, !manga)
    const x = w * (c?.anchor === 'left' ? 0.32 : c?.anchor === 'right' ? 0.68 : 0.5)
    const flip = c?.gaze === 'left' ? -1 : c?.gaze === 'right' ? 1 : x > w / 2 ? -1 : 1
    const horizon = h * (c?.view === 'below' ? 0.77 : c?.view === 'above' ? 0.39 : 0.56)
    const harbor = /lighthouse|port\b|harbor|beacon|pier|sea\b|dock/i.test(cut.visual)
    const window = /window|raindrop|pane/i.test(cut.visual)
    backdrop(p, w, h, horizon, harbor, window)
    if (shot === 'extreme') {
        ctx.save()
        ctx.translate(w * 0.5, h * 0.43)
        ctx.scale(flip, 1)
        ctx.rotate(c?.focus ? 0.11 : -0.05)
        const s = Math.max(w / 162, h / 88)
        ctx.scale(s, s)
        p.box(-190, -120, 380, 240, p.paper)
        p.path('M-120 -13 L-49 -48 L98 -35 L-36 -21 L-98 10Z', p.shade, '')
        eye(p, 0, 0, 2.1, 1, true)
        p.path(
            'M-118 -60 L-56 -123 L85 -96 L-22 -44 L-70 -23 L-16 -67 L-92 22 L-70 -26 L-105 49Z M80 -69 L101 -24 L125 57 L87 -5 L106 47 L70 -2 L49 -34Z',
            p.dark,
            p.ink,
            1
        )
        for (let i = 0; i < 15; i++) p.line(-103 + i * 3, -32, -83 + i * 4, 22, p.mid, 0.65)
        ctx.restore()
    } else if (shot === 'detail' || shot === 'pov') {
        ctx.save()
        ctx.translate(w * 0.5, h * 0.52)
        ctx.scale(1.03, 1.03)
        insert(p, /note|paper|letter|page|envelope|card|book/i.test(cut.visual), /\bkey\b/i.test(cut.visual))
        ctx.restore()
    } else if (!['wide', 'empty'].includes(shot) && c?.anchor !== 'empty') {
        const s = Math.min(w / 370, h / 352)
        const lift = c?.gaze === 'down' ? 0.1 : c?.gaze === 'up' ? -0.12 : 0
        if (shot === 'pair') {
            person(p, w * 0.27, h * 0.38, s, 1, 'profile', false, false)
            person(p, w * 0.76, h * 0.36, s, -1, 'front', false, true)
        } else if (shot === 'shoulder') {
            person(p, x, h * 0.42, s * 1.21, flip, 'front', cut.purpose === 'reveal', true, lift)
            person(p, w * (flip === 1 ? 0.93 : 0.07), h * 0.47, s * 1.62, -flip, 'back', false, false, -0.11)
        } else {
            const full = shot === 'full' || shot === 'overhead' || shot === 'silhouette'
            const sharp = shot === 'close' || shot === 'reaction'
            const z = sharp ? Math.min(w / 215, h / 180) : full ? h / 435 : s * 1.35
            const top = sharp ? 0.45 : full ? 0.27 : 0.4
            const mode =
                shot === 'back' || c?.view === 'behind'
                    ? 'back'
                    : shot === 'profile' || c?.view === 'side'
                      ? 'profile'
                      : 'front'
            person(
                p,
                x,
                h * top,
                z,
                flip,
                mode,
                shot === 'reaction' || cut.purpose === 'impact',
                true,
                lift + (shot === 'slant' ? 0.27 : 0)
            )
        }
    }
    if (cut.purpose === 'impact' || shot === 'slant') {
        for (let i = 0; i < 88; i++) {
            const t = (2 * Math.PI * i) / 88
            const x = Math.cos(t) * w,
                y = Math.sin(t) * h,
                d = 0.33 + ((i * 13) % 19) / 115
            p.line(
                w * 0.5 + x,
                h * 0.5 + y,
                w * 0.5 + x * d,
                h * 0.5 + y * d,
                i % 3 ? p.dark : p.white,
                i % 7 === 0 ? 3 : 1
            )
        }
    }
    ctx.restore()
}
