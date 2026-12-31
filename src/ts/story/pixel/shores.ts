import { Artwork, W, mix } from './paints'
import { water, hills } from './horizon'
import { dunes, beach } from './sand'
import { cascade, plungePool, riverbank, shallows, jetty, steppingStones, streamBridge } from './inland'
import { headland, surf, crag as rock } from './headland'
import { acrossWater, waterfront } from './waterfront'
import { sundeck } from './leisure'
import { yacht as sail, ship } from './maritime'
import { broadleaf, pine, hedge, leaves } from './grove'

export function shores(a: Artwork) {
    const { p, back: g, front: f, rng: r, horizon: y } = a
    const sea = a.is(
        'coast',
        'ocean',
        'lighthouse',
        'marina',
        'islet',
        'lagoon',
        'tidal-flat',
        'ship-deck',
        'fishing-port',
        'cliff-sea',
        'pool-deck'
    )
    if (!sea) hills(a, a.is('glacier') ? 1.6 : a.is('swamp', 'oasis') ? 0.48 : 1, a.is('glacier', 'salt-flat'))
    if (a.is('lake-pier', 'river', 'waterfall', 'swamp', 'river-bridge', 'lagoon')) {
        for (let x = -6; x < W; x += r.int(2, 9)) {
            const h = r.int(10, 31) * (x < 135 || x > 390 ? 1 : 0.48)
            pine(a, g, x, y + 1, h, mix(p.fog, p.dark, 0.6))
        }
    }
    if (a.is('river-bridge')) streamBridge(a)
    if (a.is('waterfall')) cascade(a)
    const rocky = a.is('lighthouse', 'cliff-sea', 'islet', 'lagoon', 'glacier', 'coast')
    if (rocky) headland(a)
    if (a.is('swamp', 'river')) riverbank(a)
    const port = a.is('canal-town', 'fishing-port', 'marina')
    if (port) acrossWater(a)
    if (a.is('oasis')) dunes(a)
    if (a.is('salt-flat')) g.glow(a.sunX, y, 106, p.sun, 0.75, 0.5)
    water(
        a,
        y,
        a.is('lagoon', 'islet', 'pool-deck')
            ? mix(p.stone, 0x118a8f, 0.77)
            : a.is('salt-flat')
              ? p.horizon
              : a.is('swamp')
                ? 0x1e3436
                : undefined
    )
    if (port) return waterfront(a)
    if (rocky) surf(a)
    if (a.is('ocean', 'coast', 'islet', 'lighthouse', 'ship-deck')) {
        for (let i = 0; i < 2; i++) {
            const dx = 110 + i * (a.is('lighthouse', 'islet', 'coast') ? 87 : 224)
            sail(a, f, dx, y + r.int(6, 15), r.int(11, 22))
        }
    }
    if (a.is('coast', 'islet', 'lagoon', 'oasis', 'tidal-flat', 'salt-flat')) beach(a)
    else if (a.is('ship-deck')) ship(a)
    else if (a.is('pool-deck')) sundeck(a)
    else if (a.is('waterfall')) plungePool(a)
    else if (a.is('river-bridge')) steppingStones(a)
    else if (a.is('lake-pier')) {
        jetty(a)
        {
            f.poly(
                [
                    [0, 178],
                    [73, 202],
                    [159, 219],
                    [200, 256],
                    [0, 256]
                ],
                p.ink
            )
            f.poly(
                [
                    [512, 154],
                    [419, 179],
                    [362, 190],
                    [389, 202],
                    [350, 230],
                    [310, 256],
                    [512, 256]
                ],
                p.ink
            )
            for (let i = 0; i < 23; i++) {
                const u = r.int(1, 171)
                rock(a, f, u, 207 + u * 0.24, r.int(7, 26), r.int(8, 21), p.dark)
                rock(a, f, 512 - u, 171 + u * 0.16, r.int(8, 45), r.int(6, 15), p.dark)
            }
            broadleaf(a, f, 61, 214, 182, leaves(a, 0xb55159), 32)
            pine(a, f, 457, 191, 152)
            pine(a, f, 396, 185, 83)
            hedge(a, f, 214, 0, 128, 25)
            hedge(a, f, 213, 389, W, 29)
            hedge(a, f, 250, 0, 139, 26, 0xa44942)
            hedge(a, f, 253, 358, W, 30)
        }
    } else if (a.is('swamp', 'river')) shallows(a)
    else {
        const outer = a.is('cliff-sea', 'glacier')
        if (!a.is('ocean'))
            for (let i = 0; i < 18; i++) {
                const x = r.int(0, 151)
                const ice = a.is('glacier')
                rock(
                    a,
                    f,
                    i % 2 ? x : W - x,
                    251 - x * 0.15,
                    r.int(15, 72),
                    r.int(11, outer ? 58 : 31),
                    ice ? mix(p.fog, p.sky, 0.4) : p.ink,
                    ice
                )
            }
        if (a.is('cliff-sea')) {
            f.poly(
                [
                    [0, 173],
                    [68, 196],
                    [160, 227],
                    [204, 256],
                    [0, 256]
                ],
                p.ink
            )
            f.poly(
                [
                    [W, 179],
                    [448, 201],
                    [384, 232],
                    [330, 256],
                    [W, 256]
                ],
                p.ink
            )

            broadleaf(a, f, 28, 202, 172)
            hedge(a, f, 227, -15, 138, 26)
            hedge(a, f, 232, 396, W + 24, 35)
        }
        if (a.is('ocean')) {
            sail(a, f, 273, y + 49, 89)
            f.animate('bird', 295, 73, 4, p.shade)
        }
    }
}
