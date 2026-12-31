/**
 * WebGL2 20x28 deformable quad-mesh idle puppet.
 * Renders localized chest breathing, bottom-anchored organic dual-frequency sway,
 * upper-head tilt, subtle speaking liveliness, and 250ms GPU expression crossfading.
 * Automatically falls back cleanly if WebGL2 is unavailable or context is lost.
 */

export type PuppetOptions = {
    power: number
    breath: boolean
    sway: boolean
    head: boolean
    speaking: boolean
    still: boolean
    paused: boolean
}

export type PuppetController = {
    setSource(source: HTMLCanvasElement, immediate?: boolean): void
    update(opts: PuppetOptions): void
    resize(): void
    destroy(): void
}

const GRID_X = 20
const GRID_Y = 28
const CROSSFADE_MS = 250

const VERT_SRC = `#version 300 es
precision highp float;
in vec2 aPos;
in vec2 aUv;
uniform vec2 uSize;
uniform float uBreath;
uniform float uSway;
uniform float uHead;
uniform float uAsym;
uniform float uSpeak;
out vec2 vUv;

float smooth01(float e0, float e1, float x) {
    float t = clamp((x - e0) / (e1 - e0), 0.0, 1.0);
    return t * t * (3.0 - 2.0 * t);
}

void main() {
    vUv = aUv;
    float u = aUv.x;
    float v = aUv.y; // 0 = top, 1 = bottom
    vec2 q = aPos * uSize;

    // 1. Torso/chest breathing mask (localized to upper-mid torso)
    float mBreath = smooth01(0.18, 0.43, v) * (1.0 - smooth01(0.76, 0.98, v));
    float b = uBreath * mBreath;
    q.x *= (1.0 + b);
    q.y += b * uSize.y * 0.13;

    // 2. Bottom-anchored organic body sway
    float mSway = 1.0 - 0.65 * v;
    q.x += uSway * mSway * (1.0 + uAsym * (u - 0.5));

    // 3. Upper-head/shoulder subtle tilt around neck pivot
    float mHead = 1.0 - smooth01(0.23, 0.51, v);
    float ang = uHead * mHead;
    float s = sin(ang);
    float pivotY = uSize.y * 0.17;
    q += s * vec2(-(q.y - pivotY), q.x);

    // 4. Subtle vertical lift while speaking
    q.y += uSpeak * (1.0 - v * 0.7) * uSize.y * 0.008;

    vec2 clip = (q / max(uSize, vec2(1.0))) * 2.0;
    gl_Position = vec4(clip.x, clip.y, 0.0, 1.0);
}
`

const FRAG_SRC = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uCurr;
uniform sampler2D uPrev;
uniform float uBlend;
uniform float uHasPrev;
out vec4 outColor;

void main() {
    vec4 curr = texture(uCurr, vUv);
    if (uHasPrev > 0.5 && uBlend < 0.999) {
        vec4 prev = texture(uPrev, vUv);
        outColor = mix(prev, curr, uBlend);
    } else {
        outColor = curr;
    }
}
`

function hashSeed(input: string): number {
    let h = 2166136261 >>> 0
    for (let i = 0; i < input.length; i++) {
        h ^= input.charCodeAt(i)
        h = Math.imul(h, 16777619) >>> 0
    }
    return h
}

function seededMotion(name: string) {
    let s = hashSeed(name || 'actor')
    const next = () => {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0
        return s / 4294967296
    }
    return {
        breathRate: 1.5 + next() * 0.75,
        breathAmp: 0.7 + next() * 0.7,
        breathPhase: next() * Math.PI * 2,
        swayRate: 0.55 + next() * 0.62,
        swayAmp: 0.55 + next() * 0.9,
        swayPhase: next() * Math.PI * 2,
        swayExtra: next() * Math.PI * 2,
        headRate: 0.38 + next() * 0.52,
        headAmp: 0.55 + next() * 0.85,
        headPhase: next() * Math.PI * 2,
        asymmetry: (next() - 0.5) * 0.5
    }
}

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
    const shader = gl.createShader(type)
    if (!shader) return null
    gl.shaderSource(shader, src)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        gl.deleteShader(shader)
        return null
    }
    return shader
}

function createMeshBuffers(gl: WebGL2RenderingContext) {
    const cols = GRID_X + 1
    const rows = GRID_Y + 1
    const verts = new Float32Array(cols * rows * 4)
    let vi = 0
    for (let y = 0; y < rows; y++) {
        const v = y / GRID_Y
        const py = 0.5 - v // +0.5 at top, -0.5 at bottom
        for (let x = 0; x < cols; x++) {
            const u = x / GRID_X
            const px = u - 0.5
            verts[vi++] = px
            verts[vi++] = py
            verts[vi++] = u
            verts[vi++] = v
        }
    }
    const indices = new Uint16Array(GRID_X * GRID_Y * 6)
    let ii = 0
    for (let y = 0; y < GRID_Y; y++) {
        for (let x = 0; x < GRID_X; x++) {
            const a = y * cols + x
            const b = a + 1
            const c = a + cols
            const d = c + 1
            indices[ii++] = a
            indices[ii++] = c
            indices[ii++] = b
            indices[ii++] = b
            indices[ii++] = c
            indices[ii++] = d
        }
    }
    return { verts, indices }
}

function createTexture(gl: WebGL2RenderingContext): WebGLTexture | null {
    const tex = gl.createTexture()
    if (!tex) return null
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    return tex
}

export function createWebGLPuppet(
    canvas: HTMLCanvasElement,
    actorName: string,
    initial: PuppetOptions
): PuppetController | null {
    let gl: WebGL2RenderingContext | null = null
    try {
        gl = canvas.getContext('webgl2', {
            alpha: true,
            antialias: false,
            depth: false,
            stencil: false,
            premultipliedAlpha: true,
            preserveDrawingBuffer: false,
            desynchronized: true
        })
    } catch {
        return null
    }
    if (!gl) return null

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC)
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC)
    if (!vs || !fs) {
        if (vs) gl.deleteShader(vs)
        if (fs) gl.deleteShader(fs)
        return null
    }
    const program = gl.createProgram()
    if (!program) {
        gl.deleteShader(vs)
        gl.deleteShader(fs)
        return null
    }
    gl.attachShader(program, vs)
    gl.attachShader(program, fs)
    gl.linkProgram(program)
    gl.deleteShader(vs)
    gl.deleteShader(fs)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        gl.deleteProgram(program)
        return null
    }

    const vao = gl.createVertexArray()
    const vbo = gl.createBuffer()
    const ibo = gl.createBuffer()
    let texCurr = createTexture(gl)
    let texPrev = createTexture(gl)
    if (!vao || !vbo || !ibo || !texCurr || !texPrev) {
        gl.deleteProgram(program)
        return null
    }

    const { verts, indices } = createMeshBuffers(gl)
    gl.bindVertexArray(vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo)
    gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo)
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW)

    const locPos = gl.getAttribLocation(program, 'aPos')
    const locUv = gl.getAttribLocation(program, 'aUv')
    gl.enableVertexAttribArray(locPos)
    gl.vertexAttribPointer(locPos, 2, gl.FLOAT, false, 16, 0)
    gl.enableVertexAttribArray(locUv)
    gl.vertexAttribPointer(locUv, 2, gl.FLOAT, false, 16, 8)
    gl.bindVertexArray(null)

    const uSize = gl.getUniformLocation(program, 'uSize')
    const uBreath = gl.getUniformLocation(program, 'uBreath')
    const uSway = gl.getUniformLocation(program, 'uSway')
    const uHead = gl.getUniformLocation(program, 'uHead')
    const uAsym = gl.getUniformLocation(program, 'uAsym')
    const uSpeak = gl.getUniformLocation(program, 'uSpeak')
    const uCurr = gl.getUniformLocation(program, 'uCurr')
    const uPrev = gl.getUniformLocation(program, 'uPrev')
    const uBlend = gl.getUniformLocation(program, 'uBlend')
    const uHasPrev = gl.getUniformLocation(program, 'uHasPrev')

    const seed = seededMotion(actorName)
    let opts: PuppetOptions = { ...initial }
    let hasCurr = false
    let hasPrev = false
    let blendStart = 0
    let busyUntil = 0
    let destroyed = false
    let raf = 0
    let lastDraw = 0
    let lastSource: HTMLCanvasElement | undefined

    function syncSize(): boolean {
        if (!gl || destroyed) return false
        const rect = canvas.getBoundingClientRect()
        const cssW = Math.max(2, Math.round(rect.width || lastSource?.width || 300))
        const cssH = Math.max(2, Math.round(rect.height || lastSource?.height || 450))
        const dpr = Math.min(1.5, window.devicePixelRatio || 1, Math.sqrt(780000 / Math.max(1, cssW * cssH)))
        const w = Math.max(2, Math.round(cssW * dpr))
        const h = Math.max(2, Math.round(cssH * dpr))
        if (Math.abs(canvas.width - w) < 2 && Math.abs(canvas.height - h) < 2) return false
        canvas.width = w
        canvas.height = h
        gl.viewport(0, 0, canvas.width, canvas.height)
        return true
    }

    function uploadTexture(tex: WebGLTexture, source: HTMLCanvasElement) {
        if (!gl) return
        gl.bindTexture(gl.TEXTURE_2D, tex)
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1)
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source)
    }

    function drawFrame(now: number) {
        if (!gl || destroyed || !hasCurr) return
        const t = now * 0.001
        const power = opts.still ? 0 : Math.max(0, Math.min(1.5, opts.power))
        const iw = canvas.width || 1
        const ih = canvas.height || 1

        const breath = opts.breath && power > 0
            ? Math.sin(t * seed.breathRate + seed.breathPhase) * seed.breathAmp * 0.0075 * power
            : 0
        const sway = opts.sway && power > 0
            ? (Math.sin(t * seed.swayRate + seed.swayPhase) + 0.23 * Math.sin(t * seed.swayRate * 0.47 + seed.swayExtra)) *
              seed.swayAmp *
              iw *
              0.0085 *
              power
            : 0
        const head = opts.head && power > 0
            ? Math.sin(t * seed.headRate + seed.headPhase) * seed.headAmp * 0.032 * power
            : 0
        const speak = opts.speaking && power > 0 ? Math.abs(Math.sin(t * 7.2)) * Math.min(1, power + 0.3) : 0

        const blend = hasPrev ? Math.min(1, (now - blendStart) / CROSSFADE_MS) : 1
        if (blend >= 1) hasPrev = false

        gl.clearColor(0, 0, 0, 0)
        gl.clear(gl.COLOR_BUFFER_BIT)
        gl.enable(gl.BLEND)
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
        gl.useProgram(program)
        gl.bindVertexArray(vao)

        gl.uniform2f(uSize, iw, ih)
        gl.uniform1f(uBreath, breath)
        gl.uniform1f(uSway, sway)
        gl.uniform1f(uHead, head)
        gl.uniform1f(uAsym, seed.asymmetry)
        gl.uniform1f(uSpeak, speak)
        gl.uniform1f(uBlend, blend)
        gl.uniform1f(uHasPrev, hasPrev ? 1 : 0)

        gl.activeTexture(gl.TEXTURE0)
        gl.bindTexture(gl.TEXTURE_2D, texCurr)
        gl.uniform1i(uCurr, 0)

        gl.activeTexture(gl.TEXTURE1)
        gl.bindTexture(gl.TEXTURE_2D, texPrev)
        gl.uniform1i(uPrev, 1)

        gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0)
        gl.bindVertexArray(null)
    }

    function needsLoop() {
        if (destroyed || !hasCurr || opts.paused || document.hidden) return false
        if (hasPrev) return true
        return !opts.still && opts.power > 0 && (opts.breath || opts.sway || opts.head || opts.speaking)
    }

    function tick(now: number) {
        raf = 0
        if (destroyed || !hasCurr) return
        const targetFps = hasPrev || opts.speaking || now < busyUntil ? 30 : 15
        const minGap = 1000 / targetFps
        if (now - lastDraw >= minGap - 1) {
            lastDraw = now
            drawFrame(now)
        }
        if (needsLoop()) {
            raf = requestAnimationFrame(tick)
        }
    }

    function schedule() {
        if (destroyed || !hasCurr) return
        if (!raf) {
            if (needsLoop()) {
                raf = requestAnimationFrame(tick)
            } else {
                drawFrame(performance.now())
            }
        }
    }

    const onVisibility = () => {
        if (!document.hidden) schedule()
    }
    document.addEventListener('visibilitychange', onVisibility)

    let resizeTimer: ReturnType<typeof setTimeout> | undefined
    const ro =
        typeof ResizeObserver === 'function'
            ? new ResizeObserver(() => {
                  clearTimeout(resizeTimer)
                  resizeTimer = setTimeout(() => {
                      if (!destroyed && syncSize()) drawFrame(performance.now())
                  }, 110)
              })
            : undefined
    ro?.observe(canvas)

    return {
        setSource(source: HTMLCanvasElement, immediate = false) {
            if (destroyed || !gl || !texCurr || !texPrev) return
            if (hasCurr && source === lastSource) {
                if (syncSize()) drawFrame(performance.now())
                return
            }
            lastSource = source
            syncSize()
            if (hasCurr && !immediate && !opts.still) {
                const tmp = texPrev
                texPrev = texCurr
                texCurr = tmp
                hasPrev = true
                blendStart = performance.now()
            } else {
                hasPrev = false
            }
            uploadTexture(texCurr, source)
            hasCurr = true
            busyUntil = performance.now() + 3000
            lastDraw = 0
            drawFrame(performance.now())
            schedule()
        },
        update(next: PuppetOptions) {
            if (
                opts.power === next.power &&
                opts.breath === next.breath &&
                opts.sway === next.sway &&
                opts.head === next.head &&
                opts.speaking === next.speaking &&
                opts.still === next.still &&
                opts.paused === next.paused
            )
                return
            const wasSpeaking = opts.speaking
            opts = { ...next }
            if (next.speaking && !wasSpeaking) busyUntil = performance.now() + 3000
            if (hasCurr) {
                if (!needsLoop() && raf) {
                    cancelAnimationFrame(raf)
                    raf = 0
                }
                if (!opts.paused) drawFrame(performance.now())
                schedule()
            }
        },
        resize() {
            syncSize()
            drawFrame(performance.now())
        },
        destroy() {
            destroyed = true
            clearTimeout(resizeTimer)
            if (raf) cancelAnimationFrame(raf)
            ro?.disconnect()
            document.removeEventListener('visibilitychange', onVisibility)
            if (gl) {
                if (texCurr) gl.deleteTexture(texCurr)
                if (texPrev) gl.deleteTexture(texPrev)
                gl.deleteBuffer(vbo)
                gl.deleteBuffer(ibo)
                gl.deleteVertexArray(vao)
                gl.deleteProgram(program)
                // Release GPU WebGL2 context slot immediately so switching actors/drawers never hits browser limits
                try {
                    gl.getExtension('WEBGL_lose_context')?.loseContext()
                } catch {}
            }
        }
    }
}
