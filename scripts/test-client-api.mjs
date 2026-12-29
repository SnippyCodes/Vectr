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
    'import httpx, json as codec',
    'def provider(url, *, headers, json, timeout):',
    '    assert url == "https://api.groq.com/openai/v1/chat/completions"',
    '    assert json["model"] == "llama-3.3-70b-versatile"',
    '    if headers.get("Authorization") != "Bearer gsk_fixture": return httpx.Response(401)',
    '    question = json["messages"][-1]["content"]',
    '    answer = "Test reply"',
    '    if "Draft my PR" in question:',
    '        assert "submodule path" in question',
    '        answer = codec.dumps({"reply":"Check the diff","pr_title":"Repair src","pr_body":"Update the path."} if "fixture diff" in question else {"read":["changes"]})',
    '    return httpx.Response(200, json={"choices":[{"message":{"content":answer}}]})',
    'httpx.post = provider',
    "uvicorn.Server(uvicorn.Config('app.main:app', access_log=False)).run(sockets=[s])",
].join('\n');
const api = spawn(process.env.PYTHON || 'python', ['-c', launch], {
    cwd: path.join(root, 'backend'),
    env: {
        ...process.env,
        PYTHON_DOTENV_DISABLED: '1',
        USE_NOVA: 'true',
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
    const { authAPI, dashboardAPI, novaAPI } = await vite.ssrLoadModule('/src/services/api.js');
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
    const { keyError, redactCredentials, restoreConversation } = await vite.ssrLoadModule('/src/services/aiInputs.js');
    assert.deepEqual(restoreConversation(JSON.stringify([
        { role: 'assistant', content: 'To enable full live AI responses, configure your key' },
    ])), []);
    assert.ok(keyError('openai', 'sk-or-fixture'));
    assert.equal(redactCredentials('Model gsk_fixture'), 'Model [redacted]');
    assert.ok(keyError('groq', 'llama-3.3-70b-versatile'));
    const provider = { id: 'groq', currentModel: 'llama-3.3-70b-versatile' };
    const ask = () => novaAPI.ask('octocat/hello-world', [], [{ role: 'user', content: 'Where do I start?' }]);
    session.setActiveProvider({ ...provider, apiKey: 'gsk_rejected' });
    await assert.rejects(ask(), error => error.status === 502 && error.message.includes('rejected the API key'));
    session.setActiveProvider({ ...provider, apiKey: 'gsk_fixture' });
    assert.equal((await ask()).reply, 'Test reply');
    const draft = await novaAPI.ask('octocat/hello-world',
        [{ number: 3, title: 'Fix src', issue_body: 'Broken submodule path', state: 'open', labels: [] }],
        [{ role: 'user', content: 'Draft my PR' }], 3, { code_diff: 'fixture diff' });
    assert.deepEqual(draft.sources, ['issue', 'changes']);
    assert.equal(draft.updated_pr.pr_title, 'Repair src');
    assert.ok(draft.run_id);
    console.log('PASS: issue context, scoped diff read and proposed draft');
    console.log('PASS: Nova key rejection, replacement and reply with simulated Groq');
    session.clearCredentials();
    assert.equal(session.activeProvider, null);
    assert.equal(session.sessionToken, null);
    console.log('PASS: real frontend client signup, login, dashboard, founder access guard, credential cleanup');
} finally {
    try { await vite?.close(); } finally {
        api.kill();
        await closed.catch(() => {});
        await rm(directory, { recursive: true, force: true });
    }
}
