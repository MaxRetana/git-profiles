'use strict';
const $ = (s) => document.querySelector(s);
let state = null, editingId = null, browsePath = null;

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
  renderProfiles(); renderRules();
}

function renderProfiles() {
  const box = $('#profiles'); box.replaceChildren();
  if (!state.profiles.length) box.append(el('p', { className: 'muted', textContent: 'Aún no tienes perfiles. Crea el primero.' }));
  for (const p of state.profiles) {
    const isGlobal = state.globalProfile === p.id;
    const actions = el('div', { className: 'actions' },
      el('button', { textContent: isGlobal ? 'Quitar global' : 'Usar como global', onclick: guard(async () => {
        await api('POST', '/api/global', { profileId: isGlobal ? null : p.id }); toast(isGlobal ? 'Global desactivado' : `${p.name} es ahora global`); refresh(); }) }),
      el('button', { textContent: 'Editar', onclick: () => openProfile(p) }),
      p.hasToken ? el('button', { textContent: 'Probar token', onclick: guard(async () => {
        const r = await api('POST', `/api/profiles/${p.id}/test`, {});
        toast(r.matches ? `Token válido (${r.login})` : `Token de "${r.login}", no coincide con el usuario`); }) }) : '',
      el('button', { className: 'danger', textContent: 'Eliminar', onclick: guard(async () => {
        if (!confirm(`¿Eliminar el perfil "${p.name}" y sus carpetas asignadas?`)) return;
        await api('DELETE', `/api/profiles/${p.id}`); refresh(); }) }));
    box.append(el('div', { className: 'card' + (isGlobal ? ' global' : '') },
      el('h4', {}, p.name, isGlobal ? el('span', { className: 'badge', textContent: 'global' }) : ''),
      el('div', { className: 'muted small', textContent: `${p.gitName} <${p.gitEmail}>` }),
      el('div', { className: 'muted small', textContent: [p.username && `@${p.username}`, p.host, p.hasToken && 'token ✓', p.sshKey && 'SSH ✓'].filter(Boolean).join(' · ') }),
      actions));
  }
  const sel = $('#rule-profile'); sel.replaceChildren(...state.profiles.map((p) => el('option', { value: p.id, textContent: p.name })));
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
$('#btn-browse').onclick = guard(async () => { await loadBrowse($('#rule-path').value || state.home); $('#dlg-browse').showModal(); });
$('#browse-cancel').onclick = () => $('#dlg-browse').close();
$('#browse-ok').onclick = () => { $('#rule-path').value = browsePath; $('#dlg-browse').close(); };

if (window.__native) $('#btn-quit').remove(); else $('#btn-quit').onclick = guard(async () => {
  if (!confirm('¿Detener el servidor? Tus perfiles seguirán funcionando en git.')) return;
  await api('POST', '/api/quit', {});
  document.body.innerHTML = '<p style="padding:32px">Servidor detenido. Puedes cerrar esta pestaña.</p>';
});

guard(refresh)();
