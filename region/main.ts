import { mount } from 'svelte'
import Region from '../src/lib/Region/Region.svelte'

const beta = import.meta.env.VITE_REGION_BETA !== '0'
mount(Region, { target: document.getElementById('region')!, props: { beta } })
