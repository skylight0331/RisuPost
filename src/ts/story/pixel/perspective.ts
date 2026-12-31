import type { Point } from './paints'

// The back wall is the picture plane. Units are pixels on that plane.
// Increasing z moves towards the viewer. All surfaces in a room share the
// same camera, including cropped views whose vanishing point is off-centre.
export class View {
    constructor(
        readonly x = 256,
        readonly y = 100,
        readonly base = 176,
        readonly focal = 315
    ) {}
    scale(z: number) {
        return this.focal / (this.focal - z)
    }
    depth(scale: number) {
        return this.focal * (1 - 1 / scale)
    }
    ground(y: number) {
        return (y - this.y) / (this.base - this.y)
    }
    u(x: number, s: number) {
        return this.x + (x - this.x) * s
    }
    v(y: number, s: number) {
        return this.y + (y - this.y) * s
    }
    point(x: number, y: number, s: number): Point {
        return [this.u(x, s), this.v(y, s)]
    }
    plane(left: number, right: number, y: number, far: number, near: number): Point[] {
        return [
            this.point(left, y, far),
            this.point(right, y, far),
            this.point(right, y, near),
            this.point(left, y, near)
        ]
    }
    // Move a mark on the near edge backwards by a distance measured on the
    // same edge, not by a constant number of screen pixels.
    recede(px: number) {
        return this.focal / (this.focal + px)
    }
}
