'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');
const store = require('./store');
const gitconfig = require('./gitconfig');
const secrets = require('./secrets');
const actions = require('./actions');
const { expandHome } = require('./paths');

const PUBLIC = path.resolve(__dirname, '..', 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

const run = (cmd, args, opts = {}) => new Promise((resolve) =>
  execFile(cmd, args, { encoding: 'utf8', timeout: 15000, ...opts }, (err, stdout) => resolve(err ? null : stdout.trim())));

function browse(dirParam) {
  const dir = path.resolve(expandHome(dirParam || '~'));
  const entries = fs.readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
    .map((d) => d.name).sort((a, b) => a.localeCompare(b));
  return { path: dir, parent: path.dirname(dir) === dir ? null : path.dirname(dir), dirs: entries };
}

async function testToken(profile) {
  const token = secrets.getToken(profile.id);
  if (!token) throw new Error('Este perfil no tiene token guardado');
  const api = profile.host === 'github.com' ? 'https://api.github.com/user' : `https://${profile.host}/api/v3/user`;
  // El token viaja por stdin (-K -) para no aparecer en la lista de procesos.
  const out = await new Promise((resolve) => {
    const p = execFile('curl', ['-sS', '-m', '10', '-K', '-', api], { encoding: 'utf8' }, (err, stdout) => resolve(err ? null : stdout));
    p.stdin.end(`header = "Authorization: Bearer ${token}"\nheader = "User-Agent: gitprofiles"\n`);
  });
  if (!out) throw new Error('No se pudo contactar al servidor');
  let data; try { data = JSON.parse(out); } catch { throw new Error('Respuesta inesperada del servidor'); }
  if (!data.login) throw new Error(data.message || 'Token rechazado');
  return { login: data.login, matches: !profile.username || data.login.toLowerCase() === profile.username.toLowerCase() };
}

async function route(req, res, url, body, state) {
  const m = (method, re) => req.method === method && re.exec(url.pathname);
  let r;
  if (m('GET', /^\/api\/state$/)) {
    const gitName = await run('git', ['config', '--global', 'user.name']);
    const gitEmail = await run('git', ['config', '--global', 'user.email']);
    return { ...state, effectiveGlobal: { name: gitName, email: gitEmail }, home: os.homedir() };
  }
  if (m('POST', /^\/api\/quit$/)) { setTimeout(() => process.exit(0), 100); return { ok: true }; }
  if (m('POST', /^\/api\/quit$/)) { setTimeout(() => process.exit(0), 100); return { ok: true }; }
  if (m('GET', /^\/api\/browse$/)) return browse(url.searchParams.get('path'));
  if (m('GET', /^\/api\/check$/)) {
    const dir = path.resolve(expandHome(url.searchParams.get('path') || ''));
    return { name: await run('git', ['-C', dir, 'config', 'user.name']), email: await run('git', ['-C', dir, 'config', 'user.email']) };
  }
  if (m('POST', /^\/api\/profiles$/)) { const p = store.addProfile(state, body); return finish(state, p); }
  if ((r = m('PUT', /^\/api\/profiles\/([a-z0-9-]+)$/))) return finish(state, store.updateProfile(state, r[1], body));
  if ((r = m('DELETE', /^\/api\/profiles\/([a-z0-9-]+)$/))) { store.deleteProfile(state, r[1]); return finish(state, { ok: true }); }
  if ((r = m('POST', /^\/api\/profiles\/([a-z0-9-]+)\/test$/))) {
    const p = state.profiles.find((x) => x.id === r[1]);
    if (!p) throw new Error('Perfil no encontrado');
    return testToken(p);
  }
  if ((r = m('POST', /^\/api\/profiles\/([a-z0-9-]+)\/ssh\/(generate|upload|test|open)$/))) {
    const p = state.profiles.find((x) => x.id === r[1]);
    if (!p) throw new Error('Perfil no encontrado');
    if (r[2] === 'generate') { p.sshKey = await actions.generateKey(p); finish(state, p); return { sshKey: p.sshKey, publicKey: actions.readPublicKey(p) }; }
    if (r[2] === 'open') return actions.openKeyPage(p);
    return r[2] === 'upload' ? actions.uploadKey(p) : actions.testSsh(p);
  }
  if ((r = m('GET', /^\/api\/profiles\/([a-z0-9-]+)\/ssh-status$/))) {
    const p = state.profiles.find((x) => x.id === r[1]);
    if (!p) throw new Error('Perfil no encontrado');
    return actions.sshStatus(p);
  }
  if ((r = m('GET', /^\/api\/profiles\/([a-z0-9-]+)\/ssh$/))) {
    const p = state.profiles.find((x) => x.id === r[1]);
    if (!p) throw new Error('Perfil no encontrado');
    return { sshKey: p.sshKey, publicKey: p.sshKey ? actions.readPublicKey(p) : null };
  }
  if (m('POST', /^\/api\/clone$/)) {
    const p = state.profiles.find((x) => x.id === body.profileId);
    if (!p) throw new Error('Perfil no encontrado');
    return actions.clone(p, String(body.url || '').trim(), body.dir);
  }
  if (m('POST', /^\/api\/global$/)) { store.setGlobal(state, body.profileId ?? null); return finish(state, { ok: true }); }
  if (m('POST', /^\/api\/rules$/)) return finish(state, store.addRule(state, body.path, body.profileId));
  if ((r = m('DELETE', /^\/api\/rules\/([a-f0-9]+)$/))) { store.deleteRule(state, r[1]); return finish(state, { ok: true }); }
  return undefined;
}

function finish(state, result) { store.save(state); gitconfig.apply(state); return result; }

function start(port) {
  const origins = new Set([`http://127.0.0.1:${port}`, `http://localhost:${port}`]);
  const server = http.createServer(async (req, res) => {
    const send = (code, data, type = 'application/json') => {
      res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      res.end(typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data));
    };
    try {
      // Defensa contra DNS rebinding y CSRF: el servidor maneja tokens, solo acepta a su propia página.
      const host = req.headers.host || '';
      if (!origins.has(`http://${host}`)) return send(403, { error: 'Host no permitido' });
      const url = new URL(req.url, `http://${host}`);

      if (!url.pathname.startsWith('/api/')) {
        const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
        const full = path.resolve(PUBLIC, file);
        if (!full.startsWith(PUBLIC + path.sep) || !fs.existsSync(full)) return send(404, 'No encontrado', 'text/plain');
        return send(200, fs.readFileSync(full), TYPES[path.extname(full)] || 'application/octet-stream');
      }

      if (req.method !== 'GET') {
        if (req.headers.origin && !origins.has(req.headers.origin)) return send(403, { error: 'Origen no permitido' });
        if (!/^application\/json/.test(req.headers['content-type'] || '') && req.method !== 'DELETE') return send(415, { error: 'Se requiere JSON' });
      }
      const chunks = [];
      for await (const c of req) { chunks.push(c); if (Buffer.concat(chunks).length > 1e6) throw new Error('Petición demasiado grande'); }
      const raw = Buffer.concat(chunks).toString('utf8');
      const body = raw ? JSON.parse(raw) : {};
      const result = await route(req, res, url, body, store.load());
      if (result === undefined) return send(404, { error: 'Ruta no encontrada' });
      send(200, result);
    } catch (e) {
      send(400, { error: e.message });
    }
  });
  server.listen(port, '127.0.0.1', () => console.log(`Git Profiles → http://127.0.0.1:${port}`));
  return server;
}

module.exports = { start };
