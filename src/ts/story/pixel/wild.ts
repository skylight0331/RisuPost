import type { Artwork } from './paints'
import { hills, water, ridge } from './horizon'
import { leaves } from './grove'
import { desert, canyon, volcano, alps } from './terrain'
import { hangingBridge } from './crossing'
import { woods } from './woods'
import { winter } from './winter'
import { campsite } from './camp'
import { flowers, terraces } from './fields'
import { countryside } from './country'

export function wild(a: Artwork) {
    const { back: g, p, rng: r, horizon: y } = a
    if (a.is('mountain', 'highlands')) return alps(a)
    const icy = a.is('tundra', 'winter-pine', 'aurora')
    const dense = a.is(
        'forest',
        'dark-forest',
        'jungle',
        'redwoods',
        'winter-pine',
        'bamboo',
        'mushroom',
        'autumn',
        'prehistoric',
        'suspension'
    )
    if (a.is('desert')) return desert(a)
    if (a.is('canyon', 'ravine')) return canyon(a)
    if (a.is('volcano')) return volcano(a)
    hills(a, icy ? 1.52 : dense ? 0.75 : 1, icy)
    if (a.is('camp', 'star-camp', 'aurora', 'suspension')) water(a, y)
    else if (!dense) ridge(g, r, y + 19, 24, leaves(a)[2], p.lit, 6)
    if (a.is('suspension')) return hangingBridge(a)
    if (a.is('camp', 'star-camp')) return campsite(a)
    if (a.is('aurora', 'tundra', 'winter-pine')) return winter(a)
    if (a.is('farm', 'wind-farm', 'rice-paddy')) return countryside(a)
    if (a.is('lavender')) return terraces(a)
    if (a.is('plain', 'meadow', 'flower-field', 'sunflower')) return flowers(a)
    return woods(a)
}
