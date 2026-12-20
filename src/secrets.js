'use strict';
// Guarda los tokens fuera de state.json: Llavero de macOS si existe; si no, un archivo con permisos 0600.
const fs = require('fs');
const { execFileSync } = require('child_process');
const { CONFIG_DIR, SECRETS_FILE } = require('./paths');

const SERVICE = 'gitprofiles';
const useKeychain = () => process.platform === 'darwin' && process.env.GITPROFILES_SECRETS !== 'file';

function readFileStore() {
  try { return JSON.parse(fs.readFileSync(SECRETS_FILE, 'utf8')); } catch { return {}; }
}
function writeFileStore(obj) {
  fs.mkdirSync(CONFIG_DIR, { recursive: true, mode: 0o700 });
  fs.writeFileSync(SECRETS_FILE, JSON.stringify(obj), { mode: 0o600 });
  fs.chmodSync(SECRETS_FILE, 0o600);
}

function setToken(id, token) {
  if (useKeychain()) {
    execFileSync('security', ['add-generic-password', '-U', '-s', SERVICE, '-a', id, '-w', token], { stdio: 'ignore' });
  } else {
    const s = readFileStore(); s[id] = token; writeFileStore(s);
  }
}

function getToken(id) {
  if (useKeychain()) {
    try {
      return execFileSync('security', ['find-generic-password', '-s', SERVICE, '-a', id, '-w'],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).replace(/\n$/, '');
    } catch { return null; }
  }
  return readFileStore()[id] || null;
}

function deleteToken(id) {
  if (useKeychain()) {
    try { execFileSync('security', ['delete-generic-password', '-s', SERVICE, '-a', id], { stdio: 'ignore' }); } catch { /* no existía */ }
  } else {
    const s = readFileStore(); delete s[id]; writeFileStore(s);
  }
}

module.exports = { setToken, getToken, deleteToken };
