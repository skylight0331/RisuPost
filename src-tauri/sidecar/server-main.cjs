// Entry point the native app shell runs instead of server/node/server.cjs.
//
// The shell keeps this process's stdin open for as long as the app lives. When
// the pipe closes (the app quit, or crashed) the server runs its own graceful
// shutdown, which flushes pending saves; a plain kill would lose them, and on
// Windows a child cannot be sent SIGTERM.

const path = require('path');

const appRoot = process.env.POCKETRISU_APP_ROOT;
if (!appRoot) {
    console.error('[Shell] POCKETRISU_APP_ROOT is not set');
    process.exit(2);
}

const FORCE_EXIT_MS = 20000;
let shuttingDown = false;

function shutdown(reason) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[Shell] ${reason}, shutting down`);
    // server.cjs registers its flush-and-exit handler on SIGTERM.
    if (process.listenerCount('SIGTERM') > 0) {
        process.emit('SIGTERM', 'SIGTERM');
    } else {
        process.exit(0);
    }
    setTimeout(() => process.exit(0), FORCE_EXIT_MS).unref();
}

process.stdin.on('end', () => shutdown('stdin closed'));
process.stdin.on('close', () => shutdown('stdin closed'));
process.stdin.on('error', () => shutdown('stdin failed'));
process.stdin.resume();

require(path.join(appRoot, 'server', 'node', 'server.cjs'));
