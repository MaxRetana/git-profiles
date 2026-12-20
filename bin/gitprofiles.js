#!/usr/bin/env node
'use strict';
const store = require('../src/store');
const gitconfig = require('../src/gitconfig');
const secrets = require('../src/secrets');

const [cmd, ...rest] = process.argv.slice(2);

function readStdin() {
  return new Promise((resolve) => {
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (c) => (data += c));
    process.stdin.on('end', () => resolve(data));
    if (process.stdin.isTTY) resolve('');
  });
}

async function credential(profileId, action) {
  // Protocolo "git credential helper": solo respondemos a `get`.
  if (action !== 'get') return;
  const input = Object.fromEntries((await readStdin()).split('\n').filter(Boolean).map((l) => {
    const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1)];
  }));
  const profile = store.load().profiles.find((p) => p.id === profileId);
  if (!profile || !profile.username) return;
  if (input.host && input.host !== profile.host) return;
  const token = secrets.getToken(profileId);
  if (!token) return;
  process.stdout.write(`username=${profile.username}\npassword=${token}\n`);
}

(async () => {
  switch (cmd) {
    case 'credential': return credential(rest[0], rest[1]);
    case 'apply': gitconfig.apply(store.load()); return console.log('Configuración de git regenerada.');
    case 'serve': case undefined: {
      const i = rest.indexOf('--port');
      const port = i >= 0 ? Number(rest[i + 1]) : Number(process.env.PORT) || 7878;
      return require('../src/server').start(port);
    }
    default:
      console.log('Uso:\n  gitprofiles serve [--port 7878]   Abre la interfaz web\n  gitprofiles apply                  Regenera la configuración de git');
  }
})();
