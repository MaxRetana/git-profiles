'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { CONFIG_DIR, STATE_FILE, expandHome } = require('./paths');
const secrets = require('./secrets');

const EMPTY = { profiles: [], globalProfile: null, rules: [] };

function load() {
  try { return { ...EMPTY, ...JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) }; } catch { return structuredClone(EMPTY); }
}
function save(state) {
  fs.mkdirSync(CONFIG_DIR, { recursive: true, mode: 0o700 });
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

const slug = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'perfil';

function clean(input) {
  const str = (v) => (typeof v === 'string' ? v.trim() : '');
  const out = {
    name: str(input.name), gitName: str(input.gitName), gitEmail: str(input.gitEmail),
    username: str(input.username), host: str(input.host) || 'github.com', sshKey: str(input.sshKey),
  };
  for (const [k, v] of Object.entries(out)) if (/[\r\n]/.test(v)) throw new Error(`Valor inválido en "${k}"`);
  if (!out.name) throw new Error('El nombre del perfil es obligatorio');
  if (!out.gitName) throw new Error('El nombre de git (user.name) es obligatorio');
  if (!/^\S+@\S+$/.test(out.gitEmail)) throw new Error('El correo de git no es válido');
  if (!/^[A-Za-z0-9.-]+$/.test(out.host)) throw new Error('Host inválido');
  if (out.sshKey) {
    const key = expandHome(out.sshKey);
    if (!path.isAbsolute(key)) throw new Error('La llave SSH debe ser una ruta absoluta o empezar con ~/');
    out.sshKey = key;
  }
  return out;
}

function addProfile(state, input) {
  const data = clean(input);
  let id = slug(data.name);
  while (state.profiles.some((p) => p.id === id)) id = `${slug(data.name)}-${crypto.randomBytes(2).toString('hex')}`;
  const token = typeof input.token === 'string' ? input.token.trim() : '';
  if (token) secrets.setToken(id, token);
  const profile = { id, ...data, hasToken: Boolean(token) };
  state.profiles.push(profile);
  return profile;
}

function updateProfile(state, id, input) {
  const p = state.profiles.find((x) => x.id === id);
  if (!p) throw new Error('Perfil no encontrado');
  Object.assign(p, clean(input));
  const token = typeof input.token === 'string' ? input.token.trim() : '';
  if (token) { secrets.setToken(id, token); p.hasToken = true; }
  if (input.removeToken) { secrets.deleteToken(id); p.hasToken = false; }
  return p;
}

function deleteProfile(state, id) {
  if (!state.profiles.some((p) => p.id === id)) throw new Error('Perfil no encontrado');
  state.profiles = state.profiles.filter((p) => p.id !== id);
  state.rules = state.rules.filter((r) => r.profileId !== id);
  if (state.globalProfile === id) state.globalProfile = null;
  secrets.deleteToken(id);
}

function setGlobal(state, profileId) {
  if (profileId !== null && !state.profiles.some((p) => p.id === profileId)) throw new Error('Perfil no encontrado');
  state.globalProfile = profileId;
}

function addRule(state, dir, profileId) {
  if (!state.profiles.some((p) => p.id === profileId)) throw new Error('Perfil no encontrado');
  const abs = path.resolve(expandHome(String(dir || '').trim()));
  if (!String(dir || '').trim()) throw new Error('Elige una carpeta');
  if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) throw new Error('La carpeta no existe');
  const existing = state.rules.find((r) => r.path === abs);
  if (existing) { existing.profileId = profileId; return existing; }
  const rule = { id: crypto.randomBytes(4).toString('hex'), path: abs, profileId };
  state.rules.push(rule);
  return rule;
}

function deleteRule(state, id) {
  state.rules = state.rules.filter((r) => r.id !== id);
}

const publicState = (s) => s;

module.exports = { load, save, addProfile, updateProfile, deleteProfile, setGlobal, addRule, deleteRule, publicState };
