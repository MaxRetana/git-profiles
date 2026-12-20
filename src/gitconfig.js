'use strict';
// Traduce el estado a archivos de configuración de git:
//  - un archivo por perfil en ~/.config/gitprofiles/profiles/<id>.gitconfig
//  - un bloque administrado al final de ~/.gitconfig con [include] (global) e [includeIf "gitdir:..."] (por carpeta)
// El bloque va al final para que gane sobre lo definido antes en ~/.gitconfig.
const fs = require('fs');
const path = require('path');
const { GITCONFIG, PROFILES_DIR } = require('./paths');

const START = '# >>> gitprofiles (bloque administrado automáticamente, no editar) >>>';
const END = '# <<< gitprofiles <<<';
const BIN = path.resolve(__dirname, '..', 'bin', 'gitprofiles.js');

const gcValue = (v) => `"${String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
const shq = (v) => `'${String(v).replace(/'/g, `'\\''`)}'`;

function profileFile(id) { return path.join(PROFILES_DIR, `${id}.gitconfig`); }

// Valores "crudos" (sin comillas de gitconfig), reutilizados por `git clone -c ...`
const helperValue = (p) => `!${shq(process.execPath)} ${shq(BIN)} credential ${p.id}`;
const sshCommandValue = (p) => `ssh -i ${shq(p.sshKey)} -o IdentitiesOnly=yes`;

function renderProfile(p) {
  const lines = ['# Generado por gitprofiles. No editar a mano.', '[user]',
    `\tname = ${gcValue(p.gitName)}`, `\temail = ${gcValue(p.gitEmail)}`];
  if (p.hasToken) {
    // La línea vacía reinicia los helpers heredados (p. ej. osxkeychain) para que no pisen este perfil.
    lines.push('[credential]', '\thelper =',
      `\thelper = ${gcValue(helperValue(p))}`);
  }
  if (p.sshKey) lines.push('[core]', `\tsshCommand = ${gcValue(sshCommandValue(p))}`);
  return lines.join('\n') + '\n';
}

function gitdirPattern(dir) {
  const p = dir.split(path.sep).join('/');
  return p.endsWith('/') ? p : p + '/';
}

function renderBlock(state) {
  const byId = new Map(state.profiles.map((p) => [p.id, p]));
  const lines = [START];
  if (state.globalProfile && byId.has(state.globalProfile)) {
    lines.push('[include]', `\tpath = ${gcValue(profileFile(state.globalProfile))}`);
  }
  // Carpetas más profundas al final: si hay anidadas, gana la más específica.
  const rules = state.rules.filter((r) => byId.has(r.profileId)).sort((a, b) => a.path.length - b.path.length);
  for (const r of rules) {
    lines.push(`[includeIf "gitdir:${gitdirPattern(r.path).replace(/"/g, '')}"]`, `\tpath = ${gcValue(profileFile(r.profileId))}`);
  }
  lines.push(END);
  return lines.join('\n') + '\n';
}

function stripBlock(text) {
  const s = text.indexOf(START);
  const e = text.indexOf(END);
  if (s === -1 || e === -1 || e < s) return text;
  return (text.slice(0, s) + text.slice(e + END.length)).replace(/\n{3,}/g, '\n\n').replace(/^\n+/, '');
}

function apply(state) {
  fs.mkdirSync(PROFILES_DIR, { recursive: true, mode: 0o700 });
  const keep = new Set(state.profiles.map((p) => `${p.id}.gitconfig`));
  for (const f of fs.readdirSync(PROFILES_DIR)) if (f.endsWith('.gitconfig') && !keep.has(f)) fs.unlinkSync(path.join(PROFILES_DIR, f));
  for (const p of state.profiles) fs.writeFileSync(profileFile(p.id), renderProfile(p));

  let current = '';
  try { current = fs.readFileSync(GITCONFIG, 'utf8'); } catch { /* aún no existe */ }
  const bak = `${GITCONFIG}.gitprofiles.bak`;
  if (current && !fs.existsSync(bak)) fs.writeFileSync(bak, current);

  const base = stripBlock(current).replace(/\s+$/, '');
  const hasContent = state.globalProfile || state.rules.length;
  const next = (base ? base + '\n\n' : '') + (hasContent ? renderBlock(state) : '');
  if (next !== current) fs.writeFileSync(GITCONFIG, next);
}

module.exports = { helperValue, sshCommandValue, apply, renderProfile, renderBlock, stripBlock, START, END };
