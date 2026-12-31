import type { Box, Letter } from './edition'

type Point = { x: number; y: number }

/** Follow a ray to the edge of a soft oval. Longer dialogue and narrower
 * panels need squarer shoulders so the first and last lines stay inside. */
export function outline(rect: Box, rows: number, angle: number) {
    const a = rect.w / 2,
        b = rect.h / 2
    const x = Math.cos(angle),
        y = Math.sin(angle)
    const n = Math.min(5.5, 2.05 + Math.max(0, rows - 1) * 0.58)
    const d = (Math.abs(x / a) ** n + Math.abs(y / b) ** n) ** (-1 / n)
    return { x: rect.x + a + x * d, y: rect.y + b + y * d }
}

/** The speaker is an aim point, not the end of a line crossing their face. */
export function tail(rect: Box, rows: number, font: number, target: Point, full: boolean) {
    const x = target.x - (rect.x + rect.w * 0.5),
        y = target.y - (rect.y + rect.h * 0.5)
    const angle = Math.atan2(y, x)
    const edge = outline(rect, rows, angle)
    const radius = Math.hypot(edge.x - rect.x - rect.w * 0.5, edge.y - rect.y - rect.h * 0.5)
    const distance = Math.hypot(x, y) - radius
    if (distance < font * 0.35) return
    const length = full ? distance : Math.min(distance * 0.85, font * 1.48)
    const width = Math.min(length * 0.36, font * 0.39, Math.min(rect.h, rect.w) * 0.15)
    const bend = (x < 0 ? 1 : -1) * width * 0.86
    const offset = (forward: number, across: number) => ({
        x: edge.x + Math.cos(angle) * forward - Math.sin(angle) * across,
        y: edge.y + Math.sin(angle) * forward + Math.cos(angle) * across
    })
    return {
        angle,
        arc: Math.atan2(width, radius),
        end: offset(length, 0),
        first: offset(length * 0.45, bend - width * 0.5),
        second: offset(length * 0.35, bend + width * 0.35),
        trail: [offset(length * 0.48, bend * 0.16), offset(length, 0)]
    }
}

export function drawBalloon(
    ctx: CanvasRenderingContext2D,
    rect: Box,
    letter: Letter,
    font: number,
    rows: number,
    target?: Point
) {
    const path = target && letter.tail !== 'none' && tail(rect, rows, font, target, letter.tail === 'full')
    const point = path && letter.kind === 'speech' ? path : undefined
    const start = point ? point.angle + point.arc : 0
    const length = Math.PI * 2 - (point ? point.arc * 2 : 0)
    const first = outline(rect, rows, start)
    ctx.beginPath()
    ctx.moveTo(first.x, first.y)
    for (let i = 1; i <= 144; i++) {
        const next = outline(rect, rows, start + (length * i) / 144)
        ctx.lineTo(next.x, next.y)
    }
    if (point) {
        ctx.quadraticCurveTo(point.first.x, point.first.y, point.end.x, point.end.y)
        ctx.quadraticCurveTo(point.second.x, point.second.y, first.x, first.y)
    }
    ctx.closePath()
    ctx.lineJoin = 'round'
    ctx.fill()
    ctx.stroke()
    if (path && letter.kind === 'thought') {
        path.trail.forEach(({ x, y }, i) => {
            ctx.beginPath()
            ctx.arc(x, y, font * (i ? 0.12 : 0.2), 0, Math.PI * 2)
            ctx.fill()
            ctx.stroke()
        })
    }
}
