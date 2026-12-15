import { describe, expect, it } from 'vitest'
import type { SyncStatus } from './deviceSyncStatus.svelte'
import { deviceRole, preferredAddress, phoneEndpoint, preferredConnection } from './connectionMode'

const base: SyncStatus = {name:'Mobile',deviceId:'p',peers:[]}
describe('device connection mode', () => {
    it('starts on the phone, honors paired devices, and keeps explicit preferences here', () => {
        const empty = {getItem: () => null}
        expect(preferredConnection(base,empty)).toBe('phone')
        const paired = {...base, inboundDevices:1}
        expect(preferredConnection(paired,empty)).toBe('pair')
        expect(preferredConnection(paired,{getItem:()=> 'phone'})).toBe('phone')
        expect(preferredConnection(base,{getItem:()=> 'pair'})).toBe('pair')
        expect(preferredConnection(paired,{getItem:()=> {throw Error()}})).toBe('pair')
    })
    it('only marks the exact screen selected by activation, including two browsers on one phone', () => {
        const status = {...base, activeDevice:{id:'p',counter:1}, activeScreen:'chrome'}
        expect(deviceRole(status,'chrome',false)).toBe('active')
        expect(deviceRole(status,'chrome',true)).toBe('inactive')
        expect(deviceRole(status,'chrome',false,true)).toBe('unknown')
        expect(deviceRole(status,'safari',false)).toBe('inactive')
        expect(deviceRole({...status,deviceId:'other'},'chrome',false)).toBe('inactive')
        expect(deviceRole(base,'chrome',false)).toBe('unassigned')
    })
    it('keeps a chosen private IP, suggests the virtual network, and rejects ambiguous pasted addresses', () => {
        const ips = ['192.168.2.1','100.127.10.5','172.16.4.2']
        expect(preferredAddress(ips)).toBe(ips[1])
        expect(preferredAddress(ips,ips[0])).toBe(ips[0])
        expect(preferredAddress(['1.1.1.1'])).toBe('')
        expect(phoneEndpoint(' 10.0.0.8 ')).toBe('https://10.0.0.8:6137/')
        expect(phoneEndpoint('https://100.64.1.2:6137/')).toBe('https://100.64.1.2:6137/')
        for (const s of ['100.128.0.0','http://192.168.0.1','https://user@10.1.2.3','10.1.2.3/x',
            '10.8.8.2:6001','127.0.0.1','10.3.4.256','10.11.022.1','10.1.1.1?x=y','example.org','javascript:void(0)']) {
            expect(phoneEndpoint(s)).toBeUndefined()
        }
    })
})
