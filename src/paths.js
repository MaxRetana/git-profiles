'use strict';
const os = require('os');
const path = require('path');

// Las variables de entorno permiten aislar el programa (por ejemplo en las pruebas).
const CONFIG_DIR = process.env.GITPROFILES_HOME || path.join(os.homedir(), '.config', 'gitprofiles');
const GITCONFIG = process.env.GITPROFILES_GITCONFIG || path.join(os.homedir(), '.gitconfig');
const PROFILES_DIR = path.join(CONFIG_DIR, 'profiles');
const STATE_FILE = path.join(CONFIG_DIR, 'state.json');
const SECRETS_FILE = path.join(CONFIG_DIR, 'secrets.json');

function expandHome(p) {
  if (typeof p !== 'string') return p;
  if (p === '~') return os.homedir();
  if (p.startsWith('~/')) return path.join(os.homedir(), p.slice(2));
  return p;
}

module.exports = { CONFIG_DIR, GITCONFIG, PROFILES_DIR, STATE_FILE, SECRETS_FILE, expandHome };
