'use strict';
// Acciones que usan llaves SSH, la API de GitHub y `git clone` en nombre de un perfil.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const secrets = require('./secrets');
const gitconfig = require('./gitconfig');
const { expandHome } = require('./paths');

const sshDir = () => process.env.GITPROFILES_SSH_DIR || path.join(os.homedir(), '.ssh');
const exec = (cmd, args, opts = {}) => new Promise((resolve) =>
  execFile(cmd, args, { encoding: 'utf8', timeout: 20000, ...opts }, (err, stdout, stderr) => resolve({ err, stdout, stderr })));

function apiBase(p) { return p.host === 'github.com' ? 'https://api.github.com' : `https://${p.host}/api/v3`; }

// curl con la configuración por stdin (-K -): token y cuerpo no aparecen en la lista de procesos.
async function ghRequest(p, method, route, payload) {
  const token = secrets.getToken(p.id);
  if (!token) throw new Error('Este perfil no tiene token guardado');
  const q = (v) => String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  let cfg = `url = "${q(apiBase(p) + route)}"\nrequest = "${method}"\nheader = "Authorization: Bearer ${q(token)}"\nheader = "User-Agent: gitprofiles"\nheader = "Accept: application/vnd.github+json"\n`;
  if (payload) cfg += `header = "Content-Type: application/json"\ndata = "${q(JSON.stringify(payload))}"\n`;
  const out = await new Promise((resolve) => {
    const c = execFile('curl', ['-sS', '-m', '15', '-K', '-'], { encoding: 'utf8' }, (err, stdout) => resolve(err ? null : stdout));
    c.stdin.end(cfg);
  });
  if (!out) throw new Error('No se pudo contactar al servidor');
  try { return JSON.parse(out); } catch { throw new Error('Respuesta inesperada del servidor'); }
}

async function generateKey(p) {
  const file = path.join(sshDir(), `id_ed25519_${p.id}`);
  fs.mkdirSync(sshDir(), { recursive: true, mode: 0o700 });
  if (!fs.existsSync(file)) {
    const r = await exec('ssh-keygen', ['-t', 'ed25519', '-N', '', '-C', p.gitEmail, '-f', file]);
    if (r.err) throw new Error('No se pudo generar la llave: ' + (r.stderr || r.err.message));
  }
  return file;
}

function readPublicKey(p) {
  if (!p.sshKey) throw new Error('Este perfil no tiene llave SSH');
  try { return fs.readFileSync(expandHome(p.sshKey) + '.pub', 'utf8').trim(); }
  catch { throw new Error('No se encontró el archivo .pub de la llave'); }
}

async function uploadKey(p) {
  const key = readPublicKey(p);
  const r = await ghRequest(p, 'POST', '/user/keys', { title: `git-profiles (${os.hostname()})`, key });
  if (r.id) return { ok: true, message: 'Llave subida a GitHub' };
  const detail = (r.errors || []).map((e) => e.message).join(' ');
  if (/already in use/i.test(detail)) return { ok: true, message: 'La llave ya estaba en una cuenta de GitHub' };
  if (/^Not Found$|scope|permission|Resource not accessible|Requires authentication/i.test(r.message || '')) {
    throw new Error('El token de este perfil no tiene permiso para subir llaves (solo tiene "repo"). Usa "Abrir en GitHub" para pegarla a mano, o crea un token con el permiso admin:public_key.');
  }
  throw new Error(r.message || 'GitHub rechazó la llave');
}

async function testSsh(p) {
  if (!p.sshKey) throw new Error('Este perfil no tiene llave SSH');
  const r = await exec('ssh', ['-i', expandHome(p.sshKey), '-o', 'IdentitiesOnly=yes', '-o', 'BatchMode=yes',
    '-o', 'StrictHostKeyChecking=accept-new', '-T', `git@${p.host}`]);
  const m = /Hi ([^!]+)!/.exec(r.stderr + r.stdout);
  if (!m) throw new Error('GitHub no reconoce esta llave: súbela a la cuenta del perfil');
  return { login: m[1], matches: !p.username || m[1].toLowerCase() === p.username.toLowerCase() };
}

const URL_OK = /^(https:\/\/[A-Za-z0-9.-]+\/[^\s]+|git@[A-Za-z0-9.-]+:[^\s]+|ssh:\/\/git@[A-Za-z0-9.-]+\/[^\s]+)$/;

// `-c` en clone se guarda en el repo nuevo, así que el perfil queda aplicado también para pull/push futuros.
function cloneArgs(p, url) {
  if (!URL_OK.test(url) || url.startsWith('-')) throw new Error('URL no válida (usa https://… o git@host:usuario/repo.git)');
  const args = ['clone', '-c', `user.name=${p.gitName}`, '-c', `user.email=${p.gitEmail}`];
  if (p.sshKey) args.push('-c', `core.sshCommand=${gitconfig.sshCommandValue({ ...p, sshKey: expandHome(p.sshKey) })}`);
  if (p.hasToken) args.push('-c', 'credential.helper=', '-c', `credential.helper=${gitconfig.helperValue(p)}`);
  args.push('--', url);
  return args;
}

async function clone(p, url, dir) {
  const target = path.resolve(expandHome(String(dir || '')));
  if (!dir || !fs.existsSync(target) || !fs.statSync(target).isDirectory()) throw new Error('La carpeta de destino no existe');
  const r = await exec('git', cloneArgs(p, url), {
    cwd: target, timeout: 300000,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_ALLOW_PROTOCOL: 'https:ssh', GIT_SSH_COMMAND: undefined },
  });
  if (r.err) throw new Error((r.stderr || r.err.message).trim().split('\n').slice(-3).join(' '));
  const name = url.replace(/\/+$/, '').split(/[/:]/).pop().replace(/\.git$/, '');
  return { path: path.join(target, name) };
}

// Estado real de SSH para la insignia: usa la llave del perfil o, si no tiene, la que git usaría por defecto.
async function sshStatus(p) {
  const args = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=6', '-o', 'StrictHostKeyChecking=accept-new'];
  if (p.sshKey) args.push('-i', expandHome(p.sshKey), '-o', 'IdentitiesOnly=yes');
  const r = await exec('ssh', [...args, '-T', `git@${p.host}`]);
  const m = /Hi ([^!]+)!/.exec(r.stderr + r.stdout);
  if (!m) return { connected: false, own: Boolean(p.sshKey) };
  const matches = !p.username || m[1].toLowerCase() === p.username.toLowerCase();
  return { connected: true, login: m[1], matches, own: Boolean(p.sshKey) };
}

function openKeyPage(p) {
  execFile('open', [`https://${p.host}/settings/ssh/new`]);
  return { ok: true };
}

module.exports = { openKeyPage, sshStatus, generateKey, readPublicKey, uploadKey, testSsh, cloneArgs, clone };
