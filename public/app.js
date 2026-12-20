'use strict';
const $ = (s) => document.querySelector(s);
let state = null, editingId = null, browsePath = null, browseTarget = '#rule-path', sshProfile = null;

async function api(method, url, body) {
  const res = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Error');
  return data;
}
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); setTimeout(() => t.classList.remove('show'), 2500); }
function el(tag, props = {}, ...children) {
  const e = Object.assign(document.createElement(tag), props);
  for (const c of children) e.append(c);
  return e;
}
const profileName = (id) => state.profiles.find((p) => p.id === id)?.name ?? '(eliminado)';
const guard = (fn) => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message); } };

async function refresh() {
  state = await api('GET', '/api/state');
  const eff = state.effectiveGlobal;
  $('#effective').textContent = eff.email ? `Identidad global actual: ${eff.name || '?'} <${eff.email}>` : 'Sin identidad global configurada';
  renderProfiles(); renderRules(); checkSsh();
}

const sshCache = {};
function sshBadge(p) {
  const b = el('span', { className: 'badge off', textContent: 'SSH…', title: 'Comprobando SSH' });
  b.dataset.ssh = p.id;
  paintSsh(b, sshCache[p.id]);
  return b;
}
function paintSsh(b, st) {
  if (!st) return;
  if (st.connected && st.matches) { b.className = 'badge ok'; b.textContent = 'SSH ✓'; b.title = `SSH conectado como ${st.login}` + (st.own ? '' : ' (llave por defecto)'); }
  else if (st.connected) { b.className = 'badge bad'; b.textContent = 'SSH ✗'; b.title = `SSH entra como "${st.login}", no coincide con el usuario del perfil. Genera una llave para este perfil.`; }
  else { b.className = st.own ? 'badge bad' : 'badge off'; b.textContent = st.own ? 'SSH ✗' : 'Sin SSH'; b.title = st.own ? 'GitHub no reconoce la llave del perfil: súbela a su cuenta' : 'Este perfil no tiene llave SSH. Usa el botón "Llave SSH".'; }
}
async function checkSsh() {
  await Promise.all(state.profiles.map(async (p) => {
    try { sshCache[p.id] = await api('GET', `/api/profiles/${p.id}/ssh-status`); } catch { return; }
    document.querySelectorAll(`[data-ssh="${p.id}"]`).forEach((b) => paintSsh(b, sshCache[p.id]));
  }));
}

function renderProfiles() {
  const box = $('#profiles'); box.replaceChildren();
  if (!state.profiles.length) box.append(el('p', { className: 'muted', textContent: 'Aún no tienes perfiles. Crea el primero.' }));
  for (const p of state.profiles) {
    const isGlobal = state.globalProfile === p.id;
    const actions = el('div', { className: 'actions' },
      el('button', { textContent: isGlobal ? 'Quitar global' : 'Usar como global', onclick: guard(async () => {
        await api('POST', '/api/global', { profileId: isGlobal ? null : p.id }); toast(isGlobal ? 'Global desactivado' : `${p.name} es ahora global`); refresh(); }) }),
      el('button', { textContent: 'Llave SSH', onclick: guard(() => openSsh(p)) }),
      el('button', { textContent: 'Editar', onclick: () => openProfile(p) }),
      p.hasToken ? el('button', { textContent: 'Probar token', onclick: guard(async () => {
        const r = await api('POST', `/api/profiles/${p.id}/test`, {});
        toast(r.matches ? `Token válido (${r.login})` : `Token de "${r.login}", no coincide con el usuario`); }) }) : '',
      el('button', { className: 'danger', textContent: 'Eliminar', onclick: guard(async () => {
        if (!confirm(`¿Eliminar el perfil "${p.name}" y sus carpetas asignadas?`)) return;
        await api('DELETE', `/api/profiles/${p.id}`); refresh(); }) }));
    box.append(el('div', { className: 'card' + (isGlobal ? ' global' : '') },
      el('h4', {}, p.name, isGlobal ? el('span', { className: 'badge', textContent: 'global' }) : '',
        sshBadge(p)),
      el('div', { className: 'muted small', textContent: `${p.gitName} <${p.gitEmail}>` }),
      el('div', { className: 'muted small', textContent: [p.username && `@${p.username}`, p.host, p.hasToken && 'token ✓'].filter(Boolean).join(' · ') }),
      actions));
  }
  for (const id of ['#rule-profile', '#clone-profile']) $(id).replaceChildren(...state.profiles.map((p) => el('option', { value: p.id, textContent: p.name })));
}

function renderRules() {
  const tb = $('#rules tbody'); tb.replaceChildren();
  if (!state.rules.length) tb.append(el('tr', {}, el('td', { colSpan: 3, className: 'empty', textContent: 'Sin carpetas asignadas' })));
  for (const r of state.rules) {
    tb.append(el('tr', {}, el('td', { className: 'mono', textContent: r.path }), el('td', { textContent: profileName(r.profileId) }),
      el('td', {}, el('button', { className: 'danger', textContent: 'Quitar', onclick: guard(async () => { await api('DELETE', `/api/rules/${r.id}`); refresh(); }) }))));
  }
}

function openProfile(p) {
  editingId = p?.id ?? null;
  const f = $('#profile-form'); f.reset();
  $('#profile-title').textContent = p ? `Editar "${p.name}"` : 'Nuevo perfil';
  for (const k of ['name', 'gitName', 'gitEmail', 'username', 'host', 'sshKey']) if (p) f.elements[k].value = p[k] ?? '';
  f.elements.host.value ||= 'github.com';
  $('#token-hint').textContent = p?.hasToken ? 'Ya hay un token guardado. Déjalo vacío para conservarlo.' : 'Se usa para push/pull por HTTPS. Necesita permiso repo.';
  $('#profile-error').textContent = '';
  $('#dlg-profile').showModal();
}

$('#btn-new').onclick = () => openProfile(null);
$('#profile-cancel').onclick = () => $('#dlg-profile').close();
$('#profile-form').onsubmit = async (ev) => {
  ev.preventDefault();
  const data = Object.fromEntries(new FormData(ev.target));
  try {
    await (editingId ? api('PUT', `/api/profiles/${editingId}`, data) : api('POST', '/api/profiles', data));
    $('#dlg-profile').close(); toast('Perfil guardado'); refresh();
  } catch (e) { $('#profile-error').textContent = e.message; }
};

$('#rule-form').onsubmit = guard(async (ev) => {
  ev.preventDefault();
  await api('POST', '/api/rules', { path: $('#rule-path').value, profileId: $('#rule-profile').value });
  $('#rule-path').value = ''; toast('Carpeta asignada'); refresh();
});

async function loadBrowse(p) {
  const d = await api('GET', '/api/browse' + (p ? `?path=${encodeURIComponent(p)}` : ''));
  browsePath = d.path; $('#browse-path').textContent = d.path;
  const items = d.parent ? [{ n: '..', p: d.parent }] : [];
  items.push(...d.dirs.map((n) => ({ n, p: d.path.replace(/\/$/, '') + '/' + n })));
  $('#browse-list').replaceChildren(...items.map((i) => el('li', { textContent: i.n === '..' ? '⬆ ..' : '📁 ' + i.n, onclick: guard(() => loadBrowse(i.p)) })));
}
const openBrowse = (target) => guard(async () => { browseTarget = target; await loadBrowse($(target).value || state.home); $('#dlg-browse').showModal(); });
$('#btn-browse').onclick = openBrowse('#rule-path');
$('#clone-browse').onclick = openBrowse('#clone-dir');
$('#browse-cancel').onclick = () => $('#dlg-browse').close();
$('#browse-ok').onclick = () => { $(browseTarget).value = browsePath; $('#dlg-browse').close(); };

function sshMsg(text, ok) { const m = $('#ssh-msg'); m.textContent = text; m.className = 'small ' + (ok ? 'ok' : 'error'); }
async function openSsh(p) {
  sshProfile = p; sshMsg('', true);
  $('#ssh-title').textContent = `Llave SSH de "${p.name}"`;
  const d = await api('GET', `/api/profiles/${p.id}/ssh`);
  showSsh(d);
  $('#dlg-ssh').showModal();
}
function showSsh(d) {
  $('#ssh-info').textContent = d.sshKey ? `Archivo: ${d.sshKey}` : 'Este perfil aún no tiene llave SSH. Genera una y súbela a su cuenta de GitHub.';
  $('#ssh-pub').value = d.publicKey || '';
  for (const id of ['#ssh-copy', '#ssh-upload', '#ssh-open', '#ssh-test']) $(id).disabled = !d.sshKey;
  $('#ssh-generate').textContent = d.sshKey ? 'Regenerar (reutiliza la existente)' : 'Generar llave';
}
const sshAct = (name, fn) => { $(name).onclick = async () => { try { await fn(); } catch (e) { sshMsg(e.message, false); } }; };
sshAct('#ssh-generate', async () => { showSsh(await api('POST', `/api/profiles/${sshProfile.id}/ssh/generate`, {})); sshMsg('Llave lista. Ahora súbela a GitHub.', true); refresh(); });
sshAct('#ssh-copy', async () => { await navigator.clipboard.writeText($('#ssh-pub').value); sshMsg('Copiada al portapapeles', true); });
sshAct('#ssh-upload', async () => { sshMsg((await api('POST', `/api/profiles/${sshProfile.id}/ssh/upload`, {})).message, true); });
sshAct('#ssh-open', async () => {
  await navigator.clipboard.writeText($('#ssh-pub').value);
  await api('POST', `/api/profiles/${sshProfile.id}/ssh/open`, {});
  sshMsg(`Llave copiada. En GitHub, entra con la cuenta ${sshProfile.username || 'del perfil'}, pega la llave en "Key" y guarda.`, true);
});
sshAct('#ssh-test', async () => { const r = await api('POST', `/api/profiles/${sshProfile.id}/ssh/test`, {});
  sshMsg(r.matches ? `Conexión correcta como ${r.login}` : `Conecta como "${r.login}", no coincide con el usuario del perfil`, r.matches); });
$('#ssh-close').onclick = () => $('#dlg-ssh').close();

$('#clone-form').onsubmit = async (ev) => {
  ev.preventDefault();
  const out = $('#clone-result'), btn = $('#clone-go');
  btn.disabled = true; out.className = 'small muted'; out.textContent = 'Clonando…';
  try {
    const r = await api('POST', '/api/clone', { url: $('#clone-url').value, dir: $('#clone-dir').value, profileId: $('#clone-profile').value });
    out.className = 'small ok'; out.textContent = `Clonado en ${r.path}`;
  } catch (e) { out.className = 'small error'; out.textContent = e.message; }
  btn.disabled = false;
};

if (window.__native) $('#btn-quit').remove(); else $('#btn-quit').onclick = guard(async () => {
  if (!confirm('¿Detener el servidor? Tus perfiles seguirán funcionando en git.')) return;
  await api('POST', '/api/quit', {});
  document.body.innerHTML = '<p style="padding:32px">Servidor detenido. Puedes cerrar esta pestaña.</p>';
});

guard(refresh)();
