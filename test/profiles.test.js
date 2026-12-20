'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

// Entorno aislado: no toca el ~/.gitconfig real ni el Llavero.
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gitprofiles-')));
process.env.GITPROFILES_HOME = path.join(tmp, 'cfg');
process.env.GITPROFILES_GITCONFIG = path.join(tmp, 'gitconfig');
process.env.GITPROFILES_SECRETS = 'file';
process.env.GIT_CONFIG_GLOBAL = process.env.GITPROFILES_GITCONFIG;
process.env.GIT_CONFIG_NOSYSTEM = '1';

const store = require('../src/store');
const gitconfig = require('../src/gitconfig');

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const mkRepo = (dir) => { fs.mkdirSync(dir, { recursive: true }); git(dir, 'init', '-q'); return dir; };

test('global + carpeta: gana la carpeta y se conserva el contenido previo del gitconfig', () => {
  fs.writeFileSync(process.env.GITPROFILES_GITCONFIG, '[core]\n\teditor = vim\n');
  const state = store.load();
  const personal = store.addProfile(state, { name: 'Personal', gitName: 'Max P', gitEmail: 'p@x.com', username: 'maxp', token: 'tok-personal' });
  const trabajo = store.addProfile(state, { name: 'Trabajo', gitName: 'Max T', gitEmail: 't@corp.com', username: 'maxt', token: 'tok-trabajo', sshKey: '~/.ssh/id_work' });
  store.setGlobal(state, personal.id);
  const workDir = path.join(tmp, 'work');
  fs.mkdirSync(workDir);
  store.addRule(state, workDir, trabajo.id);
  store.save(state); gitconfig.apply(state);

  assert.equal(git(tmp, 'config', '--global', 'core.editor'), 'vim');
  const outside = mkRepo(path.join(tmp, 'personal-repo'));
  const inside = mkRepo(path.join(workDir, 'proyecto', 'repo'));
  assert.equal(git(outside, 'config', 'user.email'), 'p@x.com');
  assert.equal(git(inside, 'config', 'user.email'), 't@corp.com');
  assert.match(git(inside, 'config', 'core.sshCommand'), /id_work/);
});

test('credential helper devuelve el token del perfil de la carpeta', () => {
  const inside = path.join(tmp, 'work', 'proyecto', 'repo');
  const out = spawnSync('git', ['credential', 'fill'], {
    cwd: inside, encoding: 'utf8', input: 'protocol=https\nhost=github.com\n\n',
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  }).stdout;
  assert.match(out, /username=maxt/);
  assert.match(out, /password=tok-trabajo/);
});

test('eliminar un perfil limpia reglas y el bloque administrado desaparece al quedar vacío', () => {
  const state = store.load();
  for (const p of [...state.profiles]) store.deleteProfile(state, p.id);
  store.save(state); gitconfig.apply(state);
  const text = fs.readFileSync(process.env.GITPROFILES_GITCONFIG, 'utf8');
  assert.ok(!text.includes('gitprofiles'));
  assert.match(text, /editor = vim/);
});

test('validaciones', () => {
  const s = store.load();
  assert.throws(() => store.addProfile(s, { name: 'x', gitName: 'a', gitEmail: 'mal' }), /correo/);
  assert.throws(() => store.addRule(s, '/no/existe', 'nada'), /Perfil/);
});
