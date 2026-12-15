// Run with Node from any directory, after installing frontend and backend dependencies.
// Set PYTHON to the backend environment's interpreter if it is not on PATH.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const frontend = path.join(root, 'frontend', 'vectr-app');
const resolve = createRequire(path.join(frontend, 'package.json')).resolve;
const { createServer } = await import(pathToFileURL(resolve('vite')));
const directory = await mkdtemp(path.join(tmpdir(), 'vectr-client-api-'));
const launch = [
    'import socket, uvicorn',
    's = socket.socket()',
    "s.bind(('127.0.0.1', 0))",
    'print(s.getsockname()[1], flush=True)',
    "uvicorn.Server(uvicorn.Config('app.main:app', access_log=False)).run(sockets=[s])",
].join('\n');
const api = spawn(process.env.PYTHON || 'python', ['-c', launch], {
    cwd: path.join(root, 'backend'),
    env: {
        ...process.env,
        PYTHON_DOTENV_DISABLED: '1',
        DATABASE_URL: 'sqlite:///' + path.join(directory, 'test.db').replaceAll('\\', '/'),
        JWT_SECRET: randomBytes(32).toString('hex'),
        ENCRYPTION_KEY: randomBytes(32).toString('base64url') + '=',
        FOUNDER_EMAILS: 'judge@example.com',
    },
    stdio: ['ignore', 'pipe', 'inherit'],
});
const closed = once(api, 'close');
let vite;
try {
    const lines = createInterface({ input: api.stdout });
    const port = await Promise.race([
        once(lines, 'line').then(([line]) => line),
        closed.then(() => { throw new Error('API exited before reporting its port'); }),
    ]);
    assert.match(port, /^\d+$/);
    const url = 'http://127.0.0.1:' + port;
    const deadline = Date.now() + 60000;
    while (true) {
        if (api.exitCode !== null || Date.now() > deadline) throw new Error('API failed to start');
        try { if ((await fetch(url + '/health')).ok) break; } catch { /* still starting */ }
        await new Promise(done => setTimeout(done, 200));
    }
    process.env.VITE_API_URL = url;
    vite = await createServer({ root: frontend, envDir: false, server: { middlewareMode: true, hmr: false } });
    const { authAPI, dashboardAPI } = await vite.ssrLoadModule('/src/services/api.js');
    const session = await vite.ssrLoadModule('/src/services/session.js');
    const password = randomBytes(18).toString('hex');
    // Use an ordinary account so the signup flow also works when founder addresses are reserved.
    const user = 'member@example.com';
    const signup = await authAPI.emailSignup(user, password, 'Beginner');
    assert.ok(signup.access_token);
    assert.equal(signup.is_founder, false);
    const login = await authAPI.emailLogin(user, password);
    session.setSessionToken(login.access_token);
    assert.equal((await dashboardAPI.get()).user_name, 'member');
    const protectedResponse = await fetch(url + '/admin/growth-metrics', {
        headers: { Authorization: 'Bearer ' + login.access_token },
    });
    assert.equal(protectedResponse.status, 403);
    session.clearCredentials();
    assert.equal(session.sessionToken, null);
    console.log('PASS: real frontend client signup, login, dashboard, founder access guard, credential cleanup');
} finally {
    try { await vite?.close(); } finally {
        api.kill();
        await closed.catch(() => {});
        await rm(directory, { recursive: true, force: true });
    }
}
