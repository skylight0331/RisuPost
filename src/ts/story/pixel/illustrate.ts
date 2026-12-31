import { NativePlane, type Aperture } from './definition'
import { Artwork } from './paints'
import { sky } from './horizon'
import { shores } from './shores'
import { vehicle } from './vehicle'
import { underground } from './underground'
import { hall } from './hall'
import { culture } from './culture'
import { indoor } from './indoor'
import { other } from './other'
import { oldtown } from './oldtown'
import { garden } from './garden'
import { skyline, street } from './urban'
import { wild } from './wild'
import type { Scene } from './catalog'

export function illustrate(scene: Scene, view?: Aperture) {
    const art = new Artwork(scene)
    if (view) art.back.fine = new NativePlane(view)
    sky(art)
    art.sky = art.back.pixels.slice()
    if (view) {
        if (art.back.fine) art.back.crop(art.back.fine)
        // Snowdrifts sample earlier drifts and ballroom floor reflections
        // sample distant windows. Beach scatter depends on shoreline coverage.
        // Like the cloud pass these all need complete logical masks.
        const front = new NativePlane(view)
        if (
            art.is(
                'ballroom',
                'coast',
                'islet',
                'lagoon',
                'oasis',
                'tidal-flat',
                'salt-flat',
                'winter-pine',
                'tundra',
                'aurora'
            )
        )
            art.front.fine = front
        else art.front.crop(front)
    }
    switch (art.type.family) {
        case 'water':
            shores(art)
            break
        case 'vehicle':
            vehicle(art)
            break
        case 'underground':
            underground(art)
            break
        case 'hall':
            hall(art)
            break
        case 'culture':
            culture(art)
            break
        case 'indoor':
            indoor(art)
            break
        case 'other':
            other(art)
            break
        case 'oldtown':
            oldtown(art)
            break
        case 'garden':
            garden(art)
            break
        case 'skyline':
            skyline(art)
            break
        case 'street':
            street(art)
            break
        case 'wild':
            wild(art)
            break
    }
    if (art.is('office', 'infirmary', 'music-room', 'art-room', 'clinic', 'airplane')) {
        art.front.animate('motes', 248, 36, 345, art.p.sun, 138)
    }
    return art
}
export { W, H, Layer } from './paints'
export { aperture, NativePlane } from './definition'
export { locations, weather, times } from './catalog'
