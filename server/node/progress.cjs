'use strict';

// In-memory progress registry for long-running server jobs (backup import,
// backup self-test, cleanup). Polled through GET /api/progress. Nothing is
// persisted: a restart forgets every job.

const FINISHED_TTL_MS = 10 * 60 * 1000;
const MAX_JOBS = 50;

const jobs = new Map();
let seq = 0;

function isSafeId(id) {
    return typeof id === 'string' && /^[\w.:-]{1,80}$/.test(id);
}

function snapshot(job) {
    const percent = job.total > 0
        ? Math.max(0, Math.min(100, Math.floor((job.done / job.total) * 1000) / 10))
        : (job.state === 'done' ? 100 : null);
    return {
        id: job.id,
        kind: job.kind,
        done: job.done,
        total: job.total,
        percent,
        phase: job.phase,
        state: job.state,
        error: job.error,
        startedAt: job.startedAt,
        updatedAt: job.updatedAt,
    };
}

function prune() {
    const now = Date.now();
    for (const [id, job] of jobs) {
        if (job.state !== 'running' && now - job.updatedAt > FINISHED_TTL_MS) jobs.delete(id);
    }
    if (jobs.size > MAX_JOBS) {
        const oldest = [...jobs.values()].sort((a, b) => a.updatedAt - b.updatedAt);
        for (const job of oldest.slice(0, jobs.size - MAX_JOBS)) jobs.delete(job.id);
    }
}

/**
 * Start (or restart) a job. `id` is optional — clients pass their own id so
 * they can poll before the long request returns.
 * @returns {{ id: string, update: Function, phase: Function, finish: Function, fail: Function }}
 */
function start(kind, { id, total = 0, phase = '' } = {}) {
    prune();
    const jobId = isSafeId(id) ? id : `${kind}-${Date.now().toString(36)}-${(++seq).toString(36)}`;
    const now = Date.now();
    const job = { id: jobId, kind: String(kind), done: 0, total: Number(total) || 0, phase, state: 'running', error: null, startedAt: now, updatedAt: now };
    jobs.set(jobId, job);
    const touch = () => { job.updatedAt = Date.now(); };
    return {
        id: jobId,
        /** Set absolute progress; `total` is optional. */
        update(done, total, phase) {
            if (Number.isFinite(done)) job.done = done;
            if (Number.isFinite(total)) job.total = total;
            if (typeof phase === 'string') job.phase = phase;
            touch();
        },
        /** Switch phase, optionally resetting the counters. */
        phase(name, { done = 0, total } = {}) {
            job.phase = String(name);
            job.done = done;
            if (Number.isFinite(total)) job.total = total;
            touch();
        },
        finish(phase = 'done') {
            job.state = 'done';
            job.phase = phase;
            if (job.total > 0) job.done = job.total;
            touch();
        },
        fail(error) {
            job.state = 'error';
            job.error = String(error?.message || error || 'failed');
            touch();
        },
    };
}

function get(id) {
    const job = jobs.get(id);
    return job ? snapshot(job) : null;
}

function list({ kind } = {}) {
    prune();
    return [...jobs.values()].filter((j) => !kind || j.kind === kind).map(snapshot);
}

/** Registers GET /api/progress (?id=… for one job, ?kind=… to filter). */
function install({ app, checkAuth }) {
    app.get('/api/progress', async (req, res) => {
        if (!await checkAuth(req, res)) return;
        const id = typeof req.query.id === 'string' ? req.query.id : '';
        if (id) {
            const job = get(id);
            if (!job) return res.status(404).json({ error: 'Unknown job' });
            return res.json(job);
        }
        const kind = typeof req.query.kind === 'string' ? req.query.kind : '';
        res.json({ jobs: list({ kind }) });
    });
}

module.exports = { start, get, list, install };
