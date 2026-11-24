'use strict';
// Lets other devices on the same network reach this one for sync, and find
// it without anyone typing an address.
//
// The app normally listens on loopback only. Turning this on adds a second
// listener, open to the local network, that serves nothing but the sync
// routes and the login a new device needs to pair. A UDP responder answers
// discovery probes with this device's id, name and sync port.

const dgram = require('dgram');
const http = require('http');
const os = require('os');

const DEFAULT_SYNC_PORT = 16100;
const DEFAULT_DISCOVERY_PORT = 16101;
const PROBE = 'risupost-sync-probe-v1';

const ALLOWED_PATHS = [
    /^\/api\/sync\/(hello|pair|version|index|entities|apply|base|blobs|blobs\/read|blobs\/write)$/,
    /^\/api\/login$/,
];

function isAllowed(url) {
    const pathname = String(url ?? '').split('?')[0];
    return ALLOWED_PATHS.some(pattern => pattern.test(pathname));
}

/** Tailscale hands out addresses from the carrier-grade NAT range 100.64.0.0/10. */
function isTailscaleAddress(address) {
    const [a, b] = String(address).split('.').map(Number);
    return a === 100 && b >= 64 && b <= 127;
}

/** IPv4 addresses of this machine on its networks, with their broadcast addresses. */
function localNetworks() {
    const networks = [];
    for (const addresses of Object.values(os.networkInterfaces())) {
        for (const info of addresses ?? []) {
            if (info.family !== 'IPv4' || info.internal) continue;
            const address = info.address.split('.').map(Number);
            const mask = info.netmask.split('.').map(Number);
            const broadcast = address.map((part, i) => (part | (~mask[i] & 255))).join('.');
            networks.push({ address: info.address, broadcast, kind: isTailscaleAddress(info.address) ? 'tailscale' : 'lan' });
        }
    }
    return networks;
}

/**
 * @param {{ app: Function, deviceId: string, name: string, logger: any, appTag: string }} deps
 */
function createLan({ app, deviceId, name, logger, appTag }) {
    const discoveryPort = Number(process.env.POCKETRISU_SYNC_DISCOVERY_PORT) || DEFAULT_DISCOVERY_PORT;
    let server = null;
    let responder = null;
    let port = null;

    function listen(wantedPort) {
        return new Promise((resolve, reject) => {
            const candidate = http.createServer((req, res) => {
                if (isAllowed(req.url)) return app(req, res);
                res.writeHead(404, { 'content-type': 'application/json' });
                res.end(JSON.stringify({ error: 'Not available on the sync listener' }));
            });
            candidate.once('error', reject);
            candidate.listen(wantedPort, '0.0.0.0', () => {
                candidate.removeListener('error', reject);
                resolve(candidate);
            });
        });
    }

    function startResponder() {
        return new Promise((resolve) => {
            const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
            // Discovery is a convenience: without it, pairing by address still works.
            socket.once('error', (error) => {
                logger.warn(`[Sync] Discovery responder unavailable: ${error.message}`);
                try { socket.close(); } catch { /* already closed */ }
                resolve(null);
            });
            socket.on('message', (message, sender) => {
                if (message.toString('utf-8') !== PROBE || port === null) return;
                const reply = Buffer.from(JSON.stringify({ app: appTag, deviceId, name, port }));
                socket.send(reply, sender.port, sender.address, () => {});
            });
            socket.bind(discoveryPort, () => resolve(socket));
        });
    }

    async function enable(wantedPort = DEFAULT_SYNC_PORT) {
        if (server && port === wantedPort) return state();
        await disable();
        server = await listen(wantedPort);
        port = server.address().port;
        responder = await startResponder();
        logger.info(`[Sync] Accepting devices on the local network, port ${port}`);
        return state();
    }

    async function disable() {
        const closing = server;
        server = null;
        port = null;
        if (responder) {
            try { responder.close(); } catch { /* already closed */ }
            responder = null;
        }
        if (closing) {
            closing.closeAllConnections?.();
            await new Promise(resolve => closing.close(() => resolve()));
        }
    }

    /**
     * addresses: where other devices can reach this one, home network first.
     * tailscale: whether this machine is on a Tailscale network, also while
     * sync is off (the page suggests it for syncing away from home).
     */
    function state() {
        const networks = localNetworks();
        const addresses = server
            ? networks.map(network => ({ url: `http://${network.address}:${port}`, kind: network.kind }))
                .sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'lan' ? -1 : 1))
            : [];
        return {
            enabled: server !== null,
            port,
            addresses,
            tailscale: networks.some(network => network.kind === 'tailscale'),
        };
    }

    /** Devices on the local network that accept sync, other than this one. */
    function discover(timeoutMs = 1500) {
        return new Promise((resolve) => {
            const found = new Map();
            const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
            const finish = () => {
                try { socket.close(); } catch { /* already closed */ }
                resolve([...found.values()]);
            };
            socket.once('error', finish);
            socket.on('message', (message, sender) => {
                try {
                    const reply = JSON.parse(message.toString('utf-8'));
                    if (reply.app !== appTag || reply.deviceId === deviceId || !Number.isInteger(reply.port)) return;
                    found.set(reply.deviceId, {
                        deviceId: reply.deviceId,
                        name: String(reply.name ?? ''),
                        url: `http://${sender.address}:${reply.port}`,
                    });
                } catch { /* not a reply */ }
            });
            socket.bind(0, () => {
                socket.setBroadcast(true);
                // Loopback too: another installation on this same machine counts.
                const targets = new Set(['127.0.0.1', '255.255.255.255', ...localNetworks()
                    .filter(network => network.kind === 'lan').map(network => network.broadcast)]);
                for (const target of targets) socket.send(PROBE, discoveryPort, target, () => {});
                setTimeout(finish, timeoutMs);
            });
        });
    }

    return { enable, disable, state, discover };
}

module.exports = { createLan, isAllowed, isTailscaleAddress, DEFAULT_SYNC_PORT };
