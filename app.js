'use strict';

// Ikona z panel/public/icons.svg (Phosphor, zobacz skill „icons”); emoji w interfejsie panelu nie używamy.
const uiIcon = (name) => `<svg class="i" aria-hidden="true"><use href="icons.svg?v=7ddc0c9#${name}"></use></svg>`;

// ---------- Stałe ----------
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const ACTION_LABELS = { ban: 'Ban', unban: 'Unban', kick: 'Kick', timeout: 'Timeout', untimeout: 'Untimeout', warn: 'Ostrzeżenie' };
const CASE_LABELS = { ...ACTION_LABELS, untimeout: 'Zdjęcie timeoutu' };
const SLASH_NAMES = { ban: '/ban', unban: '/unban', kick: '/kick', timeout: '/timeout', untimeout: '/untimeout', warn: '/warn dodaj' };
const UNIT_FORMS = {
  m: ['minuta', 'minuty', 'minut'],
  h: ['godzina', 'godziny', 'godzin'],
  d: ['dzień', 'dni', 'dni'],
  w: ['tydzień', 'tygodnie', 'tygodni'],
  mo: ['miesiąc', 'miesiące', 'miesięcy'],
};
const UNIT_LABELS = { m: 'Minuty', h: 'Godziny', d: 'Dni', w: 'Tygodnie', mo: 'Miesiące' };
const RULE_ACTIONS = { alert: 'Alert', timeout: 'Timeout', kick: 'Kick', ban: 'Ban' };
const PLACEHOLDERS = ['{uzytkownik}', '{nick}', '{moderator}', '{moderatorNick}', '{powod}', '{czas}', '{serwer}', '{sprawa}', '{typ}'];
const ACTIVITY_LABELS = { custom: 'Własny opis', playing: 'Gra w', listening: 'Słucha', watching: 'Ogląda', competing: 'Rywalizuje w' };
const PRESENCE_PLACEHOLDERS = ['{czlonkowie}', '{online}', '{serwer}', '{ostrzezenia}', '{sprawy}'];
const VIEWS = ['pulpit', 'statystyki', 'ustawienia', 'uprawnienia', 'czlonkowie', 'logi', 'bump', 'spolecznosc', 'automod', 'poziomy', 'eventy', 'tickety', 'glosowe', 'wiadomosci', 'serwerinfo', 'embedy', 'ostrzezenia', 'sprawy', 'bany', 'dostep'];
const MEMBER_VARS = ['{uzytkownik}', '{nick}', '{serwer}', '{liczba}'];
const TICKET_VARS = ['{uzytkownik}', '{nick}', '{numer}', '{typ}'];
const BUMP_VARS = ['{uzytkownik}', '{nick}', '{liczba}', '{nastepny}', '{godzina}'];
const VAR_SETS = {
  ticket: TICKET_VARS,
  bump: BUMP_VARS,
  bumpReminder: ['{uzytkownik}', '</bump:947088344167366698>'],
  levelUp: ['{user.mention}', '{user.name}', '{user.level}', '{user.xp}', '{earned: Zdobywasz rolę {name}!}'],
};
const EMPTY_GUILD = { channels: [], voiceChannels: [], categories: [], roles: [], emojis: [], bot: null };
// Grupy jak karty w Carl-bocie; klucz = logs.<klucz>ChannelId (kanał grupy).
const LOG_EVENT_GROUPS = {
  messages: [['messageDelete', 'Usunięte wiadomości'], ['messageEdit', 'Edytowane wiadomości'], ['messageBulk', 'Zbiorczo usunięte wiadomości (np. /clear)']],
  joinLeave: [['memberJoin', 'Wejścia na serwer'], ['memberLeave', 'Wyjścia z serwera'], ['memberInvite', 'Kto zaprosił (zaproszenie przy wejściu i wyjściu)']],
  members: [
    ['memberRoles', 'Zmiany ról'],
    ['memberNick', 'Zmiany nazw (pseudonim i nazwa użytkownika)'],
    ['memberAvatar', 'Zmiany zdjęcia profilowego (stare i nowe)'],
    ['memberBan', 'Bany'],
    ['memberUnban', 'Odbanowania'],
    ['memberTimeout', 'Timeouty'],
    ['memberTimeoutRemove', 'Zdjęte timeouty'],
    ['memberKick', 'Wyrzucenia'],
  ],
  server: [
    ['channelCreate', 'Utworzenie kanału'],
    ['channelUpdate', 'Zmiany kanału i jego uprawnień'],
    ['channelDelete', 'Usunięcie kanału'],
    ['threadCreate', 'Utworzenie wątku'],
    ['threadUpdate', 'Zmiany wątku'],
    ['threadDelete', 'Usunięcie wątku'],
    ['roleCreate', 'Utworzenie roli'],
    ['roleUpdate', 'Zmiany ról serwera'],
    ['roleDelete', 'Usunięcie roli'],
    ['serverUpdate', 'Zmiany ustawień serwera'],
    ['emojiUpdate', 'Zmiany emoji'],
    ['inviteCreate', 'Nowe zaproszenia'],
  ],
  voice: [['voiceJoin', 'Wejście na kanał głosowy'], ['voiceMove', 'Przejście między kanałami'], ['voiceLeave', 'Wyjście z kanału głosowego']],
};
const BUTTON_STYLES = { niebieski: 'Niebieski', szary: 'Szary', zielony: 'Zielony', czerwony: 'Czerwony' };
const PANEL_PASSWORD_KEY = 'hopkostki-panel-password';
const PANEL_SESSION_KEY = 'hopkostki-panel-session';
const SAMPLE = { targetId: '111', target: 'hurownik_og', modId: '222', mod: 'dfgbh65', reason: 'Wielokrotne łamanie zasad' };

const state = {
  config: null,
  draft: null,
  defaults: null,
  guild: EMPTY_GUILD,
  status: null,
  msg: null,
  sentMessages: [],
  view: 'pulpit',
  embedAction: 'ban',
  lastField: null,
  casesPage: 1,
  warnUsers: [],
  openWarnUsers: new Set(),
  reloadPending: false,
  commandMeta: null,
  lastActivityInput: null,
  discordPerms: null,
};

// ---------- Narzędzia ----------
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const clone = (value) => JSON.parse(JSON.stringify(value));
const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const pad = (n) => String(n).padStart(2, '0');
const stripEmoji = (text) =>
  String(text ?? '').replace(/[\p{Extended_Pictographic}\u{FE0F}\u{20E3}]/gu, '').replace(/\s{2,}/g, ' ').trim();

function getPath(obj, path) {
  return path.split('.').reduce((o, key) => o?.[key], obj);
}
function setPath(obj, path, value) {
  const keys = path.split('.');
  const last = keys.pop();
  keys.reduce((o, key) => o[key], obj)[last] = value;
}

function plural(n, [one, few, many]) {
  if (n === 1) return one;
  const n10 = n % 10;
  const n100 = n % 100;
  return n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14) ? few : many;
}
const formatDuration = (amount, unit) => `${amount} ${plural(amount, UNIT_FORMS[unit] ?? ['', '', ''])}`;

function fullDate(ms) {
  return new Date(ms).toLocaleString('pl-PL', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
function shortDate(ms) {
  return new Date(ms).toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
function relTime(ms) {
  const diff = ms - Date.now();
  const abs = Math.abs(diff);
  let text;
  if (abs >= 30 * DAY) text = formatDuration(Math.round(abs / (30 * DAY)), 'mo');
  else if (abs >= DAY) text = formatDuration(Math.round(abs / DAY), 'd');
  else if (abs >= HOUR) text = formatDuration(Math.round(abs / HOUR), 'h');
  else text = formatDuration(Math.max(1, Math.round(abs / MINUTE)), 'm');
  return diff >= 0 ? `za ${text}` : `${text} temu`;
}
function formatCountdown(ms) {
  if (ms <= 0) return 'wygasa…';
  const total = Math.floor(ms / 1000);
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${d ? `${d} ${plural(d, UNIT_FORMS.d)} ` : ''}${pad(h)}:${pad(m)}:${pad(s)}`;
}

// Strona stoi na GitHub Pages, a API panelu w funkcji Edge na Supabase (Supabase nie serwuje stron HTML).
// Lokalny wrapper (npm run panel) sam przekazuje wywołania do bota, więc tam ścieżki zostają względne.
const REMOTE_API = 'https://ucjmbdogtzztrkorqzjq.supabase.co/functions/v1/hopkostki-bot/panel/';
const API_BASE = ['localhost', '127.0.0.1'].includes(location.hostname) ? '' : REMOTE_API;

// Hasło żyje tylko w tej karcie (sessionStorage).
function getPanelPassword() {
  try {
    return sessionStorage.getItem(PANEL_PASSWORD_KEY) || '';
  } catch {
    return '';
  }
}
function setPanelPassword(value) {
  try {
    sessionStorage.setItem(PANEL_PASSWORD_KEY, value);
  } catch {
    /* prywatna karta / zablokowany storage - hasło trzeba będzie wpisać ponownie po odświeżeniu */
  }
}
function clearPanelPassword() {
  try {
    sessionStorage.removeItem(PANEL_PASSWORD_KEY);
  } catch {}
}

// Sesja moderatora z kodu /login - w localStorage, więc zostaje po zamknięciu karty (do wylogowania albo
// wygaśnięcia). Bot i tak sprawdza na bieżąco role tej osoby.
function getPanelSession() {
  try {
    return localStorage.getItem(PANEL_SESSION_KEY) || '';
  } catch {
    return '';
  }
}
function setPanelSession(token) {
  try {
    localStorage.setItem(PANEL_SESSION_KEY, token);
  } catch {
    /* zablokowany storage - po odświeżeniu trzeba będzie wygenerować nowy kod */
  }
}
function clearPanelSession() {
  try {
    localStorage.removeItem(PANEL_SESSION_KEY);
  } catch {}
}
const isLoggedIn = () => Boolean(getPanelSession() || getPanelPassword());

async function api(path, options = {}) {
  const session = getPanelSession();
  const res = await fetch(API_BASE + path.replace(/^\/+/, ''), {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(session ? { 'x-panel-session': session } : { 'x-panel-password': getPanelPassword() }),
      ...(options.headers ?? {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    clearPanelPassword();
    clearPanelSession();
    showLoginGate(data.error || 'Złe hasło panelu.');
    throw new Error(data.error || 'Wymagane logowanie.');
  }
  if (!res.ok) {
    const message = data.error || `Błąd ${res.status}`;
    if ([500, 502, 503].includes(res.status)) showConnectionError(message);
    throw new Error(message);
  }
  hideConnectionError();
  return data;
}

let toastTimer = null;
function toast(message, type = 'ok') {
  const el = $('#toast');
  el.textContent = message;
  el.className = `toast show ${type === 'error' ? 'error' : ''}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3000);
}

// ---------- Błędy połączenia z botem ----------
function showConnectionError(message) {
  const el = $('#conn-error');
  el.innerHTML = `<strong>Brak połączenia z botem.</strong> ${esc(message)}`;
  el.classList.remove('hidden');
}
function hideConnectionError() {
  $('#conn-error').classList.add('hidden');
}

// ---------- Logowanie ----------
function showLoginGate(message) {
  const gate = $('#login-gate');
  const wasHidden = gate.classList.contains('hidden');
  gate.classList.remove('hidden');
  $('#app').classList.add('hidden');
  if (message) $('#login-error').textContent = message;
  if (wasHidden) {
    $('#login-password').value = '';
    $('#login-password').focus();
  }
}
function revealApp() {
  $('#login-gate').classList.add('hidden');
  $('#app').classList.remove('hidden');
  $('#login-error').textContent = '';
}

$('#login-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  clearPanelSession();
  setPanelPassword($('#login-password').value);
  $('#login-submit').disabled = true;
  try {
    await api('/status'); // samo wywołanie sprawdza, czy hasło jest poprawne
    await init();
  } catch (error) {
    $('#login-error').textContent = error.message;
  } finally {
    $('#login-submit').disabled = false;
  }
});

// Login i hasło z /login (wpisane albo z przycisku „Zaloguj się do panelu”) → sesja tej osoby.
async function loginWithCredentials(login, password) {
  $('#login-mod-submit').disabled = true;
  try {
    clearPanelPassword();
    clearPanelSession();
    const { token } = await api('/login', { method: 'POST', body: JSON.stringify({ login, password }) });
    setPanelSession(token);
    $('#login-mod-password').value = '';
    await init();
  } catch (error) {
    $('#login-error').textContent = error.message;
  } finally {
    $('#login-mod-submit').disabled = false;
  }
}
$('#login-mod-form').addEventListener('submit', (event) => {
  event.preventDefault();
  loginWithCredentials($('#login-name').value, $('#login-mod-password').value);
});

$('#logout-btn').addEventListener('click', async () => {
  if (getPanelSession()) await api('/logout', { method: 'POST', body: '{}' }).catch(() => {});
  clearPanelPassword();
  clearPanelSession();
  state.me = null;
  showLoginGate();
});

// ---------- Start ----------
let started = false;
async function start() {
  let [{ config, defaults }, guild, { commands }, { me }] = await Promise.all([
    api('/config'),
    api('/guild').catch(() => EMPTY_GUILD),
    api('/commands').catch(() => ({ commands: [] })),
    api('/me'),
  ]);
  state.me = me;
  // Każda komenda ma mieć własną listę ról - brakujące (np. nowe komendy) bot uzupełnia według uprawnień Discorda.
  if (canEdit('uprawnienia') && guild.roles?.length && commands.some((c) => !Array.isArray(config.commandPermissions?.[c.name]))) {
    const filled = await api('/permissions/defaults', { method: 'POST', body: '{}' }).catch(() => null);
    if (filled?.config) config = filled.config;
  }
  state.config = config;
  state.draft = clone(config);
  state.defaults = defaults;
  state.guild = { ...EMPTY_GUILD, ...guild };
  // Opisy komend w Discordzie mają emoji - w panelu pokazujemy sam tekst.
  state.commandMeta = commands.map((c) => ({ ...c, description: stripEmoji(c.description) }));
  if (!state.msg) state.msg = { editingId: null, data: blankMessage() };
  revealApp();
  applyAccess();
  renderConfigUi();
  route();
  if (!started) {
    started = true;
    refreshStatus();
    setInterval(refreshStatus, 15_000);
    setInterval(tick, 1000);
  }
}

async function init() {
  try {
    await start();
  } catch (error) {
    // Hasło/sesja zostały już wyczyszczone i pokazany ekran logowania przez api() - nie ma sensu tu dobijać.
    if (isLoggedIn()) {
      showConnectionError(error.message);
      setTimeout(init, 10_000);
    }
  }
}

function boot() {
  // Przycisk z /login (#login=…&haslo=…): logujemy od razu i usuwamy dane z paska adresu i historii.
  // Sam #login=… (gdy hasło było już wygenerowane wcześniej) tylko wpisuje login.
  if (location.hash.startsWith('#login=')) {
    const params = new URLSearchParams(location.hash.slice(1));
    history.replaceState(null, '', location.pathname + location.search);
    showLoginGate();
    $('#login-name').value = params.get('login') ?? '';
    if (params.get('haslo')) loginWithCredentials(params.get('login'), params.get('haslo'));
    else $('#login-mod-password').focus();
    return;
  }
  if (isLoggedIn()) init();
  else showLoginGate();
}

// Co może zmieniać zalogowana osoba: hasło panelu i administratorzy - wszystko, moderacja - części odblokowane
// rolami. Resztę widzi z kłódką, tylko podglądowo; „Dostęp do panelu” widzi wyłącznie pełny dostęp.
function canEdit(view) {
  if (!state.me || state.me.full || view === 'pulpit') return true;
  return view !== 'dostep' && state.me.sections.includes(view);
}
const canSee = (view) => view !== 'dostep' || !state.me || state.me.full;
// Części, w których prawie wszystko to dane z bota (bez dostępu nie ma czego pokazać).
const DATA_VIEWS = ['sprawy', 'bany', 'wiadomosci', 'statystyki'];
const viewLabel = (view) => $(`#nav a[data-view="${view}"]`)?.textContent.trim() ?? view;

function applyAccess() {
  $$('#nav a').forEach((a) => {
    a.hidden = !canSee(a.dataset.view);
    const locked = !canEdit(a.dataset.view);
    a.classList.toggle('locked', locked);
    a.title = locked ? 'Tylko podgląd - nie możesz tego zmieniać' : '';
  });
  $('#password-card').hidden = !state.me?.full;
  $('#supabase-link').hidden = !state.me?.full;
  $('#role-perms-card').hidden = !state.me?.full;
  $('#setup-run').hidden = !canEdit('ustawienia');
  const chip = $('#me-chip');
  const user = state.me?.kind === 'session' ? state.me.user : null;
  chip.classList.toggle('hidden', !user);
  if (user) {
    chip.innerHTML = `${user.avatar ? `<img src="${esc(user.avatar)}" alt="">` : ''}<span>Zalogowano jako <strong>${esc(user.tag)}</strong><small>${
      state.me.full ? 'pełny dostęp (administrator)' : `może zmieniać ${state.me.sections.length} z ${VIEWS.length - 2} części panelu`
    }</small></span>`;
  }
  renderAccessCard();
}

// Pulpit: co ta osoba może zmieniać, a co widzi tylko podglądowo, i do kiedy ważny jest jej login.
function renderAccessCard() {
  const card = $('#access-card');
  card.classList.toggle('hidden', state.me?.kind !== 'session');
  if (state.me?.kind !== 'session') return;
  const views = VIEWS.filter((v) => v !== 'pulpit' && v !== 'dostep');
  const expires = state.me.expiresAt ? `Login ważny do ${esc(fullDate(state.me.expiresAt))} (${relTime(state.me.expiresAt)}) - potem wpisz /login na Discordzie, żeby dostać nowy.` : '';
  $('#access-summary').innerHTML = `
    <p class="muted small">${state.me.full ? 'Masz pełny dostęp (administrator serwera).' : 'Co możesz zmieniać zależy od Twoich ról na serwerze - bot sprawdza je na bieżąco.'} ${expires}</p>
    <ul class="access-list">${views
      .map((v) => {
        const ok = canEdit(v);
        return `<li class="${ok ? 'ok' : 'locked'}"><span>${uiIcon(ok ? 'check-circle' : 'lock')}</span><a href="#${v}">${esc(viewLabel(v))}</a><small>${ok ? 'możesz zmieniać' : 'tylko podgląd'}</small></li>`;
      })
      .join('')}</ul>`;
}

// Zablokowana część: baner z kłódką (i rolami, które ją odblokowują), a zawartość tylko do podglądu.
function applyViewLock(view) {
  const section = $(`#view-${view}`);
  if (!section) return;
  const locked = !canEdit(view);
  section.classList.toggle('locked', locked);
  let banner = $('.lock-banner', section);
  if (!locked) {
    banner?.remove();
    [...section.children].forEach((el) => el.removeAttribute('inert'));
    return;
  }
  const roleIds = state.config?.panelAccess?.roles?.[view] ?? [];
  const roles = roleIds.map((id) => roleLabel(id).name);
  if (!banner) {
    banner = document.createElement('div');
    banner.className = 'banner lock-banner';
    section.querySelector('.view-head').after(banner);
  }
  banner.innerHTML = `${uiIcon('lock')}<strong>Tylko podgląd</strong> - tej części panelu nie możesz zmieniać${DATA_VIEWS.includes(view) ? ', a jej dane są ukryte' : ''}. ${
    roles.length ? `Odblokowują ją role: ${roles.map((n) => `<strong>${esc(n)}</strong>`).join(', ')}.` : 'Odblokowuje ją tylko administracja serwera.'
  }`;
  [...section.children].forEach((el) => el.toggleAttribute('inert', el !== banner && !el.classList.contains('view-head')));
}

// ---------- Nawigacja ----------
function route() {
  const hash = location.hash.slice(1);
  state.view = VIEWS.includes(hash) && canSee(hash) ? hash : 'pulpit';
  $$('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${state.view}`));
  $$('#nav a').forEach((a) => a.classList.toggle('active', a.dataset.view === state.view));
  $('#nav-current').textContent = viewLabel(state.view);
  closeMobileMenu();
  applyViewLock(state.view);
  // Dane z bota tylko tam, gdzie wolno (inaczej bot i tak odmówi).
  const open = canEdit(state.view);
  if (state.view === 'pulpit') refreshStatus();
  if (state.view === 'statystyki' && open) loadStats();
  if (state.view === 'ostrzezenia' && open) loadWarns();
  if (state.view === 'ustawienia') loadHistory();
  if (state.view === 'sprawy' && open) {
    loadCases();
    loadAppeals();
  }
  if (state.view === 'bany' && open) loadBans();
  if (state.view === 'embedy') renderPreview();
  if (state.view === 'uprawnienia') {
    renderPermissions();
    renderRolePermissions();
    loadDiscordCommandPerms();
  }
  if (state.view === 'glosowe' && open) loadVoice();
  if (state.view === 'tickety' && open) loadTickets();
  if (state.view === 'dostep') loadLogins();
  if (state.view === 'bump') {
    renderBumpPreview();
    if (open) loadBump();
  }
  if (state.view === 'spolecznosc' && open) loadGiveaways();
  if (state.view === 'poziomy') {
    renderLevels();
    if (open) loadLevels();
  }
  if (state.view === 'eventy') {
    renderContests();
    if (open) {
      loadContestOauth();
      if (ctPeopleId) loadContestPeople(ctPeopleId);
    }
  }
  if (state.view === 'wiadomosci') {
    renderMessageEditor();
    if (open) loadSentMessages();
  }
  if (state.view === 'serwerinfo') {
    renderServerInfo();
    if (open) loadServerInfo();
  }
}
// Telefon: menu z zakładkami pod przyciskiem w górnym pasku.
function closeMobileMenu() {
  $('.sidebar').classList.remove('open');
  $('#nav-toggle').setAttribute('aria-expanded', 'false');
}
$('#nav-toggle').addEventListener('click', () => {
  const open = $('.sidebar').classList.toggle('open');
  $('#nav-toggle').setAttribute('aria-expanded', String(open));
});
// Kliknięcie w otwartą już zakładkę nie zmienia # - menu i tak ma się zamknąć.
$('#nav').addEventListener('click', (event) => {
  if (event.target.closest('a')) closeMobileMenu();
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeMobileMenu();
});
document.addEventListener('click', (event) => {
  if ($('.sidebar').classList.contains('open') && !event.target.closest('.sidebar')) closeMobileMenu();
});

window.addEventListener('hashchange', () => {
  // Przycisk z /login otwarty w karcie, w której panel już działa (zmienia się tylko #, bez przeładowania).
  if (location.hash.startsWith('#login=')) boot();
  else route();
});

// ---------- Statystyki ----------
// Wykresy w SVG pisane ręcznie (bez biblioteki), według skilla dataviz: wejścia w górę i wyjścia w dół od wspólnej
// linii (jedna skala), liczba osób jako linia, aktywność jako słupki. Najechanie albo strzałki na wykresie pokazują
// wartości; te same liczby są w tabeli pod wykresami. Kolory: zmienne --viz-* w style.css.
const SVG_NS = 'http://www.w3.org/2000/svg';
const statsView = { range: '30', metric: 'messages', data: null, loading: false, refresh: null, frame: 0 };
const memberLog = { kind: '', q: '', next: null, rows: [], loading: false, timer: null };
const fmtNum = (n) => Number(n ?? 0).toLocaleString('pl-PL');
const fmtHours = (h) => Number(h ?? 0).toLocaleString('pl-PL', { maximumFractionDigits: h >= 10 ? 0 : 1 });
const keyDate = (key) => new Date(`${key}T12:00:00Z`);
const dayText = (key, opts) => keyDate(key).toLocaleDateString('pl-PL', { timeZone: 'UTC', ...opts });
const PREV_LABEL = { 7: 'poprzednich 7 dni', 30: 'poprzednich 30 dni', 90: 'poprzednich 90 dni', 365: 'poprzedniego roku' };
const SOURCE_LABEL = { member: 'z listy członków', log: 'z logu', system: 'z wiadomości Discorda', invite: 'z zaproszeń' };
const METRICS = {
  messages: { unit: (n) => `${fmtNum(n)} ${plural(n, ['wiadomość', 'wiadomości', 'wiadomości'])} z XP`, axis: fmtNum },
  voice: { unit: (n) => `${fmtHours(n)} h na głosowych`, axis: fmtHours },
  active: { unit: (n) => `${fmtNum(n)} ${plural(n, ['aktywna osoba', 'aktywne osoby', 'aktywnych osób'])}`, axis: fmtNum },
  onlineMax: { unit: (n) => `najwięcej online: ${fmtNum(n)}`, axis: fmtNum },
};

// Podpis przedziału: dzień („29 lis”), tydzień od poniedziałku albo miesiąc. long - do podpowiedzi i tabeli.
function bucketLabel(key, unit, long = false) {
  if (unit === 'month') return dayText(key, { month: long ? 'long' : 'short', year: 'numeric' });
  if (unit === 'week') {
    const end = new Date(keyDate(key).getTime() + 6 * DAY).toISOString().slice(0, 10);
    return long ? `${dayText(key, { day: 'numeric', month: 'short' })} - ${dayText(end, { day: 'numeric', month: 'short', year: 'numeric' })}` : dayText(key, { day: 'numeric', month: 'short' });
  }
  return long ? dayText(key, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' }) : dayText(key, { day: 'numeric', month: 'short' });
}
const dateOf = (ms) => new Date(ms).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long', year: 'numeric' });

function formatStay(ms) {
  if (ms === null || ms === undefined) return '-';
  if (ms < HOUR) return formatDuration(Math.max(1, Math.round(ms / MINUTE)), 'm');
  if (ms < DAY) return formatDuration(Math.round(ms / HOUR), 'h');
  if (ms < 60 * DAY) return formatDuration(Math.round(ms / DAY), 'd');
  return formatDuration(Math.round(ms / (30 * DAY)), 'mo');
}

function svgEl(tag, attrs = {}, text) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) if (value !== null && value !== undefined) el.setAttribute(key, value);
  if (text !== undefined) el.textContent = text;
  return el;
}
// Krok osi: 1, 2 albo 5 razy potęga dziesięciu (dla liczb osób co najmniej 1).
function niceStep(range, count = 4, min = 1) {
  const raw = Math.max(range / count, min);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  return Math.max(min, (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag);
}
// Słupek od linii bazowej y0 do y1: koniec z danymi zaokrąglony 4 px, przy linii bazowej prosto.
function barPath(x, w, y0, y1) {
  const h = Math.abs(y1 - y0);
  if (h < 0.5) return '';
  const r = Math.min(4, w / 2, h);
  if (y1 < y0) return `M${x},${y0}V${y1 + r}A${r},${r} 0 0 1 ${x + r},${y1}H${x + w - r}A${r},${r} 0 0 1 ${x + w},${y1 + r}V${y0}Z`;
  return `M${x},${y0}V${y1 - r}A${r},${r} 0 0 0 ${x + r},${y1}H${x + w - r}A${r},${r} 0 0 0 ${x + w},${y1 - r}V${y0}Z`;
}
// Które przedziały podpisać na osi X: tyle, ile się zmieści, zawsze z ostatnim (dziś).
function xLabelEvery(n, width) {
  const fit = Math.max(2, Math.floor(width / 64));
  return Math.max(1, Math.ceil(n / fit));
}

// Wspólna obsługa podpowiedzi: najechanie, dotyk i strzałki na wykresie (fokus) pokazują ten sam przedział.
function attachHover(box, { count, indexAt, show, hide }) {
  let tip = $('.viz-tip', box);
  if (!tip) {
    tip = document.createElement('div');
    tip.className = 'viz-tip';
    tip.hidden = true;
    box.append(tip);
  }
  let active = -1;
  const place = (i, x) => {
    active = i;
    tip.innerHTML = show(i);
    tip.hidden = false;
    const boxW = box.clientWidth;
    const tipW = tip.offsetWidth;
    let left = x + 14;
    if (left + tipW > boxW) left = Math.max(0, x - tipW - 14);
    tip.style.left = `${left}px`;
    tip.style.top = '4px';
  };
  const off = () => {
    active = -1;
    tip.hidden = true;
    hide();
  };
  box.onpointermove = (event) => {
    const rect = box.getBoundingClientRect();
    const i = indexAt(event.clientX - rect.left);
    if (i < 0 || i >= count) return off();
    place(i, event.clientX - rect.left);
  };
  box.onpointerleave = off;
  box.onblur = off;
  box.onfocus = () => place(count - 1, box.clientWidth - 20);
  box.onkeydown = (event) => {
    const keys = { ArrowLeft: -1, ArrowRight: 1, Home: -Infinity, End: Infinity };
    if (!(event.key in keys)) return;
    event.preventDefault();
    const step = keys[event.key];
    const next = Number.isFinite(step) ? Math.min(count - 1, Math.max(0, (active < 0 ? count - 1 : active) + step)) : step < 0 ? 0 : count - 1;
    place(next, Math.min(box.clientWidth - 20, Math.max(20, (next + 0.5) * (box.clientWidth / count))));
  };
  return { place, off };
}

function chartEmpty(box, text) {
  box.innerHTML = `<div class="chart-empty">${esc(text)}</div>`;
  box.removeAttribute('tabindex');
  box.onpointermove = box.onpointerleave = box.onfocus = box.onblur = box.onkeydown = null;
}

// Wejścia (w górę) i wyjścia (w dół) w każdym przedziale, na jednej skali.
function renderFlow(data) {
  const box = $('#chart-flow');
  const { series, unit } = data;
  const n = series.length;
  const W = Math.max(280, box.clientWidth || 640);
  const H = 250;
  const pad = { l: 34, r: 6, t: 18, b: 26 };
  const plotW = W - pad.l - pad.r;
  const plotH = H - pad.t - pad.b;
  const joins = series.map((p) => p.joins);
  const leaves = series.map((p) => (p.partialLeaves ? 0 : p.leaves));
  const maxJ = Math.max(0, ...joins);
  const maxL = Math.max(0, ...leaves);
  if (!maxJ && !maxL) return chartEmpty(box, 'W tym okresie nikt nie wszedł ani nie wyszedł.');
  const step = niceStep(maxJ + maxL, 5);
  const top = Math.ceil(maxJ / step) * step || step;
  const bottom = Math.ceil(maxL / step) * step;
  const k = plotH / (top + bottom);
  const y0 = pad.t + top * k;
  const band = plotW / n;
  const barW = Math.min(24, Math.max(2, band * 0.62));
  const bx = (i) => pad.l + i * band + (band - barW) / 2;
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': `Wejścia i wyjścia: ${fmtNum(data.totals.joins)} wejść, ${fmtNum(data.totals.leaves)} wyjść. Szczegóły w tabeli pod wykresami.` });
  const grid = svgEl('g', { class: 'grid' });
  for (let v = step; v <= top; v += step) {
    const y = Math.round(y0 - v * k) + 0.5;
    grid.append(svgEl('line', { x1: pad.l, x2: W - pad.r, y1: y, y2: y }));
    svg.append(svgEl('text', { x: pad.l - 6, y: y + 4, 'text-anchor': 'end' }, fmtNum(v)));
  }
  for (let v = step; v <= bottom; v += step) {
    const y = Math.round(y0 + v * k) + 0.5;
    grid.append(svgEl('line', { x1: pad.l, x2: W - pad.r, y1: y, y2: y }));
    svg.append(svgEl('text', { x: pad.l - 6, y: y + 4, 'text-anchor': 'end' }, fmtNum(v)));
  }
  svg.prepend(grid);
  // Okres bez danych o wyjściach (przed pierwszym logiem): wyszarzony pas pod linią.
  const noLeaves = series.findIndex((p) => !p.partialLeaves);
  const gapEnd = noLeaves === -1 ? n : noLeaves;
  if (gapEnd > 0 && bottom > 0) {
    svg.append(svgEl('rect', { class: 'nodata', x: pad.l, y: y0 + 1, width: gapEnd * band, height: bottom * k - 1, rx: 4 }));
    if (gapEnd * band > 150) svg.append(svgEl('text', { x: pad.l + 8, y: y0 + 16 }, 'brak danych o wyjściach'));
  }
  const bands = svgEl('g');
  const bars = svgEl('g');
  series.forEach((p, i) => {
    bands.append(svgEl('rect', { class: 'hover-band', x: pad.l + i * band, y: pad.t, width: band, height: plotH, 'data-i': i }));
    const up = barPath(bx(i), barW, y0 - 1, y0 - 1 - p.joins * k);
    if (up) bars.append(svgEl('path', { class: `bar join${p.partialJoins ? ' partial' : ''}`, d: up }));
    if (!p.partialLeaves) {
      const down = barPath(bx(i), barW, y0 + 1, y0 + 1 + p.leaves * k);
      if (down) bars.append(svgEl('path', { class: 'bar leave', d: down }));
    }
  });
  svg.append(bands, bars);
  svg.append(svgEl('line', { class: 'zero', x1: pad.l, x2: W - pad.r, y1: Math.round(y0) + 0.5, y2: Math.round(y0) + 0.5 }));
  // Podpisy tylko przy największych wartościach - resztę mówią oś, podpowiedź i tabela.
  const peakJ = joins.indexOf(maxJ);
  if (maxJ > 0) svg.append(svgEl('text', { class: 'value', x: bx(peakJ) + barW / 2, y: y0 - 1 - maxJ * k - 5, 'text-anchor': 'middle' }, fmtNum(maxJ)));
  const peakL = leaves.indexOf(maxL);
  if (maxL > 0) svg.append(svgEl('text', { class: 'value', x: bx(peakL) + barW / 2, y: y0 + 1 + maxL * k + 13, 'text-anchor': 'middle' }, fmtNum(maxL)));
  const every = xLabelEvery(n, plotW);
  series.forEach((p, i) => {
    if ((n - 1 - i) % every) return;
    svg.append(svgEl('text', { x: pad.l + (i + 0.5) * band, y: H - 6, 'text-anchor': 'middle' }, bucketLabel(p.key, unit)));
  });
  box.innerHTML = '';
  box.append(svg);
  box.tabIndex = 0;
  const bandEls = [...bands.children];
  attachHover(box, {
    count: n,
    indexAt: (x) => Math.floor((x * (W / box.clientWidth) - pad.l) / band),
    show: (i) => {
      bandEls.forEach((el, j) => el.classList.toggle('on', j === i));
      const p = series[i];
      const joinRow = `<div class="t-row"><span class="key line join"></span><b>${fmtNum(p.joins)}</b><span>${plural(p.joins, ['wejście', 'wejścia', 'wejść'])}${p.partialJoins ? ' (tylko osoby, które zostały)' : ''}</span></div>`;
      const leaveRow = p.partialLeaves
        ? '<div class="t-row"><span class="key line leave"></span><span>wyjść: brak danych</span></div>'
        : `<div class="t-row"><span class="key line leave"></span><b>${fmtNum(p.leaves)}</b><span>${plural(p.leaves, ['wyjście', 'wyjścia', 'wyjść'])}</span></div>`;
      const net = !p.partialJoins && !p.partialLeaves ? `<div class="t-row"><span>bilans</span><b>${p.joins - p.leaves > 0 ? '+' : ''}${fmtNum(p.joins - p.leaves)}</b></div>` : '';
      return `<div class="t-title">${esc(bucketLabel(p.key, unit, true))}</div>${joinRow}${leaveRow}${net}`;
    },
    hide: () => bandEls.forEach((el) => el.classList.remove('on')),
  });
}

// Linia: liczba osób na koniec każdego przedziału (od kiedy wiadomo o wyjściach).
function renderMembers(data) {
  const box = $('#chart-members');
  const { series, unit } = data;
  const values = series.map((p) => p.members);
  const known = values.filter((v) => v !== null);
  if (!known.length) {
    return chartEmpty(box, data.backfill.state === 'done' ? 'Liczba osób w czasie pojawi się, gdy bot zapisze pierwsze wyjścia.' : 'Liczba osób w czasie pojawi się, gdy wczyta się historia wejść i wyjść.');
  }
  const W = Math.max(260, box.clientWidth || 400);
  const H = 200;
  const pad = { l: 40, r: 34, t: 16, b: 26 };
  const plotW = W - pad.l - pad.r;
  const plotH = H - pad.t - pad.b;
  const min = Math.min(...known);
  const max = Math.max(...known);
  const step = niceStep(Math.max(1, max - min), 4);
  let lo = Math.floor(min / step) * step;
  let hi = Math.ceil(max / step) * step;
  if (lo === hi) hi = lo + step;
  if (hi - max < step / 4) hi += step;
  if (min - lo < step / 4 && lo >= step) lo -= step;
  const n = series.length;
  const x = (i) => pad.l + (n === 1 ? plotW / 2 : (i * plotW) / (n - 1));
  const y = (v) => pad.t + plotH - ((v - lo) / (hi - lo)) * plotH;
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': `Liczba osób na serwerze: teraz ${fmtNum(known.at(-1))}. Szczegóły w tabeli pod wykresami.` });
  const grid = svgEl('g', { class: 'grid' });
  for (let v = lo; v <= hi + 0.001; v += step) {
    const yy = Math.round(y(v)) + 0.5;
    grid.append(svgEl('line', { x1: pad.l, x2: W - pad.r, y1: yy, y2: yy }));
    svg.append(svgEl('text', { x: pad.l - 6, y: yy + 4, 'text-anchor': 'end' }, fmtNum(v)));
  }
  svg.append(grid);
  let d = '';
  let pen = false;
  values.forEach((v, i) => {
    if (v === null) {
      pen = false;
      return;
    }
    d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
    pen = true;
  });
  svg.append(svgEl('path', { class: 'line', d }));
  const last = values.length - 1 - [...values].reverse().findIndex((v) => v !== null);
  const first = values.findIndex((v) => v !== null);
  svg.append(svgEl('circle', { class: 'dot', cx: x(last), cy: y(values[last]), r: 4 }));
  svg.append(svgEl('text', { class: 'value', x: x(last) + 7, y: y(values[last]) + 4 }, fmtNum(values[last])));
  if (first !== last && Math.abs(x(first) - x(last)) > 60) svg.append(svgEl('text', { class: 'value', x: x(first), y: y(values[first]) - 8, 'text-anchor': 'start' }, fmtNum(values[first])));
  const every = xLabelEvery(n, plotW);
  series.forEach((p, i) => {
    if ((n - 1 - i) % every) return;
    svg.append(svgEl('text', { x: x(i), y: H - 6, 'text-anchor': i === n - 1 ? 'end' : 'middle' }, bucketLabel(p.key, unit)));
  });
  const cross = svgEl('line', { class: 'cross', y1: pad.t, y2: pad.t + plotH, visibility: 'hidden' });
  const hot = svgEl('circle', { class: 'dot', r: 4, visibility: 'hidden' });
  svg.append(cross, hot);
  box.innerHTML = '';
  box.append(svg);
  box.tabIndex = 0;
  attachHover(box, {
    count: n,
    indexAt: (px) => {
      const sx = px * (W / box.clientWidth);
      return n === 1 ? 0 : Math.round(((sx - pad.l) / plotW) * (n - 1));
    },
    show: (i) => {
      const v = values[i];
      cross.setAttribute('x1', x(i));
      cross.setAttribute('x2', x(i));
      cross.setAttribute('visibility', 'visible');
      if (v !== null) {
        hot.setAttribute('cx', x(i));
        hot.setAttribute('cy', y(v));
        hot.setAttribute('visibility', 'visible');
      } else hot.setAttribute('visibility', 'hidden');
      const label = unit === 'day' ? bucketLabel(series[i].key, unit, true) : `koniec okresu ${bucketLabel(series[i].key, unit, true)}`;
      return `<div class="t-title">${esc(label)}</div><div class="t-row"><span class="key line violet"></span>${v === null ? '<span>brak danych</span>' : `<b>${fmtNum(v)}</b><span>${plural(v, ['osoba', 'osoby', 'osób'])}</span>`}</div>`;
    },
    hide: () => {
      cross.setAttribute('visibility', 'hidden');
      hot.setAttribute('visibility', 'hidden');
    },
  });
}

// Słupki aktywności z poziomów (albo najwięcej osób online) - jedna wartość naraz.
function renderActivity(data) {
  const box = $('#chart-activity');
  const { series, unit } = data;
  const metric = statsView.metric;
  const since = metric === 'onlineMax' ? null : data.levelsSince;
  const lastDay = (p) => (unit === 'day' ? p.key : new Date(keyDate(p.key).getTime() + (unit === 'week' ? 6 : 30) * DAY).toISOString().slice(0, 10));
  const values = series.map((p) => {
    if (metric === 'onlineMax') return p.onlineMax;
    if (!since || lastDay(p) < since) return null;
    return metric === 'voice' ? p.voice / 60 : p[metric];
  });
  const known = values.filter((v) => v !== null);
  if (!known.length || Math.max(...known) <= 0) {
    return chartEmpty(box, metric === 'onlineMax' ? 'Najwięcej osób online bot zapisuje od dziś, co 10 minut.' : 'Brak aktywności z poziomów w tym okresie.');
  }
  const W = Math.max(260, box.clientWidth || 400);
  const H = 200;
  const pad = { l: 40, r: 6, t: 18, b: 26 };
  const plotW = W - pad.l - pad.r;
  const plotH = H - pad.t - pad.b;
  const max = Math.max(...known);
  const step = niceStep(max, 4, metric === 'voice' ? 0.5 : 1);
  const top = Math.ceil(max / step) * step;
  const n = series.length;
  const band = plotW / n;
  const barW = Math.min(24, Math.max(2, band * 0.62));
  const bx = (i) => pad.l + i * band + (band - barW) / 2;
  const y = (v) => pad.t + plotH - (v / top) * plotH;
  const fmt = METRICS[metric];
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': 'Aktywność w czasie. Szczegóły w tabeli pod wykresami.' });
  const grid = svgEl('g', { class: 'grid' });
  for (let v = step; v <= top + step / 1000; v += step) {
    const yy = Math.round(y(v)) + 0.5;
    grid.append(svgEl('line', { x1: pad.l, x2: W - pad.r, y1: yy, y2: yy }));
    svg.append(svgEl('text', { x: pad.l - 6, y: yy + 4, 'text-anchor': 'end' }, fmt.axis(v)));
  }
  svg.append(grid);
  const firstKnown = values.findIndex((v) => v !== null);
  if (firstKnown > 0 && firstKnown * band > 120) {
    svg.append(svgEl('rect', { class: 'nodata', x: pad.l, y: pad.t, width: firstKnown * band, height: plotH, rx: 4 }));
    svg.append(svgEl('text', { x: pad.l + 8, y: pad.t + 16 }, metric === 'onlineMax' ? 'jeszcze bez odczytów' : 'przed startem poziomów'));
  }
  const bands = svgEl('g');
  const bars = svgEl('g');
  values.forEach((v, i) => {
    bands.append(svgEl('rect', { class: 'hover-band', x: pad.l + i * band, y: pad.t, width: band, height: plotH }));
    if (v) bars.append(svgEl('path', { class: 'bar violet', d: barPath(bx(i), barW, pad.t + plotH, y(v)) }));
  });
  svg.append(bands, bars);
  const base = Math.round(pad.t + plotH) + 0.5;
  svg.append(svgEl('line', { class: 'zero', x1: pad.l, x2: W - pad.r, y1: base, y2: base }));
  const peak = values.indexOf(max);
  svg.append(svgEl('text', { class: 'value', x: bx(peak) + barW / 2, y: y(max) - 5, 'text-anchor': 'middle' }, fmt.axis(max)));
  const every = xLabelEvery(n, plotW);
  series.forEach((p, i) => {
    if ((n - 1 - i) % every) return;
    svg.append(svgEl('text', { x: pad.l + (i + 0.5) * band, y: H - 6, 'text-anchor': 'middle' }, bucketLabel(p.key, unit)));
  });
  box.innerHTML = '';
  box.append(svg);
  box.tabIndex = 0;
  const bandEls = [...bands.children];
  attachHover(box, {
    count: n,
    indexAt: (x) => Math.floor((x * (W / box.clientWidth) - pad.l) / band),
    show: (i) => {
      bandEls.forEach((el, j) => el.classList.toggle('on', j === i));
      const v = values[i];
      return `<div class="t-title">${esc(bucketLabel(series[i].key, unit, true))}</div><div class="t-row"><span class="key line violet"></span>${v === null ? '<span>brak danych</span>' : `<span>${esc(fmt.unit(v))}</span>`}</div>`;
    },
    hide: () => bandEls.forEach((el) => el.classList.remove('on')),
  });
}

function kpi(label, value, sub = '') {
  return `<div class="kpi"><span class="kpi-label">${esc(label)}</span><b class="kpi-value">${value}</b>${sub ? `<span class="kpi-sub">${sub}</span>` : ''}</div>`;
}
// Zmiana względem poprzedniego okresu: strzałka, znak i kolor (dobrze / źle zależy od tego, co rośnie).
function delta(change, upIsGood, what) {
  if (change === 0) return `<span class="kpi-delta flat">bez zmian</span> ${what}`;
  const good = change > 0 === upIsGood;
  return `<span class="kpi-delta ${good ? 'good' : 'bad'}">${uiIcon(change > 0 ? 'trend-up' : 'trend-down')}${change > 0 ? '+' : ''}${fmtNum(change)}</span> ${what}`;
}

function renderKpis(data) {
  const t = data.totals;
  const prev = t.prev;
  const prevWhat = PREV_LABEL[data.range] ? `względem ${PREV_LABEL[data.range]}` : '';
  const leavesFrom = data.complete.leavesSince && data.complete.leavesSince > Date.parse(`${data.from}T00:00:00`) ? data.complete.leavesSince : null;
  const membersSub = [
    data.online !== null && data.online !== undefined ? `online teraz: ${fmtNum(data.online)}` : '',
    t.membersStart !== null && t.membersNow !== null ? delta(t.membersNow - t.membersStart, true, `od ${esc(dayText(data.from, { day: 'numeric', month: 'short' }))}`) : '',
  ].filter(Boolean).join('<br>');
  const stayedPct = t.joins ? Math.round((t.stayed / t.joins) * 100) : null;
  $('#stats-kpis').innerHTML = [
    kpi('Osoby na serwerze', t.membersNow === null ? '-' : fmtNum(t.membersNow), membersSub),
    kpi('Weszło', fmtNum(t.joins), prev?.joinsComplete && prevWhat ? delta(t.joins - prev.joins, true, prevWhat) : t.people < t.joins ? `${fmtNum(t.people)} ${plural(t.people, ['osoba', 'różne osoby', 'różnych osób'])}, część weszła kilka razy` : ''),
    kpi('Wyszło', fmtNum(t.leaves), leavesFrom ? `liczone od ${esc(dateOf(leavesFrom))}` : prev?.leavesComplete && prevWhat ? delta(t.leaves - prev.leaves, false, prevWhat) : ''),
    kpi('Bilans', `${t.net > 0 ? '+' : ''}${fmtNum(t.net)}`, 'wejścia minus wyjścia'),
    kpi('Zostało z nowych', stayedPct === null ? '-' : `${stayedPct}%`, t.joins ? `${fmtNum(t.stayed)} z ${fmtNum(t.joins)} wejść` : 'nikt nie wszedł'),
  ].join('');
}

function renderStay(data) {
  const t = data.totals;
  const box = $('#stats-stay');
  if (!t.joins) {
    box.innerHTML = '<p class="muted">W tym okresie nikt nie wszedł na serwer.</p>';
    return;
  }
  const part = (n, cls, label) => {
    if (!n) return '';
    const pct = Math.round((n / t.joins) * 100);
    return `<span class="${cls}" style="flex:${n} 1 0" title="${esc(`${label}: ${fmtNum(n)} (${pct}%)`)}">${pct >= 12 ? `${pct}%` : ''}</span>`;
  };
  const partial = data.complete.joinsSince && data.complete.joinsSince > Date.parse(`${data.from}T00:00:00`);
  box.innerHTML = `
    <div class="stay-bar" role="img" aria-label="${esc(`Z ${t.joins} wejść ${t.stayed} osób zostało, ${t.left} wyszło`)}">${part(t.stayed, 'join', 'Zostały')}${part(t.left, 'leave', 'Wyszły')}</div>
    <ul class="viz-legend"><li><span class="key bar join"></span>Zostały (${fmtNum(t.stayed)})</li><li><span class="key bar leave"></span>Wyszły (${fmtNum(t.left)})</li></ul>
    <ul class="stay-facts">
      <li>W ciągu doby wyszło: <b>${fmtNum(t.leftDay)}</b>, w ciągu tygodnia: <b>${fmtNum(t.leftWeek)}</b></li>
      ${t.medianStay !== null ? `<li>Połowa osób, które wyszły, była na serwerze krócej niż <b>${esc(formatStay(t.medianStay))}</b></li>` : ''}
      ${t.returning ? `<li>Wróciło po wcześniejszym wyjściu: <b>${fmtNum(t.returning)}</b></li>` : ''}
      ${t.peak?.joins ? `<li>Najwięcej wejść: <b>${fmtNum(t.peak.joins)}</b> (${esc(bucketLabel(t.peak.key, data.unit, true))})</li>` : ''}
    </ul>
    ${partial ? `<p class="muted small chart-note">Przed ${esc(dateOf(data.complete.joinsSince))} bot zna tylko osoby, które dalej są na serwerze, więc z tamtych wejść nikt nie wyszedł.</p>` : ''}`;
}

function renderInviters(data) {
  const list = data.inviters ?? [];
  const box = $('#stats-inviters');
  if (!list.length) {
    box.innerHTML = '<li class="muted">W tym okresie bot nie ustalił, kto kogo zaprosił.</li>';
    return;
  }
  const max = Math.max(...list.map((i) => i.joins));
  box.innerHTML = list
    .map(
      (i) => `<li>
        <span class="who"><img src="${esc(i.avatar)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.visibility='hidden'"><span title="${esc(i.id)}">${esc(i.name ?? i.id)}</span></span>
        <span class="track" aria-hidden="true"><i style="width:${Math.max(4, Math.round((i.joins / max) * 100))}%"></i></span>
        <span class="fig">${fmtNum(i.joins)} <small>(${fmtNum(i.stayed)} ${plural(i.stayed, ['została', 'zostały', 'zostało'])})</small></span>
      </li>`,
    )
    .join('');
}

function renderStatsTable(data) {
  const fmtOr = (v, f = fmtNum) => (v === null || v === undefined ? '-' : f(v));
  const levels = (p) => data.levelsSince && (data.unit === 'day' ? p.key : p.key.slice(0, 7)) >= (data.unit === 'day' ? data.levelsSince : data.levelsSince.slice(0, 7));
  const rows = [...data.series]
    .reverse()
    .map(
      (p) => `<tr><td>${esc(bucketLabel(p.key, data.unit, true))}</td><td>${fmtNum(p.joins)}${p.partialJoins ? '*' : ''}</td><td>${p.partialLeaves ? '-' : fmtNum(p.leaves)}</td><td>${fmtOr(p.members)}</td>
        <td>${levels(p) ? fmtNum(p.messages) : '-'}</td><td>${levels(p) ? fmtHours(p.voice / 60) : '-'}</td><td>${levels(p) ? fmtNum(p.active) : '-'}</td><td>${fmtOr(p.onlineMax)}</td></tr>`,
    )
    .join('');
  $('#stats-table').innerHTML = `<thead><tr><th>Okres</th><th>Wejścia</th><th>Wyjścia</th><th>Osób na koniec</th><th>Wiadomości z XP</th><th>Godziny na głosowych</th><th>Aktywne osoby</th><th>Najwięcej online</th></tr></thead><tbody>${rows}</tbody>
    <tfoot><tr><td colspan="8" class="muted small">* tylko osoby, które dalej są na serwerze. „-” to brak danych z tego okresu.</td></tr></tfoot>`;
}

function renderNotes(data) {
  const from = Date.parse(`${data.from}T00:00:00`);
  const { joinsSince, leavesSince } = data.complete;
  const notes = [];
  if (joinsSince && joinsSince > from) notes.push(`Jaśniejsze słupki (przed ${dateOf(joinsSince)}): tylko osoby, które dalej są na serwerze. Daty ich wejść bot zna z listy członków.`);
  if (!joinsSince) notes.push('Wszystkie wejścia pochodzą na razie z listy członków, więc widać tylko osoby, które dalej są na serwerze.');
  if (leavesSince && leavesSince > from) notes.push(`Wyjścia bot zna od ${dateOf(leavesSince)}, od kiedy działa log wejść i wyjść.`);
  $('#flow-note').textContent = notes.join(' ');
  $('#members-note').textContent = leavesSince && leavesSince > from ? `Liczba osób jest znana od ${dateOf(leavesSince)}. Wcześniej brakuje danych o wyjściach.` : '';
  const activity = {
    messages: 'Liczą się wiadomości, za które było XP, więc spam i wiadomości pisane jedna po drugiej odpadają.',
    voice: 'Czas na kanałach głosowych, za który było XP.',
    active: 'Osoby, które w danym okresie dostały jakiekolwiek XP.',
    onlineMax: 'Najwięcej osób online w ciągu doby, z odczytów co 10 minut.',
  }[statsView.metric];
  $('#activity-note').textContent = `${activity}${statsView.metric !== 'onlineMax' && data.levelsSince ? ` Dane od ${dateOf(Date.parse(`${data.levelsSince}T12:00:00Z`))}, kiedy ruszyły poziomy.` : ''}`;
}

function renderBackfill(data) {
  const b = data.backfill;
  const box = $('#stats-backfill');
  const channels = (b.channels ?? []).filter((c) => c.scanned || c.error);
  const where = channels.map((c) => `#${c.name}`).join(', ');
  if (b.state === 'done') {
    box.hidden = true;
    const parts = (b.channels ?? []).map((c) => (c.error ? `#${c.name} (${c.error})` : `#${c.name} (${fmtNum(c.scanned)} ${plural(c.scanned, ['wiadomość', 'wiadomości', 'wiadomości'])})`));
    const fromMembers = b.members !== null && b.members !== undefined ? 'listy członków' : '';
    const fromChannels = parts.length ? `${parts.length === 1 ? 'kanału' : 'kanałów'} ${parts.join(', ')}` : '';
    $('#history-source').innerHTML = `Starsza historia pochodzi z ${esc([fromMembers, fromChannels].filter(Boolean).join(' i ') || 'listy członków')}. Nowe wejścia i wyjścia bot zapisuje na bieżąco.${state.me?.full ? ' <button type="button" class="btn ghost small" id="stats-rescan">Wczytaj jeszcze raz</button>' : ''}`;
    return;
  }
  $('#history-source').textContent = '';
  box.hidden = false;
  box.innerHTML =
    b.state === 'waiting'
      ? 'Bot zaraz zacznie wczytywać historię wejść i wyjść: listę członków i kanały z logami. Wykresy uzupełnią się same, nie trzeba odświeżać.<span class="progress"><i></i></span>'
      : `Bot wczytuje historię wejść i wyjść${where ? ` z ${esc(where)}` : ''}. Przejrzał już ${fmtNum(b.scanned)} ${plural(b.scanned, ['wiadomość', 'wiadomości', 'wiadomości'])} i znalazł ${fmtNum(b.found)} ${plural(b.found, ['wpis', 'wpisy', 'wpisów'])}. Wykresy uzupełnią się same.<span class="progress"><i></i></span>`;
}

function renderStats() {
  const data = statsView.data;
  if (!data) return;
  renderKpis(data);
  renderFlow(data);
  renderMembers(data);
  renderActivity(data);
  renderStay(data);
  renderInviters(data);
  renderStatsTable(data);
  renderNotes(data);
  renderBackfill(data);
  const unitText = { day: 'dziennie', week: 'tygodniowo', month: 'miesięcznie' }[data.unit];
  $('#stats-range-note').textContent = `${bucketLabel(data.from, 'day', true)} - dziś, ${unitText}`;
}

async function loadStats() {
  if (statsView.loading) return;
  statsView.loading = true;
  $('#stats-body').classList.add('loading');
  try {
    statsView.data = await api(`/stats?range=${encodeURIComponent(statsView.range)}`);
    renderStats();
  } catch (error) {
    toast(error.message, 'error');
  } finally {
    statsView.loading = false;
    $('#stats-body').classList.remove('loading');
  }
  // Póki historia się wczytuje, odświeżamy co 20 s (tylko na tej zakładce).
  clearTimeout(statsView.refresh);
  if (statsView.data && statsView.data.backfill.state !== 'done') {
    statsView.refresh = setTimeout(() => {
      if (state.view === 'statystyki' && document.visibilityState === 'visible') {
        loadStats();
        loadMemberHistory(true);
      }
    }, 20_000);
  }
  if (!memberLog.rows.length && !memberLog.loading) loadMemberHistory(true);
}

function setPressed(group, button) {
  $$('button', group).forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
}
$('#stats-range').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-range]');
  if (!button || button.dataset.range === statsView.range) return;
  statsView.range = button.dataset.range;
  setPressed($('#stats-range'), button);
  loadStats();
});
$('#stats-metric').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-metric]');
  if (!button) return;
  statsView.metric = button.dataset.metric;
  setPressed($('#stats-metric'), button);
  if (statsView.data) {
    renderActivity(statsView.data);
    renderNotes(statsView.data);
  }
});
// Szerokość karty się zmienia (obrót telefonu, okno): wykresy rysujemy od nowa z tych samych danych.
if ('ResizeObserver' in window) {
  let lastWidth = 0;
  new ResizeObserver(([entry]) => {
    const width = Math.round(entry.contentRect.width);
    if (!statsView.data || width === lastWidth || state.view !== 'statystyki') return;
    lastWidth = width;
    cancelAnimationFrame(statsView.frame);
    statsView.frame = requestAnimationFrame(() => {
      renderFlow(statsView.data);
      renderMembers(statsView.data);
      renderActivity(statsView.data);
    });
  }).observe($('#chart-flow'));
}

// Historia wejść i wyjść: filtr, wyszukiwanie (nazwa albo ID) i „Pokaż starsze”.
function historyRow(e) {
  const u = e.user;
  const who = `<div class="who"><img src="${esc(u.avatar)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.visibility='hidden'"><div><button type="button" data-history-user="${esc(u.id)}" title="Pokaż tylko tę osobę">${esc(u.name ?? u.username ?? u.id)}</button>${u.bot ? '<span class="tag">bot</span>' : ''}<span class="note">${u.username && u.username !== u.name ? `@${esc(u.username)} · ` : ''}${esc(u.id)}</span></div></div>`;
  const kind = e.kind === 'join' ? '<span class="kind"><span class="key join"></span>Wejście</span>' : '<span class="kind"><span class="key leave"></span>Wyjście</span>';
  const details = [];
  if (e.kind === 'join') {
    if (e.inviter) details.push(`Zaprosił(a) <strong>${esc(e.inviter.name ?? e.inviter.id)}</strong>${e.code ? ` <span class="muted">(${esc(e.code)})</span>` : ''}`);
    else if (e.code) details.push(`Własny link serwera <span class="muted">(${esc(e.code)})</span>`);
    if (e.memberCount) details.push(`<span class="muted">osób na serwerze po wejściu: ${fmtNum(e.memberCount)}</span>`);
    if (e.here === true) details.push('<span class="tag">jest na serwerze</span>');
    if (e.here === false) details.push('<span class="tag">nie ma na serwerze</span>');
  } else {
    if (e.reason === 'kick') details.push('<span class="tag">wyrzucenie</span>');
    if (e.reason === 'ban') details.push('<span class="tag">ban</span>');
    if (e.joinedAt) details.push(`Na serwerze przez ${esc(formatStay(e.at - e.joinedAt))}`);
  }
  if (SOURCE_LABEL[e.source]) details.push(`<span class="note">${SOURCE_LABEL[e.source]}</span>`);
  return `<tr><td data-label="Osoba">${who}</td><td data-label="Co">${kind}</td><td data-label="Kiedy" class="nowrap">${esc(shortDate(e.at))}<span class="note">${esc(relTime(e.at))}</span></td><td data-label="Szczegóły">${details.join(' ') || '<span class="muted">-</span>'}</td></tr>`;
}

function renderMemberHistory() {
  const table = $('#history-table');
  if (!memberLog.rows.length) {
    table.innerHTML = `<tbody><tr><td class="empty">${memberLog.q || memberLog.kind ? 'Nic nie pasuje do wyszukiwania.' : 'Historia jest jeszcze pusta - bot ją właśnie wczytuje.'}</td></tr></tbody>`;
  } else {
    table.innerHTML = `<thead><tr><th>Osoba</th><th>Co</th><th>Kiedy</th><th>Szczegóły</th></tr></thead><tbody>${memberLog.rows.map(historyRow).join('')}</tbody>`;
  }
  $('#history-more').hidden = !memberLog.next;
}

async function loadMemberHistory(reset = false) {
  if (memberLog.loading) return;
  memberLog.loading = true;
  const params = new URLSearchParams({ limit: '50' });
  if (memberLog.kind) params.set('kind', memberLog.kind);
  if (memberLog.q) params.set('q', memberLog.q);
  if (!reset && memberLog.next) params.set('before', memberLog.next);
  try {
    const page = await api(`/stats/events?${params}`);
    memberLog.rows = reset ? page.events : [...memberLog.rows, ...page.events];
    memberLog.next = page.next;
    renderMemberHistory();
  } catch (error) {
    toast(error.message, 'error');
  } finally {
    memberLog.loading = false;
  }
}

$('#history-kind').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-kind]');
  if (!button) return;
  memberLog.kind = button.dataset.kind;
  setPressed($('#history-kind'), button);
  loadMemberHistory(true);
});
$('#history-search').addEventListener('input', (event) => {
  clearTimeout(memberLog.timer);
  memberLog.timer = setTimeout(() => {
    memberLog.q = event.target.value.trim();
    loadMemberHistory(true);
  }, 300);
});
$('#history-more').addEventListener('click', () => loadMemberHistory(false));
$('#history-card').addEventListener('click', async (event) => {
  const user = event.target.closest('[data-history-user]');
  if (user) {
    $('#history-search').value = user.dataset.historyUser;
    memberLog.q = user.dataset.historyUser;
    loadMemberHistory(true);
    return;
  }
  if (event.target.closest('#stats-rescan')) {
    try {
      await api('/stats/backfill', { method: 'POST' });
      toast('Bot wczyta historię od nowa przy najbliższym przebiegu (do minuty).');
      setTimeout(loadStats, 1500);
    } catch (error) {
      toast(error.message, 'error');
    }
  }
});

// ---------- Status / pulpit ----------
async function refreshStatus() {
  if (!state.config) return;
  let status;
  try {
    status = await api('/status');
  } catch {
    $('#bot-state').textContent = 'panel offline';
    $('#bot-state').className = 'state offline';
    return;
  }
  const wasReady = state.status?.ready;
  state.status = status;

  $('#bot-state').textContent = status.ready ? 'działa na Supabase' : 'wymaga konfiguracji';
  $('#bot-state').className = `state ${status.ready ? 'online' : 'offline'}`;
  if (status.bot) {
    $('#bot-name').textContent = status.bot.tag;
    const avatar = $('#bot-avatar');
    avatar.onerror = () => {
      avatar.hidden = true;
      $('#bot-logo').hidden = false;
    };
    avatar.src = status.bot.avatar;
    avatar.hidden = false;
    $('#bot-logo').hidden = true;
  }
  if (status.guild) {
    $('#guild-name').textContent = status.guild.name;
    $('#guild-members').textContent = `${status.guild.memberCount ?? "?"} członków • ID ${status.guild.id}`;
    if (status.guild.icon) {
      $('#guild-icon').src = status.guild.icon;
      $('#guild-icon').hidden = false;
    }
  } else {
    $('#guild-name').textContent = status.ready ? 'Bot nie jest na żadnym serwerze' : '-';
  }
  const lastCron = status.cron?.at;
  $('#status-text').innerHTML = status.ready ? '<span class="dot ok"></span>Działa' : '<span class="dot bad"></span>Nie działa';
  $('#status-extra').textContent = status.ready
    ? `Ostatnie zadania okresowe: ${lastCron ? relTime(lastCron) : 'jeszcze nie było'}`
    : status.error ?? 'Sprawdź sekrety w Supabase.';
  renderSetup(status);
  renderGatewayLine(status.gateway);
  renderHealth(status);

  const s = status.stats;
  const cards = [
    ['Sprawy łącznie', s.cases, '#5865f2'],
    ['Aktywne ostrzeżenia', s.activeWarns, state.config.actions.warn.color],
    ['Tymczasowe bany', s.tempBans, state.config.actions.ban.color],
    ['Bany', s.byType.ban ?? 0, state.config.actions.ban.color],
    ['Timeouty', s.byType.timeout ?? 0, state.config.actions.timeout.color],
    ['Kicki', s.byType.kick ?? 0, state.config.actions.kick.color],
  ];
  $('#stats').innerHTML = cards
    .map(([label, value, color]) => `<div class="stat" style="--accent:${esc(color)}"><b>${value}</b><span>${label}</span></div>`)
    .join('');
  $('#recent-table').innerHTML = casesTable(status.recent);

  // Bot właśnie się połączył - dociągamy kanały i role do formularzy.
  if (status.ready && (!wasReady || !state.guild.channels.length)) {
    state.guild = { ...EMPTY_GUILD, ...(await api('/guild')) };
    renderChannelSelects();
    renderRoles();
    renderGenerators();
    renderTicketTypes();
    renderTicketClips();
    renderBotWarnings();
    if (state.view === 'uprawnienia') renderPermissions();
    if (state.view === 'wiadomosci') renderMessageEditor();
  }
  if (state.view === 'embedy') renderPreview();
  renderPasswordStatus(status);
}

const gatewayOk = (gateway) => Boolean(gateway?.startedAt && !gateway.error && Date.now() - gateway.startedAt < 3 * MINUTE);

// ---------- Stan bota ----------
const STEP_NAMES = {
  setup: 'połączenie i komendy', tempBans: 'tymczasowe bany', warns: 'ostrzeżenia', reactions: 'reakcje na odpowiedzi', tempVoice: 'kanały głosowe',
  permissions: 'uprawnienia komend', autoRole: 'autorole', bump: 'przypomnienia o bumpie', reminders: 'przypomnienia', profiles: 'profile członków',
  invites: 'zaproszenia', giveaways: 'konkursy', voiceXp: 'XP za głosowe', winners: 'archiwum zwycięzców', levelHighlights: 'rankingi tygodnia i miesiąca',
  xpEvents: 'wydarzenia XP', firstPlace: 'rola za 1. miejsce', levelProfiles: 'nazwy w rankingu', levelAccents: 'wygląd profili', prune: 'sprzątanie', health: 'strażnik',
};
const MB = 1024 * 1024;
const mb = (bytes) => `${(bytes / MB).toLocaleString('pl-PL', { maximumFractionDigits: bytes < 10 * MB ? 1 : 0 })} MB`;
function healthTile(label, value, sub = '', tone = '') {
  return `<div class="health-tile ${tone}"><div class="label">${esc(label)}</div><b>${value}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
}
function renderHealth(status) {
  const h = status.health;
  $('#health-card').classList.toggle('hidden', !h);
  if (!h) return;
  $('#health-version').innerHTML = h.version
    ? `wersja <a href="https://github.com/E7Que/Entuzjasci-Hopkostki/commit/${esc(h.version)}" target="_blank" rel="noopener"><code>${esc(h.version.slice(0, 7))}</code></a>`
    : '';
  const issues = [
    ...h.problems.map((p) => `${esc(p.text)} <span class="muted">(od ${esc(relTime(p.since))})</span>`),
    ...h.steps.filter((s) => !h.problems.some((p) => p.text.includes(`„${s.name}”`))).map((s) => `Zadanie „${esc(STEP_NAMES[s.name] ?? s.name)}” zgłosiło błąd: ${esc(s.error)}`),
  ];
  $('#health-issues').innerHTML = issues.length
    ? `<div class="health-alert"><strong>Wymaga uwagi</strong><ul>${issues.map((i) => `<li>${i}</li>`).join('')}</ul></div>`
    : '<div class="health-ok"><span class="dot ok"></span>Wszystko działa - żadnych problemów w ostatnich przebiegach.</div>';

  const cronAt = status.cron?.at;
  const cronFresh = cronAt && Date.now() - cronAt < 3 * MINUTE;
  const channelName = (id) => (id ? `#${state.guild.channels.find((c) => c.id === id)?.name ?? id}` : '');
  const tiles = [
    healthTile('Zadania okresowe', cronAt ? `${relTime(cronAt)}` : 'jeszcze nie było', 'co 30 sekund (pg_cron)', cronFresh ? 'ok' : 'bad'),
    healthTile(
      'Alerty o awarii',
      h.alerts.enabled && h.alerts.channelId ? 'włączone' : 'wyłączone',
      h.alerts.enabled && h.alerts.channelId
        ? `${esc(channelName(h.alerts.channelId))} · strażnik ${h.alerts.watchdog ? 'gotowy' : `nie działa${h.alerts.watchdogError ? `: ${esc(h.alerts.watchdogError)}` : ''}`}`
        : 'włączysz w Ustawieniach',
      h.alerts.enabled && h.alerts.channelId ? (h.alerts.watchdog ? 'ok' : 'warn') : 'warn',
    ),
  ];
  if (h.db) {
    const pct = Math.min(100, (h.db.bytes / h.db.limit) * 100);
    const top = h.db.schemas.slice(0, 3).map((s) => `${esc(s.name)} ${mb(s.bytes)}`).join(' · ');
    tiles.push(`<div class="health-tile ${pct > 90 ? 'bad' : pct > 70 ? 'warn' : ''}"><div class="label">Baza danych</div><b>${mb(h.db.bytes)} <span class="muted">z ${mb(h.db.limit)}</span></b><div class="meter" role="img" aria-label="Zajęte ${Math.round(pct)}% miejsca"><span style="width:${pct.toFixed(1)}%"></span></div><small>${top}</small></div>`);
  }
  tiles.push(
    healthTile('Dziś na serwerze', `${h.today.xp.toLocaleString('pl-PL')} XP`, `${h.today.messages.toLocaleString('pl-PL')} wiadomości · ${h.today.voiceMinutes.toLocaleString('pl-PL')} min na głosowych · ${h.today.people} os.`),
    healthTile('Odwołania od kar', h.appeals ? `${h.appeals} czeka` : 'brak czekających', h.appeals ? '<a href="#sprawy">przejdź do Spraw</a>' : '', h.appeals ? 'warn' : ''),
    healthTile('Wydarzenie XP', h.event ? `×${String(h.event.multiplier).replace('.', ',')} · ${esc(h.event.name)}` : 'brak', h.event ? `koniec ${esc(relTime(Date.parse(h.event.endsAt)))}` : '<a href="#poziomy">zaplanuj w Poziomach</a>'),
  );
  $('#health-grid').innerHTML = tiles.join('');
}

function renderSetup(status) {
  const setup = status.setup ?? {};
  const cronAt = status.cron?.at;
  const items = [
    [setup.tokenConfigured, 'Token bota (DISCORD_TOKEN) ustawiony w sekretach Supabase', setup.tokenConfigured ? '' : 'Supabase → Edge Functions → Secrets → dodaj DISCORD_TOKEN.'],
    [status.ready, 'Bot widzi serwer', status.ready ? status.guild?.name : status.error],
    [
      setup.endpoint && setup.endpoint === setup.selfUrl,
      'Discord wysyła komendy do Supabase (Interactions Endpoint URL)',
      setup.endpointError ? `Błąd: ${setup.endpointError}` : setup.selfUrl,
    ],
    [Boolean(setup.commandsRegisteredAt), 'Komendy slash zarejestrowane', setup.commandsRegisteredAt ? `ostatnio ${relTime(setup.commandsRegisteredAt)}` : 'zrobi się samo w ciągu minuty'],
    [cronAt && Date.now() - cronAt < 3 * MINUTE, 'Zadania okresowe (pg_cron co 30 s)', cronAt ? `ostatnio ${relTime(cronAt)}` : 'jeszcze nie uruchomione'],
    [
      gatewayOk(status.gateway),
      'Status „online” i opisy (gateway co minutę)',
      status.gateway?.error ?? (status.gateway?.startedAt ? `ostatnia sesja ${relTime(status.gateway.startedAt)}${status.gateway.mode === 'resume' ? ' (wznowiona)' : ''}` : 'uruchomi się w ciągu minuty'),
    ],
  ];
  $('#setup-list').innerHTML = items
    .map(([done, label, hint]) => `<li><span class="dot ${done ? 'ok' : 'wait'}"></span><div>${esc(label)}${hint ? `<small>${esc(hint)}</small>` : ''}</div></li>`)
    .join('');
}

$('#alerts-test').addEventListener('click', async () => {
  if (isDirty()) return toast('Najpierw zapisz zmiany (przycisk na dole ekranu).', 'error');
  $('#alerts-test').disabled = true;
  try {
    const result = await api('/alerts/test', { method: 'POST' });
    toast(result.watchdog ? 'Wysłano 2 testy: od bota i od strażnika' : `Test od bota wysłany, strażnik nie działa: ${result.error}`, result.watchdog ? undefined : 'error');
  } catch (error) {
    toast(error.message, 'error');
  }
  $('#alerts-test').disabled = false;
});

$('#setup-run').addEventListener('click', async () => {
  $('#setup-run').disabled = true;
  try {
    await api('/setup', { method: 'POST' });
    toast('Komendy zarejestrowane');
  } catch (error) {
    toast(error.message, 'error');
  }
  $('#setup-run').disabled = false;
  refreshStatus();
});

function caseBadge(entry) {
  const color = state.config.actions[entry.type]?.color ?? '#99aab5';
  const label = entry.type === 'ban' && entry.duration ? 'Tempban' : CASE_LABELS[entry.type] ?? entry.type;
  return `<span class="badge" style="background:${esc(color)}">${esc(label)}</span>`;
}

function casesTable(items) {
  if (!items.length) return '<tr><td class="empty">Brak spraw.</td></tr>';
  const rows = items
    .map((c) => {
      const duration = c.duration ? formatDuration(c.duration.amount, c.duration.unit) : c.type === 'ban' ? 'perm.' : '-';
      const expiry = c.expiresAt ? `<span class="note">do ${esc(shortDate(c.expiresAt))}</span>` : '';
      return `<tr>
        <td><strong>#${c.id}</strong></td>
        <td>${caseBadge(c)}${c.appealStatus ? `<span class="note">odwołanie: ${APPEAL_STATUS[c.appealStatus]?.[0] ?? esc(c.appealStatus)}</span>` : ''}</td>
        <td>${esc(c.userTag)}<span class="note">${esc(c.userId)}</span></td>
        <td>${esc(c.moderatorTag)}${c.auto ? ' (auto)' : ''}</td>
        <td class="reason">${esc(c.reason)}${c.note ? `<span class="note">Notatka: ${esc(c.note)}</span>` : ''}</td>
        <td>${duration}${expiry}</td>
        <td>${esc(shortDate(c.createdAt))}</td>
      </tr>`;
    })
    .join('');
  return `<thead><tr><th>#</th><th>Typ</th><th>Użytkownik</th><th>Moderator</th><th>Powód</th><th>Czas</th><th>Data</th></tr></thead><tbody>${rows}</tbody>`;
}

// ---------- Formularze konfiguracji ----------
function renderConfigUi() {
  renderSiteLook();
  renderChannelSelects();
  renderRoles();
  renderRules();
  renderActivities();
  renderPermissions();
  renderGenerators();
  renderTicketTypes();
  renderTicketClips();
  renderLogEvents();
  renderChannelPickers();
  renderBotWarnings();
  renderEmbedTabs();
  renderRoleSelects();
  renderLevels();
  renderContests();
  renderServerInfo();
  fillInputs();
  renderEmojiButtons();
  renderBumpPreview();
  $$('[data-insert-into]').forEach((box) => {
    const vars = VAR_SETS[box.dataset.vars] ?? MEMBER_VARS;
    box.innerHTML = vars.map((v) => `<button type="button" class="chip" data-insert="${esc(v)}">${esc(v.startsWith('</') ? '/bump (klikalne)' : v)}</button>`).join('');
  });
  $('#presence-chips').innerHTML = PRESENCE_PLACEHOLDERS.map((p) => `<button type="button" class="chip" data-presence-placeholder="${p}">${p}</button>`).join('');
  $('#placeholder-chips').innerHTML = PLACEHOLDERS.map((p) => `<button type="button" class="chip" data-placeholder="${p}">${p}</button>`).join('');
  markDirty();
}

function fillInputs() {
  $$('[data-path]').forEach((el) => {
    const value = getPath(state.draft, el.dataset.path);
    if (el.type === 'checkbox') el.checked = Boolean(value);
    else if ('lines' in el.dataset) el.value = Array.isArray(value) ? value.join('\n') : '';
    if (el.id === 'automod-words') renderWordsCount();
    else el.value = value ?? '';
  });
  $$('input[type=color][data-color-for]').forEach((picker) => {
    const value = getPath(state.draft, picker.dataset.colorFor);
    if (/^#[0-9a-f]{6}$/i.test(value ?? '')) picker.value = value;
  });
  const dashboardColor = state.draft.tempVoice?.dashboard?.color;
  if (/^#[0-9a-f]{6}$/i.test(dashboardColor ?? '')) $('#dashboard-color-picker').value = dashboardColor;
  fillEmbedFields();
}

function readValue(el) {
  if (el.type === 'checkbox') return el.checked;
  // Lista w polu tekstowym: jedna pozycja w linii.
  // data-split: lista może być też po przecinkach (np. wklejona z AutoModa Discorda).
  if ('lines' in el.dataset) return el.value.split('split' in el.dataset ? /[\n\r,;]+/ : '\n').map((line) => line.trim()).filter(Boolean);
  if ('number' in el.dataset) return Number(el.value);
  if (el.type === 'number') return Math.max(0, Math.floor(Number(el.value) || 0));
  return el.value;
}

function onFieldChange(event) {
  const el = event.target;
  if (el.dataset.path) {
    setPath(state.draft, el.dataset.path, readValue(el));
    markDirty();
    if (el.dataset.path.startsWith('levels.formula')) renderLevelsFormula();
    if (el.dataset.path.startsWith('serverInfo.')) {
      renderServerInfoPreview();
      if (el.dataset.path === 'serverInfo.channelId') renderServerInfoPosted();
    }
    if (el.dataset.path.startsWith('warns') || el.dataset.path === 'dmShowModerator' || el.dataset.path === 'appealText' || el.dataset.path === 'mentionTarget') {
      renderPreview();
    }
  } else if (el.dataset.embedField) {
    const field = el.dataset.embedField;
    state.draft.actions[state.embedAction][field] = el.value;
    if (field === 'color' && /^#[0-9a-f]{6}$/i.test(el.value)) $('#embed-color-picker').value = el.value;
    renderEmbedTabs();
    renderPreview();
    markDirty();
  }
}
document.addEventListener('input', onFieldChange);
document.addEventListener('change', onFieldChange);

function renderChannelSelects() {
  $$('[data-channel-select]').forEach((select) => {
    const current = getPath(state.draft, select.dataset.path) ?? '';
    const kind = select.dataset.channelSelect;
    const list = kind === 'category' || kind === 'archiveCategory' ? state.guild.categories : state.guild.channels;
    const emptyLabel =
      {
        none: '- wyłączone -',
        category: 'Bez kategorii',
        archiveCategory: 'Zostaje w tej samej kategorii',
        pick: '- wybierz kanał -',
        inherit: 'Jak kanał domyślny',
        bump: 'Kanał, na którym ktoś użył /bump',
        modlog: 'Jak kanał logów moderacji',
        levelup: 'Jak kanał awansów',
      }[kind] ?? 'Kanał, na którym użyto komendy';
    let html = `<option value="">${emptyLabel}</option>`;
    html += list
      .map((c) => `<option value="${c.id}">${kind === 'category' ? '' : '#'}${esc(c.name)}${c.category ? ` · ${esc(c.category)}` : ''}</option>`)
      .join('');
    if (current && !list.some((c) => c.id === current)) {
      html += `<option value="${esc(current)}">(nieznany kanał ${esc(current)})</option>`;
    }
    select.innerHTML = html;
    select.value = current;
  });
}

function renderRoles() {
  renderPickers();
}

// ---------- Wybór ról jako „chipy” (+ Dodaj rolę / ×) ----------
// Klucz listy: "perm:<komenda>" (kto może użyć komendy) albo "cfg:<ścieżka w konfiguracji>".
const EVERYONE = 'everyone';

function pickerList(key) {
  if (key.startsWith('perm:')) return state.draft.commandPermissions?.[key.slice(5)] ?? [];
  return getPath(state.draft, key.slice(4)) ?? [];
}

function setPickerList(key, list) {
  if (key.startsWith('perm:')) {
    state.draft.commandPermissions = { ...(state.draft.commandPermissions ?? {}), [key.slice(5)]: list };
    renderPermissionMatrix();
  } else {
    setPath(state.draft, key.slice(4), list);
  }
  renderBotWarnings();
  markDirty();
}

function roleLabel(id) {
  if (id === EVERYONE) return { name: 'Wszyscy (@everyone)', color: '#99aab5' };
  const role = roleById(id);
  return { name: role?.name ?? 'usunięta rola', color: role && role.color !== '#000000' ? role.color : '#99aab5' };
}

function rolePicker(key, { everyone = false, assignable = false } = {}) {
  const list = pickerList(key);
  const chips = list
    .map((id) => {
      const { name, color } = roleLabel(id);
      return `<span class="role-chip"><span class="role-dot" style="background:${esc(color)}"></span>${esc(name)}<button type="button" data-chip-remove="${esc(id)}" title="Usuń">×</button></span>`;
    })
    .join('');
  const options = [
    ...(everyone && !list.includes(EVERYONE) ? [`<option value="${EVERYONE}">Wszyscy (@everyone)</option>`] : []),
    ...state.guild.roles.filter((r) => !list.includes(r.id) && (!assignable || r.assignable)).map((r) => `<option value="${r.id}">${esc(r.name)}</option>`),
  ];
  const add = options.length
    ? `<select class="chip-add" data-chip-add aria-label="Dodaj rolę"><option value="">+ Dodaj rolę</option>${options.join('')}</select>`
    : '';
  const empty = list.length ? '' : `<span class="muted small">${key.startsWith('perm:') ? 'tylko właściciel serwera' : 'brak'}</span>`;
  return `<div class="role-picker" data-picker="${esc(key)}" data-everyone="${everyone}" data-assignable="${assignable}">${chips}${empty}${add}</div>`;
}

function refreshPicker(box) {
  box.outerHTML = rolePicker(box.dataset.picker, { everyone: box.dataset.everyone === 'true', assignable: box.dataset.assignable === 'true' });
}

// Miejsca w HTML: <div data-picker-slot="cfg:ścieżka" [data-assignable] [data-everyone]></div>
function renderPickers() {
  $$('[data-picker-slot]').forEach((slot) => {
    slot.innerHTML = rolePicker(slot.dataset.pickerSlot, { everyone: 'everyone' in slot.dataset, assignable: 'assignable' in slot.dataset });
  });
}

document.addEventListener('change', (event) => {
  const select = event.target.closest('[data-chip-add]');
  if (!select?.value) return;
  const box = select.closest('[data-picker]');
  setPickerList(box.dataset.picker, [...pickerList(box.dataset.picker), select.value]);
  refreshPicker(box);
});
document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-chip-remove]');
  if (!button) return;
  const box = button.closest('[data-picker]');
  setPickerList(box.dataset.picker, pickerList(box.dataset.picker).filter((id) => id !== button.dataset.chipRemove));
  refreshPicker(box);
});

// ---------- Uprawnienia komend w samym Discordzie (Integracje) ----------
// Discord ma własne nadpisania komend bota (Ustawienia serwera → Integracje → bot): dla całej aplikacji i dla
// pojedynczych komend, dla ról, osób i kanałów. Bot może je tylko odczytać - pokazujemy je razem z tym, co
// blokują wbrew zapisanym listom ról (zakładka Uprawnienia), i z instrukcją, jak je usunąć w Discordzie.
async function loadDiscordCommandPerms({ fresh = false } = {}) {
  const button = $('#discord-perms-refresh');
  button.disabled = true;
  try {
    state.discordPerms = await api(`/commands/discord${fresh ? '?fresh=1' : ''}`);
  } catch (error) {
    state.discordPerms = { failed: true, error: error.message };
  } finally {
    button.disabled = false;
  }
  renderDiscordCommandPerms();
}
$('#discord-perms-refresh').addEventListener('click', () => loadDiscordCommandPerms({ fresh: true }));

function discordPermChip(entry) {
  return `<span class="role-chip static" title="${entry.allow ? 'Discord zezwala' : 'Discord blokuje'}"><span class="role-dot" style="background:${entry.allow ? 'var(--green)' : 'var(--red)'}"></span>${uiIcon(entry.allow ? 'check' : 'x')}${esc(entry.name)}</span>`;
}

function discordPermsHelp(botName) {
  return `<details class="role-perm dperm-help">
    <summary>Jak usunąć nadpisanie w Discordzie</summary>
    <ol class="small">
      <li>Otwórz <b>Ustawienia serwera → Integracje</b> i przy ${botName ? `<b>${esc(botName)}</b>` : 'bocie'} kliknij <b>Zarządzaj</b>.</li>
      <li>Na górze są ustawienia <b>całej aplikacji</b> (dla wszystkich komend): „Role i członkowie” oraz „Kanały”. Żeby niczego nie blokować, przy <b>@everyone</b> i <b>Wszystkie kanały</b> ma być zielony ptaszek, bez blokad pojedynczych ról i kanałów.</li>
      <li>Niżej jest lista komend. Komenda z własnymi nadpisaniami jest oznaczona jako niezsynchronizowana („Not Synced”) - kliknij ją (np. /powiedz) i usuń wpisy ról i kanałów albo przy <b>Wszystkie kanały</b> zaznacz zielony ptaszek. Możesz też przywrócić jej ustawienia domyślne (takie jak dla całej aplikacji).</li>
      <li>Zapisz zmiany w Discordzie i kliknij tutaj <b>Sprawdź ponownie</b>.</li>
    </ol>
    <p class="muted small">Blokady ról i osób nie dotyczą właściciela serwera ani ról z uprawnieniem Administrator - ograniczenia kanałów dotyczą wszystkich. Bot nie zmieni tych ustawień sam: Discord pozwala na to tylko osobie z uprawnieniami Zarządzanie serwerem i Zarządzanie rolami. Kto blokuje? Gdy komendy nie ma na liście po wpisaniu „/”, blokuje ją Discord; gdy jest, a bot odpowiada „Nie masz uprawnień do tej komendy.”, decyduje lista bota poniżej.</p>
  </details>`;
}

function renderDiscordCommandPerms() {
  const box = $('#discord-perms');
  const data = state.discordPerms;
  if (!data) {
    box.innerHTML = '<span class="muted small">Sprawdzam ustawienia w Discordzie…</span>';
    return;
  }
  if (data.failed || !data.readable) {
    box.innerHTML = `<div class="banner warn">Nie udało się sprawdzić ustawień w Discordzie${data.error ? `: ${esc(data.error)}` : '.'}</div>`;
    return;
  }
  const time = new Date(data.checkedAt).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
  const checked = `<p class="muted small">Sprawdzono o ${esc(time)}, porównując z zapisanymi listami (niezapisane zmiany nie są brane pod uwagę).</p>`;
  const blocks = channelBlocksHtml(data.channelBlocks ?? []);
  if (!data.overrides.length) {
    box.innerHTML = `<div class="health-ok"><span class="dot ok"></span>Brak nadpisań w Integracjach Discorda.</div>${blocks}${checked}`;
    return;
  }
  const conflicts = data.conflicts.length
    ? `<div class="health-alert"><strong>Discord blokuje to, na co pozwalają listy bota</strong><ul>${data.conflicts
        .map((c) => `<li>${uiIcon(c.level === 'error' ? 'prohibit' : 'warning')}${esc(c.text)}<small class="note">Jak naprawić: ${esc(c.fix)}</small></li>`)
        .join('')}</ul></div>`
    : '<div class="health-ok"><span class="dot ok"></span>Nadpisania w Discordzie nie kłócą się z listami bota - decydują listy poniżej.</div>';
  const scopeNote = { app: 'dotyczy wszystkich komend bez własnych nadpisań', command: 'nadpisania tylko tej komendy', unknown: 'komenda spoza listy bota' };
  const row = (label, entries) => (entries.length ? `<div class="dperm-row"><span class="muted small">${label}:</span>${entries.map(discordPermChip).join('')}</div>` : '');
  const overrides = data.overrides
    .map(
      (o) => `<div class="perm-command">
        <div class="perm-command-head">${o.scope === 'command' ? `<code>${esc(o.label)}</code>` : `<strong>${esc(o.label)}</strong>`}<span class="muted small">${scopeNote[o.scope] ?? ''}</span></div>
        ${row('Role i osoby', o.entries.filter((e) => e.type !== 'channel'))}
        ${row('Kanały', o.entries.filter((e) => e.type === 'channel'))}
      </div>`,
    )
    .join('');
  box.innerHTML = `${conflicts}<h4>Nadpisania ustawione w Discordzie</h4>${overrides}${discordPermsHelp(data.botName)}${blocks}${checked}`;
}

// Uprawnienie kanału „Używanie komend aplikacji”: bez niego Discord nie pozwoli użyć żadnej komendy na kanale,
// niezależnie od list bota. Administrator je omija. Pokazujemy role z list komend, które widzą kanał, a nie mogą
// tam używać komend (liczone dla samej roli - osoba z kilkoma rolami może mieć więcej).
function channelBlocksHtml(blocks) {
  const limited = blocks.filter((b) => !b.admin && b.blocked.length);
  if (!blocks.length) return '';
  if (!limited.length) return '<div class="health-ok"><span class="dot ok"></span>Wszystkie role z list mogą używać komend na każdym kanale, który widzą.</div>';
  const names = (list) => list.slice(0, 12).map((c) => `#${esc(c.name)}`).join(', ') + (list.length > 12 ? ` i ${list.length - 12} innych` : '');
  return `<div class="health-alert"><strong>Kanały, na których role nie mogą używać komend</strong>
    <p class="small">Discord wymaga uprawnienia kanału <b>„Używanie komend aplikacji”</b>. Gdy nie ma go rola (albo @everyone na kanale ma je zablokowane, a rola nie ma zgody), komendy bota działają tylko tam, gdzie je dodano - tak jak /powiedz tylko na kanale moderacji. Administrator i właściciel serwera to omijają, dlatego im działa wszędzie.</p>
    <ul>${limited
      .map((b) => `<li><b>${esc(b.name)}</b> - bez komend na ${b.blocked.length} z ${b.visible} widocznych kanałów: ${names(b.blocked)}</li>`)
      .join('')}</ul>
    <small class="note">Jak naprawić: w Discordzie otwórz ustawienia kategorii albo kanału → Uprawnienia → wybierz rolę (np. | Moderator) → „Używanie komend aplikacji” ustaw na zielony ptaszek. Najprościej zrobić to raz na całej kategorii.</small></div>`;
}

// ---------- Uprawnienia komend ----------
// Ta sama logika co po stronie bota (moderation.js/roleHasAccess) - liczona tu dla podglądu na żywo.
// Lista komendy obowiązuje każdą rolę, także z Administratorem. Właściciela serwera (osoba, nie rola)
// w tabeli nie ma - on ma dostęp zawsze.
const ADMINISTRATOR_BIT = 8n;
function hasBit(bitsStr, bit) {
  const bits = BigInt(bitsStr || 0);
  return (bits & bit) === bit;
}
function roleCanUse(role, cmd, config) {
  const list = config.commandPermissions?.[cmd.name];
  if (Array.isArray(list)) return list.includes(EVERYONE) || list.includes(role.id);
  // Komenda bez listy (stara konfiguracja): uprawnienie Discorda albo rola moderatora, jak has() w bocie -
  // Administrator ma każde uprawnienie.
  if (!cmd.permission) return true;
  const bit = BigInt(cmd.permission);
  return hasBit(role.permissions, ADMINISTRATOR_BIT) || hasBit(role.permissions, bit) || config.modRoleIds.includes(role.id);
}

function renderPermissions() {
  if (!state.commandMeta) return;
  $('#permission-commands').innerHTML = state.commandMeta
    .map(
      (cmd) => `<div class="perm-command">
        <div class="perm-command-head"><code>/${esc(cmd.name)}</code><span class="muted small">${esc(cmd.description)}</span></div>
        ${rolePicker(`perm:${cmd.name}`, { everyone: true })}
        <div class="muted small">Uprawnienie Discorda do tej komendy: ${esc(cmd.permissionLabel)}</div>
      </div>`,
    )
    .join('');
  $('#perm-bulk-role').innerHTML =
    '<option value="">- wybierz rolę -</option>' + state.guild.roles.map((r) => `<option value="${r.id}">${esc(r.name)}</option>`).join('');
  renderPermissionMatrix();
}

function bulkRoleChange(add) {
  const roleId = $('#perm-bulk-role').value;
  if (!roleId) return toast('Wybierz rolę.', 'error');
  const onlyMod = $('#perm-bulk-scope').value === 'mod';
  for (const cmd of state.commandMeta) {
    if (add && onlyMod && !cmd.permission) continue;
    const list = pickerList(`perm:${cmd.name}`);
    state.draft.commandPermissions[cmd.name] = add ? [...new Set([...list, roleId])] : list.filter((id) => id !== roleId);
  }
  markDirty();
  renderPermissions();
}
$('#perm-bulk-add').addEventListener('click', () => bulkRoleChange(true));
$('#perm-bulk-remove').addEventListener('click', () => bulkRoleChange(false));
$('#perm-reset').addEventListener('click', async () => {
  if (!confirm('Ustawić listy ról wszystkich komend od nowa według obecnych uprawnień Discorda?')) return;
  try {
    const { config } = await api('/permissions/defaults', { method: 'POST', body: JSON.stringify({ reset: true }) });
    state.config.commandPermissions = config.commandPermissions;
    state.draft.commandPermissions = clone(config.commandPermissions);
    renderPermissions();
    markDirty();
    toast('Listy ról ustawione od nowa');
  } catch (error) {
    toast(error.message, 'error');
  }
});

function renderPermissionMatrix() {
  const roles = state.guild.roles;
  const cmds = state.commandMeta;
  if (!roles?.length || !cmds?.length) {
    $('#permission-matrix').innerHTML = '<tr><td class="empty">Bot nie jest jeszcze połączony z serwerem - role pojawią się tutaj automatycznie.</td></tr>';
    return;
  }
  const head = `<thead><tr><th>Rola</th>${cmds.map((c) => `<th title="${esc(c.description)}">/${esc(c.name)}</th>`).join('')}</tr></thead>`;
  const body = roles
    .map((r) => {
      const cells = cmds.map((c) => `<td class="perm-cell">${roleCanUse(r, c, state.draft) ? '<span class="yes">tak</span>' : '<span class="no">-</span>'}</td>`).join('');
      return `<tr><td><span class="role-dot" style="background:${esc(r.color === '#000000' ? '#99aab5' : r.color)}"></span>${esc(r.name)}</td>${cells}</tr>`;
    })
    .join('');
  $('#permission-matrix').innerHTML = head + `<tbody>${body}</tbody>`;
}

// ---------- Progi automatycznych kar ----------
const optionList = (map, selected) =>
  Object.entries(map).map(([value, label]) => `<option value="${value}" ${value === selected ? 'selected' : ''}>${label}</option>`).join('');

function renderRules() {
  const rules = state.draft.escalation.rules;
  const body = rules
    .map((rule, i) => {
      const noTime = rule.action === 'alert' || rule.action === 'kick';
      return `<tr data-rule="${i}">
        <td><input type="number" min="1" value="${rule.points}" data-rule-field="points" aria-label="Próg punktów"></td>
        <td><select data-rule-field="action" aria-label="Akcja">${optionList(RULE_ACTIONS, rule.action)}</select></td>
        <td><input type="number" min="0" value="${rule.amount}" data-rule-field="amount" aria-label="Czas" ${noTime ? 'disabled' : ''}></td>
        <td><select data-rule-field="unit" aria-label="Jednostka" ${noTime ? 'disabled' : ''}>${optionList(UNIT_LABELS, rule.unit)}</select></td>
        <td><button type="button" class="btn ghost small" data-rule-del>Usuń</button></td>
      </tr>`;
    })
    .join('');
  $('#rules-table').innerHTML = `<thead><tr><th>Próg (pkt)</th><th>Akcja</th><th>Czas</th><th>Jednostka</th><th></th></tr></thead>
    <tbody>${body || '<tr><td colspan="5" class="empty">Brak progów</td></tr>'}</tbody>
    <tfoot><tr><td colspan="5" class="muted small">Czas 0 przy banie = ban permanentny. Timeout: maks. 28 dni (0 = 28 dni).</td></tr></tfoot>`;
}

function onRuleChange(event) {
  const row = event.target.closest('[data-rule]');
  const field = event.target.dataset.ruleField;
  if (!row || !field) return;
  event.stopPropagation();
  const rule = state.draft.escalation.rules[Number(row.dataset.rule)];
  rule[field] = field === 'points' || field === 'amount' ? Math.max(0, Math.floor(Number(event.target.value) || 0)) : event.target.value;
  if (field === 'action') renderRules();
  markDirty();
}
$('#rules-table').addEventListener('input', onRuleChange);
$('#rules-table').addEventListener('change', onRuleChange);
$('#rules-table').addEventListener('click', (event) => {
  const row = event.target.closest('[data-rule-del]') && event.target.closest('[data-rule]');
  if (!row) return;
  state.draft.escalation.rules.splice(Number(row.dataset.rule), 1);
  renderRules();
  markDirty();
});
$('#add-rule').addEventListener('click', () => {
  const last = state.draft.escalation.rules.at(-1);
  state.draft.escalation.rules.push({ points: (last?.points ?? 0) + 5, action: 'timeout', amount: 1, unit: 'h' });
  renderRules();
  markDirty();
});

// ---------- Status bota (opisy) ----------
function renderActivities() {
  const list = state.draft.presence.activities;
  const body = list
    .map(
      (a, i) => `<tr data-activity="${i}">
        <td><select data-activity-field="type" aria-label="Rodzaj">${optionList(ACTIVITY_LABELS, a.type)}</select></td>
        <td class="grow"><input type="text" maxlength="128" value="${esc(a.text)}" data-activity-field="text" aria-label="Tekst opisu"></td>
        <td><button type="button" class="btn ghost small" data-activity-del>Usuń</button></td>
      </tr>`,
    )
    .join('');
  $('#activities-table').innerHTML = `<thead><tr><th>Rodzaj</th><th>Tekst</th><th></th></tr></thead>
    <tbody>${body || '<tr><td colspan="3" class="empty">Brak opisów - bot będzie tylko „online”.</td></tr>'}</tbody>`;
  $('#add-activity').disabled = list.length >= 10;
}

function onActivityChange(event) {
  const row = event.target.closest('[data-activity]');
  const field = event.target.dataset.activityField;
  if (!row || !field) return;
  event.stopPropagation();
  state.draft.presence.activities[Number(row.dataset.activity)][field] = event.target.value;
  state.lastActivityInput = field === 'text' ? event.target : state.lastActivityInput;
  markDirty();
}
$('#activities-table').addEventListener('input', onActivityChange);
$('#activities-table').addEventListener('change', onActivityChange);
$('#activities-table').addEventListener('focusin', (event) => {
  if (event.target.dataset.activityField === 'text') state.lastActivityInput = event.target;
});
$('#activities-table').addEventListener('click', (event) => {
  const row = event.target.closest('[data-activity-del]') && event.target.closest('[data-activity]');
  if (!row) return;
  state.draft.presence.activities.splice(Number(row.dataset.activity), 1);
  state.lastActivityInput = null;
  renderActivities();
  markDirty();
});
$('#add-activity').addEventListener('click', () => {
  state.draft.presence.activities.push({ type: 'custom', text: '' });
  renderActivities();
  markDirty();
  const inputs = $$('#activities-table [data-activity-field="text"]');
  inputs.at(-1)?.focus();
});
$('#presence-chips').addEventListener('click', (event) => {
  const text = event.target.closest('[data-presence-placeholder]')?.dataset.presencePlaceholder;
  const field = state.lastActivityInput?.isConnected ? state.lastActivityInput : $$('#activities-table [data-activity-field="text"]').at(-1);
  if (!text || !field) return;
  const start = field.selectionStart ?? field.value.length;
  const end = field.selectionEnd ?? field.value.length;
  field.value = (field.value.slice(0, start) + text + field.value.slice(end)).slice(0, 128);
  field.focus();
  field.setSelectionRange(start + text.length, start + text.length);
  field.dispatchEvent(new Event('input', { bubbles: true }));
});

// ---------- Hasło panelu ----------
function renderPasswordStatus(status) {
  const text = $('#password-status');
  const form = $('#password-form');
  if (!text || !form) return;
  text.textContent = 'Po zmianie poprzednie hasło przestaje działać (także to z sekretu PANEL_PASSWORD w Supabase).';
  form.classList.remove('hidden');
}

$('#password-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const next = $('#password-new').value;
  const repeat = $('#password-repeat').value;
  if (next !== repeat) return toast('Hasła nie są takie same.', 'error');
  $('#password-submit').disabled = true;
  try {
    await api('/password', { method: 'POST', body: JSON.stringify({ next }) });
    setPanelPassword(next);
    $('#password-new').value = '';
    $('#password-repeat').value = '';
    toast('Hasło panelu zmienione');
  } catch (error) {
    toast(error.message, 'error');
  } finally {
    $('#password-submit').disabled = false;
  }
});

function renderGatewayLine(gateway) {
  const line = $('#gateway-line');
  if (!line) return;
  if (!gateway?.startedAt) {
    line.textContent = 'gateway: jeszcze nie połączony';
    return;
  }
  const fresh = Date.now() - (gateway.endedAt ?? gateway.startedAt) < 3 * MINUTE;
  const current = gateway.activity ? ` • „${gateway.activity}”` : '';
  line.innerHTML = gateway.error
    ? `<span class="dot bad"></span>${esc(gateway.error)}`
    : `<span class="dot ${fresh ? 'ok' : 'wait'}"></span>gateway ${relTime(gateway.endedAt ?? gateway.startedAt)}${esc(current)}`;
}

// ---------- Kanały głosowe na żądanie ----------
function renderBotWarnings() {
  const bot = state.guild.bot;
  const set = (el, parts) => {
    const html = parts.filter(Boolean).join('<br>');
    el.classList.toggle('hidden', !html);
    el.innerHTML = html;
  };
  const missing = (list, what) =>
    list?.length ? `<strong>Bot nie ma uprawnień: ${list.map(esc).join(', ')}.</strong> Nadaj je roli bota (Ustawienia serwera → Role), inaczej ${what} nie zadziała.` : '';
  const intent = (name, portalName) =>
    `<strong>Potrzebna intencja „${name}”.</strong> Bot włącza ją sam po zapisaniu ustawień${
      bot?.intentsError ? ` - tym razem się nie udało (${esc(bot.intentsError)}). Włącz ją ręcznie: Discord Developer Portal → Bot → Privileged Gateway Intents → ${portalName}.` : '.'
    }`;
  const m = state.draft?.members;
  const logs = state.draft?.logs;
  const logOn = (event) => Boolean(logs?.enabled && logs.events[event] && (logs[`${logGroupOf(event)}ChannelId`] || logs.channelId));
  const joinLogs = logOn('memberJoin') || logOn('memberLeave') || logOn('memberAvatar') || logOn('memberNick');
  const messageLogs = logOn('messageDelete') || logOn('messageEdit') || logOn('messageBulk');
  const membersOn = m && (m.autoRole.enabled || m.welcome.enabled || m.goodbye.enabled || joinLogs);
  const bump = state.draft?.bump;
  set($('#logs-warning'), [
    logs?.enabled ? missing(bot?.missingLogs, 'część logów') : '',
    logs?.enabled && !logs.channelId && !Object.keys(LOG_EVENT_GROUPS).some((g) => logs[`${g}ChannelId`]) ? '<strong>Wybierz kanał logów</strong> - bez kanału nic nie będzie zapisywane.' : '',
    messageLogs && bot && !bot.contentIntent ? intent('Message Content', 'Message Content Intent') + ' Bez niej logi wiadomości nie pokażą treści.' : '',
    joinLogs && bot && !bot.membersIntent ? intent('Server Members', 'Server Members Intent') : '',
  ]);
  if (logOn('memberJoin') && logs?.events.memberInvite && bot?.missingInvites?.length) {
    const warnings = $('#logs-warning');
    warnings.innerHTML = [warnings.innerHTML, `<strong>Bot nie ma uprawnienia „${esc(bot.missingInvites[0])}”</strong> - bez niego nie zobaczy zaproszeń i nie ustali, kto kogo zaprosił.`].filter(Boolean).join('<br>');
    warnings.classList.remove('hidden');
  }
  const alert = logs?.newAccount;
  $('#new-account-roles')?.classList.toggle('hidden', alert?.mention !== 'roles');
  if (logOn('memberJoin') && alert?.ping) {
    const warnings = $('#logs-warning');
    const extra = alert.mention === 'roles' && !alert.roleIds.length
      ? '<strong>Wybierz role do oznaczenia</strong> przy nowych kontach.'
      : alert.mention !== 'roles' && bot?.missingPing?.length
        ? `<strong>Bot nie ma uprawnienia „${esc(bot.missingPing[0])}”</strong> - bez niego ${alert.mention === 'everyone' ? '@everyone' : '@here'} nikogo nie powiadomi.`
        : '';
    if (extra) {
      warnings.innerHTML = [warnings.innerHTML, extra].filter(Boolean).join('<br>');
      warnings.classList.remove('hidden');
    }
  }
  set($('#bump-warning'), [
    bump?.enabled ? missing(bot?.missingBump, 'przypominajka') : '',
    bump?.enabled && bot && !bot.contentIntent ? intent('Message Content', 'Message Content Intent') + ' Bez niej bot nie odróżni udanego bumpa od „poczekaj jeszcze X minut”.' : '',
  ]);
  set($('#community-warning'), [missing(bot?.missingCommunity, 'część komend (reakcje, wątki, ankiety, emoji)')]);
  set($('#voice-warning'), [missing(bot?.missingVoice, 'tworzenie kanałów głosowych')]);
  set($('#roles-warning'), [missing(bot?.missingRoles, 'rozdawanie ról')]);
  set($('#members-warning'), [
    m?.autoRole.enabled ? missing(bot?.missingRoles, 'dawanie ról') : '',
    membersOn && bot && !bot.membersIntent ? intent('Server Members', 'Server Members Intent') : '',
  ]);
  set($('#tickets-warning'), [
    missing(bot?.missingTickets, 'tworzenie ticketów'),
    state.draft?.tickets.enabled && bot && !bot.contentIntent ? intent('Message Content', 'Message Content Intent') + ' Bez niej zapis rozmowy w tickecie będzie pusty.' : '',
  ]);
}

function channelOptions(list, selected, emptyLabel, prefix = '') {
  let html = `<option value="">${esc(emptyLabel)}</option>`;
  html += list
    .map((c) => `<option value="${c.id}" ${c.id === selected ? 'selected' : ''}>${prefix}${esc(c.name)}${c.category ? ` · ${esc(c.category)}` : ''}</option>`)
    .join('');
  if (selected && !list.some((c) => c.id === selected)) html += `<option value="${esc(selected)}" selected>(nieznany kanał ${esc(selected)})</option>`;
  return html;
}

function renderGenerators() {
  const list = state.draft.tempVoice.generators;
  const body = list
    .map(
      (g, i) => `<tr data-gen="${i}">
        <td><select data-gen-field="hubId" aria-label="Kanał do dołączenia">${channelOptions(state.guild.voiceChannels, g.hubId, '- wybierz kanał -')}</select></td>
        <td><select data-gen-field="categoryId" aria-label="Kategoria">${channelOptions(state.guild.categories, g.categoryId, 'Ta sama co kanał do dołączenia')}</select></td>
        <td class="grow"><input type="text" maxlength="90" value="${esc(g.name)}" data-gen-field="name" aria-label="Nazwa nowego kanału"></td>
        <td><input type="number" min="0" max="99" value="${g.limit}" data-gen-field="limit" aria-label="Limit osób"></td>
        <td><label class="toggle small"><input type="checkbox" data-gen-field="private" ${g.private ? 'checked' : ''}><span></span>Prywatny</label></td>
        <td><button type="button" class="btn ghost small" data-gen-del>Usuń</button></td>
      </tr>`,
    )
    .join('');
  $('#generators-table').innerHTML = `<thead><tr><th>Kanał do dołączenia</th><th>Kategoria nowych kanałów</th><th>Nazwa nowego kanału</th><th>Limit</th><th>Na start</th><th></th></tr></thead>
    <tbody>${body || '<tr><td colspan="6" class="empty">Dodaj kanał, na który trzeba wejść, żeby dostać własny kanał.</td></tr>'}</tbody>`;
  $('#add-generator').disabled = list.length >= 10;
}

function onGeneratorChange(event) {
  const row = event.target.closest('[data-gen]');
  const field = event.target.dataset.genField;
  if (!row || !field) return;
  event.stopPropagation();
  const generator = state.draft.tempVoice.generators[Number(row.dataset.gen)];
  if (field === 'private') generator.private = event.target.checked;
  else if (field === 'limit') generator.limit = Math.min(99, Math.max(0, Math.floor(Number(event.target.value) || 0)));
  else generator[field] = event.target.value;
  markDirty();
}
$('#generators-table').addEventListener('input', onGeneratorChange);
$('#generators-table').addEventListener('change', onGeneratorChange);
$('#generators-table').addEventListener('click', (event) => {
  const row = event.target.closest('[data-gen-del]') && event.target.closest('[data-gen]');
  if (!row) return;
  state.draft.tempVoice.generators.splice(Number(row.dataset.gen), 1);
  renderGenerators();
  markDirty();
});
$('#add-generator').addEventListener('click', () => {
  state.draft.tempVoice.generators.push({ hubId: '', categoryId: '', name: 'Kanał {nick}', limit: 0, private: false });
  renderGenerators();
  markDirty();
});
$('#dashboard-color-picker').addEventListener('input', (event) => {
  event.stopPropagation();
  const field = $('[data-path="tempVoice.dashboard.color"]');
  field.value = event.target.value.toUpperCase();
  field.dispatchEvent(new Event('input', { bubbles: true }));
});

async function loadVoice() {
  try {
    const { channels } = await api('/voice');
    const rows = channels
      .map(
        (c) => `<tr>
          <td><strong>${esc(c.name ?? 'kanał')}</strong><span class="note">${esc(c.channelId)}</span></td>
          <td><span class="note">ID właściciela</span>${esc(c.ownerId)}</td>
          <td>${c.members}</td>
          <td>${c.private ? 'prywatny' : 'publiczny'}${c.limit ? ` • limit ${c.limit}` : ''}</td>
          <td>${esc(relTime(c.createdAt))}</td>
          <td><button type="button" class="btn danger small" data-voice-del="${esc(c.channelId)}">Usuń kanał</button></td>
        </tr>`,
      )
      .join('');
    $('#voice-table').innerHTML = channels.length
      ? `<thead><tr><th>Kanał</th><th>Właściciel</th><th>Osób</th><th>Ustawienia</th><th>Utworzony</th><th></th></tr></thead><tbody>${rows}</tbody>`
      : '<tr><td class="empty">Nikt nie ma teraz własnego kanału.</td></tr>';
  } catch (error) {
    toast(error.message, 'error');
  }
}
$('#voice-refresh').addEventListener('click', loadVoice);
$('#voice-table').addEventListener('click', async (event) => {
  const id = event.target.closest('[data-voice-del]')?.dataset.voiceDel;
  if (!id || !confirm('Usunąć ten kanał? Osoby na nim zostaną rozłączone.')) return;
  try {
    await api(`/voice/${id}`, { method: 'DELETE' });
    toast('Kanał usunięty');
  } catch (error) {
    toast(error.message, 'error');
  }
  loadVoice();
});

// ---------- Pola koloru i zmienne w tekstach ----------
document.addEventListener('input', (event) => {
  const picker = event.target.closest('input[type=color][data-color-for]');
  if (!picker) return;
  event.stopPropagation();
  const field = $(`[data-path="${picker.dataset.colorFor}"]`);
  field.value = picker.value.toUpperCase();
  field.dispatchEvent(new Event('input', { bubbles: true }));
});
document.addEventListener('click', (event) => {
  const chip = event.target.closest('[data-insert]');
  if (!chip) return;
  const field = document.getElementById(chip.closest('[data-insert-into]').dataset.insertInto);
  const start = field.selectionStart ?? field.value.length;
  const end = field.selectionEnd ?? field.value.length;
  field.value = field.value.slice(0, start) + chip.dataset.insert + field.value.slice(end);
  field.focus();
  field.setSelectionRange(start + chip.dataset.insert.length, start + chip.dataset.insert.length);
  field.dispatchEvent(new Event('input', { bubbles: true }));
});
document.addEventListener('change', (event) => {
  if (/^(members|logs|bump|suggestions)\.|^tickets\.enabled$/.test(event.target.dataset?.path ?? '')) renderBotWarnings();
});
document.addEventListener('input', (event) => {
  const path = event.target.dataset?.path ?? '';
  if (path.startsWith('bump.')) renderBumpPreview();
  if (path === 'replyReaction.emoji') renderEmojiButtons();
});

// ---------- Logi serwera ----------
function logGroupOf(event) {
  return Object.keys(LOG_EVENT_GROUPS).find((group) => LOG_EVENT_GROUPS[group].some(([key]) => key === event)) ?? 'server';
}

function renderLogEvents() {
  $$('[data-log-group]').forEach((box) => {
    box.innerHTML = `<div class="log-list">${LOG_EVENT_GROUPS[box.dataset.logGroup]
      .map(([key, label]) => `<label class="log-item"><input type="checkbox" data-path="logs.events.${key}"><span>${esc(label)}</span></label>`)
      .join('')}</div>`;
  });
}

// Lista kanałów jako „chipy” (jak role): <div data-channel-picker-slot="ścieżka"></div>
function channelPicker(path) {
  const list = getPath(state.draft, path) ?? [];
  const byId = (id) => state.guild.channels.find((c) => c.id === id) ?? state.guild.voiceChannels.find((c) => c.id === id);
  const chips = list
    .map((id) => `<span class="role-chip">#${esc(byId(id)?.name ?? id)}<button type="button" data-chan-remove="${esc(id)}" title="Usuń">×</button></span>`)
    .join('');
  const options = [...state.guild.channels, ...state.guild.voiceChannels]
    .filter((c) => !list.includes(c.id))
    .map((c) => `<option value="${c.id}">#${esc(c.name)}${c.category ? ` · ${esc(c.category)}` : ''}</option>`);
  const add = options.length ? `<select class="chip-add" data-chan-add aria-label="Dodaj kanał"><option value="">+ Dodaj kanał</option>${options.join('')}</select>` : '';
  return `<div class="role-picker" data-chan-picker="${esc(path)}">${chips}${list.length ? '' : '<span class="muted small">brak</span>'}${add}</div>`;
}

function renderChannelPickers() {
  $$('[data-channel-picker-slot]').forEach((slot) => (slot.innerHTML = channelPicker(slot.dataset.channelPickerSlot)));
}

document.addEventListener('change', (event) => {
  const select = event.target.closest('[data-chan-add]');
  if (!select?.value) return;
  event.stopPropagation();
  const path = select.closest('[data-chan-picker]').dataset.chanPicker;
  setPath(state.draft, path, [...(getPath(state.draft, path) ?? []), select.value]);
  renderChannelPickers();
  markDirty();
});
document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-chan-remove]');
  if (!button) return;
  const path = button.closest('[data-chan-picker]').dataset.chanPicker;
  setPath(state.draft, path, (getPath(state.draft, path) ?? []).filter((id) => id !== button.dataset.chanRemove));
  renderChannelPickers();
  markDirty();
});

// ---------- Bump ----------
function bumpVars(text) {
  const next = Date.now() + (state.draft.bump.intervalMinutes || 120) * MINUTE;
  return String(text ?? '')
    .replaceAll('{uzytkownik}', `<@${SAMPLE.targetId}>`)
    .replaceAll('{nick}', SAMPLE.target)
    .replaceAll('{liczba}', '7')
    .replaceAll('{nastepny}', ts(next, 'R'))
    .replaceAll('{godzina}', ts(next, 't'));
}

function renderBumpPreview() {
  const box = $('#bump-preview');
  if (!box || !state.draft) return;
  const b = state.draft.bump;
  const time = new Date().toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
  const avatar = state.status?.bot?.avatar ? `<img src="${esc(state.status.bot.avatar)}" alt="">` : 'EH';
  const name = esc(state.status?.bot?.tag?.split('#')[0] ?? 'Entuzjaści Hopkostki');
  const color = (c) => esc(/^#[0-9a-f]{6}$/i.test(c) ? c : '#5865F2');
  const message = ({ reply, content, embed }) => `<div class="discord"><div class="msg">
      <div class="msg-avatar">${avatar}</div>
      <div>
        ${reply ? `<div class="msg-reply">↱ <strong>DISBOARD</strong> - ${esc(SAMPLE.target)} użył(a) /bump</div>` : ''}
        <div class="msg-head"><span class="msg-name">${name}</span><span class="msg-app">APP</span><span class="msg-time">Dzisiaj o ${time}</span></div>
        ${content ? `<div>${md(content)}</div>` : ''}
        <div class="embed" style="border-left-color:${color(embed.color)}"><div>
          ${embed.title ? `<div class="embed-title">${md(embed.title)}</div>` : ''}
          <div class="embed-desc">${md(embed.description)}</div>
        </div></div>
      </div>
    </div></div>`;
  const parts = [];
  if (b.thanks.enabled) {
    parts.push('<div class="preview-label">Po udanym /bump</div>');
    parts.push(message({ reply: b.thanks.reply, embed: { color: b.thanks.color, title: bumpVars(b.thanks.title), description: bumpVars(b.thanks.message) } }));
  }
  parts.push(`<div class="preview-label">Po ${esc(b.intervalMinutes || 120)} minutach</div>`);
  parts.push(
    message({
      reply: b.reminder.reply && !b.channelId,
      content: b.roleIds.map((id) => `<@&${id}>`).join(' '),
      embed: { color: b.reminder.color, title: b.reminder.title, description: bumpVars(b.reminder.message) },
    }),
  );
  box.innerHTML = parts.join('');
}

async function loadBump() {
  try {
    const { last, ranking, month } = await api('/bump');
    $('#bump-last').innerHTML = last?.at
      ? `Ostatni bump: <strong>${esc(relTime(last.at))}</strong> (ID osoby ${esc(last.userId)}). ${
          last.remindAt > Date.now() ? `Przypomnienie ${esc(relTime(last.remindAt))}.` : last.reminded ? 'Przypomnienie wysłane - można bumpować.' : 'Można bumpować.'
        }`
      : 'Bot nie zapisał jeszcze żadnego bumpa.';
    const monthly = new Map(month.map((r) => [r.userId, r.count]));
    $('#bump-ranking').innerHTML = ranking.length
      ? `<thead><tr><th>#</th><th>Osoba</th><th>Bumpy</th><th>30 dni</th></tr></thead><tbody>${ranking
          .map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.userId)}<span class="note">ostatni ${esc(relTime(r.lastAt))}</span></td><td><strong>${r.count}</strong></td><td>${monthly.get(r.userId) ?? 0}</td></tr>`)
          .join('')}</tbody>`
      : '<tr><td class="empty">Brak bumpów.</td></tr>';
  } catch (error) {
    toast(error.message, 'error');
  }
}
$('#bump-refresh').addEventListener('click', loadBump);

// ---------- Konkursy ----------
async function loadGiveaways() {
  try {
    const { giveaways } = await api('/giveaways');
    const channelName = (id) => state.guild.channels.find((c) => c.id === id)?.name ?? id;
    $('#giveaways-table').innerHTML = giveaways.length
      ? `<thead><tr><th>#</th><th>Nagroda</th><th>Kanał</th><th>Uczestnicy</th><th>Koniec</th><th></th></tr></thead><tbody>${giveaways
          .map(
            (g) => `<tr>
              <td>${g.id}</td>
              <td><strong>${esc(g.prize)}</strong>${g.ended && g.winnerIds.length ? `<span class="note">Zwycięzcy (ID): ${esc(g.winnerIds.join(', '))}</span>` : ''}</td>
              <td>#${esc(channelName(g.channelId))}</td>
              <td>${g.entrants.length}</td>
              <td>${g.ended ? 'zakończony' : esc(relTime(g.endsAt))}</td>
              <td>${g.ended ? '' : `<button type="button" class="btn ghost small" data-giveaway-end="${g.id}">Zakończ teraz</button>`}</td>
            </tr>`,
          )
          .join('')}</tbody>`
      : '<tr><td class="empty">Nie było jeszcze konkursów - uruchom je komendą /konkurs start.</td></tr>';
  } catch (error) {
    toast(error.message, 'error');
  }
}
$('#giveaways-refresh').addEventListener('click', loadGiveaways);
$('#giveaways-table').addEventListener('click', async (event) => {
  const id = event.target.closest('[data-giveaway-end]')?.dataset.giveawayEnd;
  if (!id || !confirm('Zakończyć konkurs teraz i wylosować zwycięzców?')) return;
  try {
    await api(`/giveaways/${id}/end`, { method: 'POST' });
    toast('Konkurs zakończony');
  } catch (error) {
    toast(error.message, 'error');
  }
  loadGiveaways();
});

// ---------- Wybór emoji (emoji serwera albo zwykłe) ----------
const CUSTOM_EMOJI = /^<(a?):(\w+):(\d+)>$/;
function emojiHtml(value) {
  const custom = CUSTOM_EMOJI.exec(value ?? '');
  if (custom) return `<img class="emoji" alt=":${esc(custom[2])}:" src="https://cdn.discordapp.com/emojis/${custom[3]}.${custom[1] ? 'gif' : 'png'}?size=48">`;
  return value ? `<span class="emoji-text">${esc(value)}</span>` : '';
}

let emojiTarget = null;
function openEmojiPicker(anchor, current, onPick) {
  closeEmojiPicker();
  emojiTarget = onPick;
  const pop = document.createElement('div');
  pop.id = 'emoji-pop';
  pop.className = 'emoji-pop';
  const emojis = state.guild.emojis ?? [];
  pop.innerHTML = `
    <div class="emoji-pop-head"><strong>Emoji serwera</strong><button type="button" class="btn ghost small" data-emoji-close>Zamknij</button></div>
    <div class="emoji-grid">${
      emojis.length
        ? emojis.map((e) => `<button type="button" data-emoji-pick="${esc(e.tag)}" title=":${esc(e.name)}:" class="${e.tag === current ? 'active' : ''}"><img src="${esc(e.url)}" alt=":${esc(e.name)}:" loading="lazy"></button>`).join('')
        : '<p class="muted small">Serwer nie ma własnych emoji.</p>'
    }</div>
    <label class="field"><span>Albo wpisz zwykłe emoji (np. 🎮)</span>
      <div class="emoji-own"><input type="text" maxlength="32" data-emoji-own value="${CUSTOM_EMOJI.test(current ?? '') ? '' : esc(current ?? '')}"><button type="button" class="btn small" data-emoji-own-ok>Ustaw</button></div>
    </label>
    <button type="button" class="btn ghost small" data-emoji-pick="">Bez emoji</button>`;
  document.body.append(pop);
  // Gdy obrazek się nie wczyta, zostaje nazwa emoji.
  $$('img', pop).forEach((img) =>
    img.addEventListener('error', () => img.replaceWith(Object.assign(document.createElement('span'), { className: 'emoji-fallback', textContent: img.alt }))),
  );
  const rect = anchor.getBoundingClientRect();
  const width = Math.min(320, window.innerWidth - 32);
  pop.style.width = `${width}px`;
  pop.style.left = `${Math.max(16, Math.min(rect.left + window.scrollX, window.scrollX + window.innerWidth - width - 16))}px`;
  pop.style.top = `${rect.bottom + window.scrollY + 6}px`;
}
function closeEmojiPicker() {
  $('#emoji-pop')?.remove();
  emojiTarget = null;
}
document.addEventListener('click', (event) => {
  const pop = event.target.closest('#emoji-pop');
  if (!pop) {
    if (!event.target.closest('[data-emoji-open]')) closeEmojiPicker();
    return;
  }
  if (event.target.closest('[data-emoji-close]')) return closeEmojiPicker();
  const pick = event.target.closest('[data-emoji-pick]');
  const own = event.target.closest('[data-emoji-own-ok]');
  if (!pick && !own) return;
  const value = pick ? pick.dataset.emojiPick : $('[data-emoji-own]', pop).value.trim();
  const done = emojiTarget;
  closeEmojiPicker();
  done?.(value);
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeEmojiPicker();
  if (event.key === 'Enter' && event.target.matches('[data-emoji-own]')) {
    event.preventDefault();
    $('[data-emoji-own-ok]')?.click();
  }
});

// Przyciski wyboru emoji przy polach konfiguracji: <button data-emoji-open data-emoji-path="ścieżka">
function renderEmojiButtons() {
  $$('[data-emoji-path]').forEach((button) => {
    const value = getPath(state.draft, button.dataset.emojiPath);
    button.innerHTML = value ? `${emojiHtml(value)} Zmień` : 'Wybierz emoji';
  });
}
document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-emoji-open][data-emoji-path]');
  if (!button) return;
  openEmojiPicker(button, getPath(state.draft, button.dataset.emojiPath), (value) => {
    const field = $(`[data-path="${button.dataset.emojiPath}"]`);
    field.value = value;
    field.dispatchEvent(new Event('input', { bubbles: true }));
    renderEmojiButtons();
  });
});

// ---------- Dostęp do panelu (loginy moderacji z /login) ----------
async function loadLogins() {
  try {
    const { logins, sections } = await api('/access/logins');
    const access = (x) =>
      x.full ? 'Wszystko (administrator)' : x.sections.length ? esc(x.sections.map((key) => sections[key] ?? key).join(', ')) : '<span class="muted">nic - przy następnym wejściu zostanie wylogowany</span>';
    $('#logins-table').innerHTML = logins.length
      ? `<thead><tr><th>Osoba</th><th>Może zmieniać</th><th>Utworzony</th><th>Wygasa</th><th>Zalogowania</th><th></th></tr></thead><tbody>${logins
          .map(
            (x) => `<tr>
          <td><strong>${esc(x.userTag ?? x.userId)}</strong><span class="note">login: ${esc(x.login)}</span></td>
          <td>${access(x)}</td>
          <td>${relTime(x.createdAt)}</td>
          <td>${relTime(x.expiresAt)}</td>
          <td>${x.sessions ? `${x.sessions} ${plural(x.sessions, ['przeglądarka', 'przeglądarki', 'przeglądarek'])}${x.lastSeenAt ? `<span class="note">ostatnio ${relTime(x.lastSeenAt)}</span>` : ''}` : '<span class="muted">teraz nie jest zalogowany(-a)</span>'}</td>
          <td><button type="button" class="btn danger small" data-login-revoke="${x.id}">Wymuś nowy login</button></td>
        </tr>`,
          )
          .join('')}</tbody>`
      : '<tr><td class="empty">Nikt nie ma teraz aktywnego loginu z /login.</td></tr>';
  } catch (error) {
    toast(error.message, 'error');
  }
}
$('#logins-refresh').addEventListener('click', loadLogins);
$('#logins-table').addEventListener('click', async (event) => {
  const id = event.target.closest('[data-login-revoke]')?.dataset.loginRevoke;
  if (!id || !confirm('Unieważnić ten login? Hasło przestanie działać, a ta osoba zostanie wylogowana - żeby wrócić, wpisze /login jeszcze raz.')) return;
  try {
    await api(`/access/logins/${id}`, { method: 'DELETE' });
    toast('Login unieważniony');
    loadLogins();
  } catch (error) {
    toast(error.message, 'error');
  }
});
$('#logins-revoke-all').addEventListener('click', async () => {
  if (!confirm('Unieważnić wszystkie loginy z /login (także Twój, jeśli tak się zalogowałeś)? Każdy będzie musiał wpisać /login jeszcze raz. Logowanie hasłem panelu zostaje.')) return;
  try {
    const { removed } = await api('/access/logins', { method: 'DELETE' });
    toast(`Unieważniono loginy: ${removed}`);
    loadLogins();
  } catch (error) {
    toast(error.message, 'error');
  }
});

// ---------- Uprawnienia ról w samym Discordzie ----------
// [klucz, nazwa, bit] w grupach - klucze muszą być na liście ROLE_PERMISSION_KEYS po stronie bota.
const ROLE_PERM_GROUPS = [
  ['Kary i ludzie', [['KICK_MEMBERS', 'Wyrzucanie', 1n << 1n], ['BAN_MEMBERS', 'Banowanie', 1n << 2n], ['MODERATE_MEMBERS', 'Wyciszanie (timeout)', 1n << 40n], ['MANAGE_NICKNAMES', 'Zmiana cudzych pseudonimów', 1n << 27n], ['MANAGE_ROLES', 'Zarządzanie rolami', 1n << 28n]]],
  ['Wiadomości i kanały', [['MANAGE_MESSAGES', 'Usuwanie wiadomości', 1n << 13n], ['MANAGE_THREADS', 'Zarządzanie wątkami', 1n << 34n], ['MANAGE_CHANNELS', 'Zarządzanie kanałami', 1n << 4n], ['MANAGE_WEBHOOKS', 'Webhooki', 1n << 29n], ['MENTION_EVERYONE', '@everyone i @here', 1n << 17n]]],
  ['Kanały głosowe', [['MOVE_MEMBERS', 'Przenoszenie osób', 1n << 24n], ['MUTE_MEMBERS', 'Wyciszanie osób', 1n << 22n], ['DEAFEN_MEMBERS', 'Ogłuszanie osób', 1n << 23n]]],
  ['Serwer', [['MANAGE_GUILD', 'Zarządzanie serwerem', 1n << 5n], ['MANAGE_GUILD_EXPRESSIONS', 'Emoji i naklejki', 1n << 30n], ['MANAGE_EVENTS', 'Wydarzenia', 1n << 33n], ['VIEW_AUDIT_LOG', 'Dziennik zdarzeń', 1n << 7n], ['VIEW_GUILD_INSIGHTS', 'Statystyki serwera', 1n << 19n], ['CREATE_INSTANT_INVITE', 'Tworzenie zaproszeń', 1n << 0n]]],
  ['Zwykłe uprawnienia', [['CHANGE_NICKNAME', 'Zmiana własnego pseudonimu', 1n << 26n], ['ADD_REACTIONS', 'Dodawanie reakcji', 1n << 6n], ['ATTACH_FILES', 'Załączanie plików', 1n << 15n], ['EMBED_LINKS', 'Osadzanie linków', 1n << 14n], ['USE_EXTERNAL_EMOJIS', 'Zewnętrzne emoji', 1n << 18n], ['CREATE_PUBLIC_THREADS', 'Tworzenie wątków', 1n << 35n], ['SEND_POLLS', 'Tworzenie ankiet', 1n << 49n]]],
];
const ROLE_PERMS = ROLE_PERM_GROUPS.flatMap(([, perms]) => perms);
const roleBits = (role) => BigInt(role.permissions ?? 0);

function renderRolePermissions() {
  if (!state.me?.full) return;
  const open = new Set($$('#role-perms-list details[open]').map((d) => d.dataset.roleId));
  const roles = state.guild.roles.filter((r) => !hasBit(r.permissions, ADMINISTRATOR_BIT));
  $('#role-perms-list').innerHTML = roles.length
    ? roles
        .map((r) => {
          const on = ROLE_PERMS.filter(([, , bit]) => (roleBits(r) & bit) === bit).length;
          const groups = ROLE_PERM_GROUPS.map(
            ([group, perms]) => `<div class="role-perm-group"><strong>${esc(group)}</strong>${perms
              .map(
                ([key, label, bit]) =>
                  `<label class="toggle small"><input type="checkbox" data-role-perm="${esc(key)}" data-role-id="${r.id}" ${(roleBits(r) & bit) === bit ? 'checked' : ''} ${r.assignable ? '' : 'disabled'}><span></span>${esc(label)}</label>`,
              )
              .join('')}</div>`,
          ).join('');
          const note = r.assignable ? '' : ' • wyżej niż bot, tylko w ustawieniach serwera';
          return `<details class="role-perm" data-role-id="${r.id}" ${open.has(r.id) ? 'open' : ''}>
        <summary><span class="role-dot" style="background:${esc(r.color !== '#000000' ? r.color : '#99aab5')}"></span>${esc(r.name)}<small class="muted"> - włączone: ${on} z ${ROLE_PERMS.length}${note}</small></summary>
        ${groups}
      </details>`;
        })
        .join('')
    : '<p class="muted">Brak ról do ustawienia.</p>';
}
$('#role-perms-list').addEventListener('change', async (event) => {
  const box = event.target.closest('[data-role-perm]');
  if (!box) return;
  const role = state.guild.roles.find((r) => r.id === box.dataset.roleId);
  const [, label] = ROLE_PERMS.find(([key]) => key === box.dataset.rolePerm);
  if (!confirm(`${box.checked ? 'Nadać' : 'Odebrać'} roli ${role.name} uprawnienie „${label}” w Discordzie? Zmiana działa od razu na serwerze.`)) {
    box.checked = !box.checked;
    return;
  }
  box.disabled = true;
  try {
    const { role: updated } = await api(`/roles/${role.id}/permissions`, { method: 'POST', body: JSON.stringify({ permission: box.dataset.rolePerm, value: box.checked }) });
    role.permissions = updated.permissions;
    toast(`${role.name}: ${box.checked ? 'nadano' : 'odebrano'} „${label}”`);
    renderRolePermissions();
  } catch (error) {
    box.checked = !box.checked;
    toast(error.message, 'error');
  } finally {
    box.disabled = !role.assignable;
    renderPermissionMatrix();
  }
});

// ---------- Poziomy ----------
// Pojedyncza rola z listy (np. rola za 1. miejsce, rola pingowana przy rankingach): <select data-role-select>.
function renderRoleSelects() {
  $$('[data-role-select]').forEach((select) => {
    const current = getPath(state.draft, select.dataset.path) ?? '';
    const roles = state.guild.roles;
    select.innerHTML = `<option value="">- brak -</option>${roles.map((r) => `<option value="${r.id}">${esc(r.name)}</option>`).join('')}${
      current && !roles.some((r) => r.id === current) ? `<option value="${esc(current)}">(nieznana rola)</option>` : ''
    }`;
    select.value = current;
  });
}

// Te same wzory co w bocie (levels.js): XP potrzebne z poziomu na następny.
function xpToNext(level, f) {
  const base = f.curve === 'standard' ? 5 * level * level + 50 * level + 100 : f.curve === 'flat' ? 100 : 100 * level + 75;
  return Math.max(1, Math.round(base * (f.multiplier || 1)));
}
function totalXp(level, f) {
  let total = 0;
  for (let i = 0; i < level; i += 1) total += xpToNext(i, f);
  return total;
}
function renderLevelsFormula() {
  const f = state.draft.levels.formula;
  $('#levels-formula-preview').textContent = `Poziom 1: ${totalXp(1, f)} XP · 5: ${totalXp(5, f).toLocaleString('pl-PL')} · 10: ${totalXp(10, f).toLocaleString('pl-PL')} · 25: ${totalXp(25, f).toLocaleString('pl-PL')} · 50: ${totalXp(50, f).toLocaleString('pl-PL')} XP łącznie`;
}

function roleChip(roleId, extra, attrs) {
  const { name, color } = roleLabel(roleId);
  return `<span class="role-chip"><span class="role-dot" style="background:${esc(color)}"></span>${extra}${esc(name)}<button type="button" ${attrs} title="Usuń">×</button></span>`;
}

function renderLevels() {
  const lv = state.draft?.levels;
  if (!lv) return;
  renderLevelsFormula();
  $('#levels-rewards').innerHTML = lv.rewards.length
    ? lv.rewards.map((r, i) => roleChip(r.roleId, `<strong>${r.level}.</strong>`, `data-lv-del="rewards" data-i="${i}"`)).join('')
    : '<span class="muted small">Brak nagród.</span>';
  $('#levels-role-boosters').innerHTML = lv.boosters.roles.length
    ? lv.boosters.roles.map((b, i) => roleChip(b.roleId, `<strong>+${b.percent}%</strong>`, `data-lv-del="boosters.roles" data-i="${i}"`)).join('')
    : '<span class="muted small">Brak boosterów ról.</span>';
  $('#levels-channel-boosters').innerHTML = lv.boosters.channels.length
    ? lv.boosters.channels
        .map((b, i) => `<span class="role-chip"><strong>+${b.percent}%</strong>#${esc(state.guild.channels.find((c) => c.id === b.channelId)?.name ?? b.channelId)}<button type="button" data-lv-del="boosters.channels" data-i="${i}" title="Usuń">×</button></span>`)
        .join('')
    : '<span class="muted small">Brak boosterów kanałów.</span>';
  const roleOpts = `<option value="">- rola -</option>${state.guild.roles.map((r) => `<option value="${r.id}">${esc(r.name)}${r.assignable ? '' : ' (wyżej niż bot)'}</option>`).join('')}`;
  $('#levels-reward-role').innerHTML = roleOpts;
  $('#levels-rb-role').innerHTML = roleOpts;
  $('#levels-cb-channel').innerHTML = channelOptions(state.guild.channels, '', '- kanał -', '#');
  if (!$('#levels-test-channel').options.length) $('#levels-test-channel').innerHTML = channelOptions(state.guild.channels, lv.levelUp.channelId ?? '', '- kanał testu -', '#');
  const link = $('#levels-public-link');
  link.href = new URL('ranking', location.href).href;
  renderXpEvents();
}

// ---------- Wydarzenia XP ----------
const EV_THEMES = {
  confetti: 'Konfetti', fire: 'Ogień', snow: 'Śnieg', stars: 'Gwiazdy', neon: 'Neon',
  hearts: 'Serduszka', halloween: 'Halloween', leaves: 'Jesienne liście', sakura: 'Sakura',
  coins: 'Złote monety', storm: 'Burza', bubbles: 'Bąbelki', matrix: 'Matrix',
};
const EV_INTENSITY = { none: 'bez efektów', low: 'efekty subtelne', medium: 'efekty normalne', high: 'efekty mocne' };
const EV_KINDS = { message: 'wiadomości', voice: 'głosowe', reaction: 'reakcje' };
const EV_HEX = /^#[0-9a-f]{6}$/i;
const evMult = (m) => `×${String(m).replace('.', ',')}`;
const evDate = (ms) => new Date(ms).toLocaleString('pl-PL', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
function localInput(ms) {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
// Id wydarzenia otwartego w formularzu do edycji (null = formularz dodaje nowe).
let evEditId = null;
const evEvents = () => state.draft?.levels?.events ?? [];
function evStatus(e, now = Date.now()) {
  const start = Date.parse(e.startsAt);
  const end = Date.parse(e.endsAt);
  return now < start ? ['Zaplanowane', 'planned'] : now < end ? ['Trwa', 'live'] : ['Zakończone', 'done'];
}
// Domyślny początek: najbliższa pełna godzina.
const evDefaultStart = () => Math.ceil(Date.now() / 3600000) * 3600000;
const evMultValue = () => Math.round(Number(String($('#ev-mult').value).replace(',', '.')) * 100) / 100;
function evSyncForm() {
  const m = evMultValue();
  $$('#ev-presets [data-m]').forEach((b) => b.classList.toggle('on', Number(b.dataset.m) === m));
  const editing = Boolean(evEditId);
  $('#ev-form').classList.toggle('editing', editing);
  $('#ev-form-title').textContent = editing ? 'Edytuj wydarzenie' : 'Nowe wydarzenie';
  $('#ev-add').textContent = editing ? 'Zapisz wydarzenie' : 'Dodaj wydarzenie';
  $('#ev-cancel').hidden = !editing;
  // Płomienie na dole ekranu - tylko przy efekcie „Ogień”.
  $('#ev-floor-field').hidden = $('#ev-theme').value !== 'fire';
  // Podgląd na stronie rankingu z tym, co jest w formularzu (efekt, intensywność, kolor, mnożnik, nazwa).
  const p = new URLSearchParams({ preview: $('#ev-theme').value, intensity: $('#ev-intensity').value });
  if (!$('#ev-floor').checked) p.set('floor', '0');
  if (m >= 1.1 && m <= 10) p.set('mult', String(m));
  if ($('#ev-accent-on').checked && EV_HEX.test($('#ev-accent').value)) p.set('accent', $('#ev-accent').value.slice(1));
  const name = $('#ev-name').value.trim();
  if (name) p.set('name', name.slice(0, 80));
  $('#ev-preview').href = `ranking?${p}`;
  evLiveUpdate();
}
// Podgląd efektu na żywo: strona rankingu w trybie osadzonym w ramce (ta sama domena), sterowana wiadomościami.
// Ramka ładuje się dopiero, gdy podgląd jest na ekranie; poza ekranem efekty w niej są wstrzymane.
const evLive = { ready: false, visible: false, timer: 0 };
function evLiveData() {
  const m = evMultValue();
  return {
    name: $('#ev-name').value.replace(/\s+/g, ' ').trim().slice(0, 80) || 'Podgląd wydarzenia XP',
    multiplier: m >= 1.1 && m <= 10 ? m : 2,
    theme: $('#ev-theme').value,
    intensity: $('#ev-intensity').value,
    accent: $('#ev-accent-on').checked && EV_HEX.test($('#ev-accent').value) ? $('#ev-accent').value.toLowerCase() : null,
    floor: $('#ev-floor').checked,
  };
}
function evLivePost(message) {
  const win = $('#ev-live').contentWindow;
  if (evLive.ready && win) win.postMessage(message, location.origin);
}
function evLiveUpdate() {
  clearTimeout(evLive.timer);
  evLive.timer = setTimeout(() => evLivePost({ type: 'hk-ev-preview', event: evLiveData() }), 120);
}
function evLiveStart() {
  const frame = $('#ev-live');
  if (frame.getAttribute('src')) return;
  const e = evLiveData();
  const p = new URLSearchParams({ embed: '1', preview: e.theme, intensity: e.intensity, mult: String(e.multiplier), name: e.name });
  if (e.accent) p.set('accent', e.accent.slice(1));
  if (!e.floor) p.set('floor', '0');
  frame.src = `ranking?${p}`;
}
window.addEventListener('message', (event) => {
  const frame = $('#ev-live');
  if (event.origin !== location.origin || event.source !== frame.contentWindow) return;
  const m = event.data ?? {};
  if (m.type === 'hk-ev-ready') {
    evLive.ready = true;
    evLivePost({ type: 'hk-ev-preview', event: evLiveData() });
    if (!evLive.visible) evLivePost({ type: 'hk-ev-pause' });
  } else if (m.type === 'hk-ev-size' && Number.isFinite(m.height)) {
    frame.style.height = `${Math.min(460, Math.max(140, Math.round(m.height)))}px`;
  }
});
new IntersectionObserver(
  (entries) => {
    evLive.visible = entries.at(-1).isIntersecting;
    if (evLive.visible) evLiveStart();
    evLivePost({ type: evLive.visible ? 'hk-ev-resume' : 'hk-ev-pause' });
  },
  { rootMargin: '120px 0px' },
).observe($('#ev-live'));
$('#ev-live-burst').addEventListener('click', () => evLivePost({ type: 'hk-ev-burst' }));
// Wypełnia formularz danymi wydarzenia; `copy` = jako nowe (od najbliższej pełnej godziny, ta sama długość).
function evFill(e, { copy = false } = {}) {
  let start = Date.parse(e.startsAt);
  let end = Date.parse(e.endsAt);
  if (copy) {
    const length = Math.min(Math.max(end - start, 3600000), 31 * 86400000);
    start = evDefaultStart();
    end = start + length;
  }
  $('#ev-name').value = e.name ?? '';
  $('#ev-mult').value = String(e.multiplier);
  $('#ev-start').value = localInput(start);
  $('#ev-end').value = localInput(end);
  $('#ev-theme').value = EV_THEMES[e.theme] ? e.theme : 'confetti';
  $('#ev-intensity').value = EV_INTENSITY[e.intensity] ? e.intensity : 'medium';
  $('#ev-accent-on').checked = EV_HEX.test(e.accent ?? '');
  if (EV_HEX.test(e.accent ?? '')) $('#ev-accent').value = e.accent;
  $('#ev-floor').checked = e.floor !== false;
  for (const k of Object.keys(EV_KINDS)) $(`#ev-k-${k}`).checked = (e.kinds ?? []).includes(k);
  evSyncForm();
}
function evReset() {
  evEditId = null;
  const start = evDefaultStart();
  evFill({
    name: '',
    multiplier: 2,
    startsAt: new Date(start).toISOString(),
    endsAt: new Date(start + 48 * 3600000).toISOString(),
    theme: 'confetti',
    intensity: 'medium',
    accent: null,
    floor: true,
    kinds: Object.keys(EV_KINDS),
  });
}
function renderXpEvents() {
  const events = evEvents();
  const now = Date.now();
  if ((evEditId && !events.some((e) => e.id === evEditId)) || !$('#ev-start').value) evReset();
  $('#ev-list').innerHTML = events.length
    ? events
        .map((e, i) => {
          const start = Date.parse(e.startsAt);
          const end = Date.parse(e.endsAt);
          const [label, cls] = evStatus(e, now);
          const accent = EV_HEX.test(e.accent ?? '') ? e.accent : null;
          const id = esc(e.id);
          return `<div class="ev-item ${cls}${e.id === evEditId ? ' editing' : ''}">
            <div class="ev-main">
              <div><strong>${esc(e.name)}</strong> <span class="ev-badge"${accent ? ` style="background:${accent}"` : ''}>${evMult(e.multiplier)}</span> <span class="ev-status">${label}</span></div>
              <div class="muted small">${esc(evDate(start))} - ${esc(evDate(end))} · ${(e.kinds ?? []).map((k) => EV_KINDS[k]).join(', ')}</div>
              <div class="muted small">${EV_THEMES[e.theme] ?? EV_THEMES.confetti}${e.theme === 'fire' && e.floor === false ? ' (bez płomieni na dole)' : ''} · ${EV_INTENSITY[e.intensity] ?? EV_INTENSITY.medium}${accent ? ` · kolor <span class="ev-swatch" style="background:${accent}"></span>` : ''}</div>
            </div>
            <div class="ev-actions">
              ${cls !== 'done' ? `<button type="button" class="btn ghost small" data-ev-edit="${id}">Edytuj</button>` : ''}
              <button type="button" class="btn ghost small" data-ev-dup="${id}" title="Nowe wydarzenie z tymi samymi ustawieniami">Duplikuj</button>
              ${cls === 'live' ? `<button type="button" class="btn ghost small" data-ev-end="${id}">Zakończ teraz</button>` : ''}
              <button type="button" class="btn danger small" data-lv-del="events" data-i="${i}">Usuń</button>
            </div>
          </div>`;
        })
        .join('')
    : '<span class="muted small">Brak wydarzeń - dodaj pierwsze obok.</span>';
}
for (const sel of ['#ev-theme', '#ev-intensity', '#ev-accent-on', '#ev-floor', '#ev-mult', '#ev-name']) {
  $(sel).addEventListener('input', evSyncForm);
  $(sel).addEventListener('change', evSyncForm);
}
// Wybór koloru od razu włącza własny kolor.
$('#ev-accent').addEventListener('input', () => {
  $('#ev-accent-on').checked = true;
  evSyncForm();
});
$('#ev-presets').addEventListener('click', (event) => {
  const btn = event.target.closest('[data-m]');
  if (!btn) return;
  $('#ev-mult').value = btn.dataset.m;
  evSyncForm();
});
$('#ev-cancel').addEventListener('click', () => {
  evReset();
  renderXpEvents();
});
$('#ev-add').addEventListener('click', () => {
  const start = Date.parse($('#ev-start').value);
  const end = Date.parse($('#ev-end').value);
  const multiplier = evMultValue();
  const kinds = Object.keys(EV_KINDS).filter((k) => $(`#ev-k-${k}`).checked);
  if (!(multiplier >= 1.1 && multiplier <= 10)) return toast('Mnożnik musi być od ×1,1 do ×10 (np. 1,25 albo 3).', 'error');
  if (!Number.isFinite(start) || !Number.isFinite(end)) return toast('Podaj początek i koniec wydarzenia.', 'error');
  if (end <= start) return toast('Koniec musi być po początku.', 'error');
  if (end - start > 31 * 86400000) return toast('Wydarzenie może trwać najwyżej 31 dni.', 'error');
  if (end <= Date.now()) return toast('Ten termin już minął.', 'error');
  if (!kinds.length) return toast('Zaznacz, za co XP ma być mnożone.', 'error');
  const events = [...evEvents()];
  const data = {
    name: $('#ev-name').value.replace(/\s+/g, ' ').trim().slice(0, 80) || 'Wydarzenie XP',
    multiplier,
    startsAt: new Date(start).toISOString(),
    endsAt: new Date(end).toISOString(),
    kinds,
    theme: $('#ev-theme').value,
    intensity: $('#ev-intensity').value,
    accent: $('#ev-accent-on').checked && EV_HEX.test($('#ev-accent').value) ? $('#ev-accent').value.toLowerCase() : null,
    floor: $('#ev-floor').checked,
  };
  let message;
  if (evEditId) {
    const i = events.findIndex((e) => e.id === evEditId);
    if (i < 0) {
      evReset();
      renderXpEvents();
      return toast('Tego wydarzenia już nie ma na liście.', 'error');
    }
    // To samo id: bot nie ogłosi drugi raz startu, a ranking wydarzenia zachowa zdobyte XP.
    events[i] = { ...events[i], ...data };
    message = 'Zmieniono wydarzenie - zapisz zmiany (przycisk na dole ekranu).';
  } else {
    if (events.length >= 50) return toast('Za dużo wydarzeń - usuń stare.', 'error');
    events.push({ id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, ...data });
    message = 'Dodano wydarzenie - zapisz zmiany (przycisk na dole ekranu).';
  }
  setPath(state.draft, 'levels.events', events.sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt)));
  evReset();
  renderLevels();
  markDirty();
  toast(message);
});
$('#ev-list').addEventListener('click', (event) => {
  const btn = event.target.closest('[data-ev-end], [data-ev-edit], [data-ev-dup]');
  if (!btn) return;
  const e = evEvents().find((x) => x.id === (btn.dataset.evEnd ?? btn.dataset.evEdit ?? btn.dataset.evDup));
  if (!e) return;
  if (btn.dataset.evEnd) {
    e.endsAt = new Date(Math.max(Date.now(), Date.parse(e.startsAt) + 60000)).toISOString();
    if (evEditId === e.id) evReset();
    renderLevels();
    markDirty();
    toast('Zapisz zmiany, żeby zakończyć wydarzenie.');
    return;
  }
  if (btn.dataset.evEdit) {
    evEditId = e.id;
    evFill(e);
  } else {
    evEditId = null;
    evFill(e, { copy: true });
    toast('Skopiowano ustawienia - sprawdź termin i kliknij „Dodaj wydarzenie”.');
  }
  renderXpEvents();
  $('#ev-form').scrollIntoView({ behavior: 'smooth', block: 'start' });
  $('#ev-name').focus({ preventScroll: true });
});

// ---------- Eventy (strona rankingu): zapis → warunek → „Dostałeś się!” ----------
const ctList = () => state.draft?.contests?.list ?? [];
// Odbiór nagrody jak w ogłoszeniach bota: „po 2 tygodniach od losowania” / „od końca eventu”.
const CT_CLAIM_UNITS = { h: ['godzinie', 'godzinach'], d: ['dniu', 'dniach'], w: ['tygodniu', 'tygodniach'], mo: ['miesiącu', 'miesiącach'] };
// Co bot ogłasza z @everyone (start, zwycięzcy) - w liście tylko, gdy nie oba.
function ctAnnounceNote(c) {
  const start = c.announce !== false;
  const results = c.announceResults !== false;
  if (start && results) return '';
  return start ? 'ogłoszenie tylko startu' : results ? 'ogłoszenie tylko zwycięzców' : 'bez ogłoszeń';
}
function ctClaimText(c) {
  const claim = c.claimAfter;
  if (!claim?.amount || !CT_CLAIM_UNITS[claim.unit]) return '';
  const [one, many] = CT_CLAIM_UNITS[claim.unit];
  return `po ${claim.amount} ${claim.amount === 1 ? one : many} od ${c.drawWinners > 0 ? 'losowania' : 'końca eventu'}`;
}
const ctDrawWhen = (c) => (c.drawMode === 'date' && c.drawAt ? esc(evDate(Date.parse(c.drawAt))) : c.drawMode === 'auto' ? 'samo po końcu' : 'ręcznie');
const ctInt = (sel, min, max, fallback) => {
  const n = Math.floor(Number($(sel).value));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
// „zaprosić 3 osoby i napisać 50 wiadomości”.
function ctRequirement(c) {
  const parts = [];
  if (c.invites > 0) parts.push(`zaprosić ${c.invites} ${plural(c.invites, ['osobę', 'osoby', 'osób'])}`);
  if (c.messages > 0) parts.push(`napisać ${c.messages} ${plural(c.messages, ['wiadomość', 'wiadomości', 'wiadomości'])}`);
  return parts.join(' i ') || '-';
}
// Stylizacja tekstu jak na Discordzie: **pogrubienie**, *kursywa*, __podkreślenie__, ~~przekreślenie~~,
// ||spoiler||, `kod`, # nagłówek (## i ### mniejsze), - lista, > cytat, [tekst](https://…), linki i emoji
// z serwera <:nazwa:id>. Najpierw całość jest escapowana - HTML z opisu nigdy nie trafia na stronę.
function richText(text) {
  const tokens = [];
  const keep = (html) => `\u0000${tokens.push(html) - 1}\u0000`;
  const link = (href, label) => keep(`<a href="${href}" target="_blank" rel="noopener nofollow ugc">${label}</a>`);
  const inline = (t) =>
    t
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
      .replace(/__(.+?)__/g, '<u>$1</u>')
      .replace(/~~(.+?)~~/g, '<s>$1</s>')
      .replace(/\|\|(.+?)\|\|/g, '<span class="spoiler" tabindex="0" title="Kliknij, żeby odsłonić">$1</span>')
      .replace(/(^|[^*\w])\*(?=\S)([^*]+?)\*(?!\*)/g, '$1<i>$2</i>')
      .replace(/(^|[^_\w])_(?=\S)([^_]+?)_(?![_\w])/g, '$1<i>$2</i>');
  let s = esc(String(text ?? ''))
    .replace(/`([^`\n]+)`/g, (_, code) => keep(`<code>${code}</code>`))
    .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, label, href) => link(href, label))
    .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, (_, pre, href) => pre + link(href, href))
    .replace(/&lt;(a?):(\w{2,32}):(\d{15,25})&gt;/g, (_, anim, name, id) => keep(`<img class="emoji" src="https://cdn.discordapp.com/emojis/${id}.${anim ? 'gif' : 'webp'}?size=48" alt=":${name}:" title=":${name}:" loading="lazy">`));
  const out = [];
  let list = [];
  const flush = () => {
    if (list.length) out.push(`<ul>${list.join('')}</ul>`);
    list = [];
  };
  for (const line of s.split('\n')) {
    const item = /^\s*[-*] (.+)$/.exec(line);
    if (item) {
      list.push(`<li>${inline(item[1])}</li>`);
      continue;
    }
    flush();
    const head = /^(#{1,3}) (.+)$/.exec(line);
    const small = /^-# (.+)$/.exec(line);
    const quote = /^&gt; ?(.*)$/.exec(line);
    if (head) out.push(`<span class="rt-h${head[1].length}">${inline(head[2])}</span>`);
    else if (small) out.push(`<span class="rt-sub">${inline(small[1])}</span>`);
    else if (quote) out.push(`<span class="rt-quote">${inline(quote[1]) || '&nbsp;'}</span>`);
    else out.push(`${inline(line)}<br>`);
  }
  flush();
  s = out.join('').replace(/(<br>)+$/, '');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => tokens[Number(i)]);
}

// Event otwarty w formularzu do edycji (null = formularz dodaje nowy) i event, którego zapisanych widać pod listą.
let ctEditId = null;
let ctPeopleId = null;

// Wygląd eventu na stronie eventów: kolory (puste = kolory typu) i baner (obrazek wgrany w panelu).
const CT_COLORS = { messages: ['#3cc3d6', '#a5ecf5'], invites: ['#8b7bff', '#cfc7ff'], mixed: ['#f5a524', '#ffd88f'] };
const CT_KIND_LABEL = { messages: 'Wiadomości', invites: 'Zaproszenia', mixed: 'Zaproszenia i wiadomości' };
let ctLook = { color: '', color2: '', banner: '' };
const ctKind = (c) => (c.invites > 0 && c.messages > 0 ? 'mixed' : c.invites > 0 ? 'invites' : 'messages');
// [kolor główny, drugi kolor] - jak na stronie: bez drugiego koloru gradient idzie do jaśniejszego głównego.
function ctColors(c) {
  const [base, light] = CT_COLORS[ctKind(c)];
  const main = /^#[0-9a-f]{6}$/i.test(c.color ?? '') ? c.color : null;
  const second = /^#[0-9a-f]{6}$/i.test(c.color2 ?? '') ? c.color2 : null;
  return [main ?? base, second ?? (main ? `color-mix(in srgb, ${main} 45%, #fff)` : light)];
}
function ctSyncLook() {
  const shape = { invites: ctInt('#ct-invites', 0, 1000, 0), messages: ctInt('#ct-messages', 0, 1_000_000, 0) };
  const kind = ctKind(shape);
  const [base, light] = CT_COLORS[kind];
  const [c1, cg] = ctColors({ ...shape, ...ctLook });
  $('#ct-color').value = ctLook.color || base;
  $('#ct-color2').value = ctLook.color2 || (ctLook.color ? ctLook.color : light);
  $('#ct-tp').style.setProperty('--c', c1);
  $('#ct-tp').style.setProperty('--cg', cg);
  $('#ct-tp-kind').textContent = `Event · ${CT_KIND_LABEL[kind]}`;
  $('#ct-tp-name').textContent = $('#ct-name').value.trim() || 'Nazwa eventu';
  const img = $('#ct-tp-img');
  const src = ctLook.banner || 'img/banner.webp';
  if (img.getAttribute('src') !== src) img.src = src;
  $('#ct-banner-del').hidden = !ctLook.banner;
  $('#ct-banner-btn').firstChild.textContent = ctLook.banner ? 'Zmień baner' : 'Wgraj baner';
  $('#ct-theme-reset').disabled = !ctLook.color && !ctLook.color2;
}

function ctSyncForm() {
  const invites = ctInt('#ct-invites', 0, 1000, 0);
  const messages = ctInt('#ct-messages', 0, 1_000_000, 0);
  ctSyncLook();
  $('#ct-age-field').hidden = invites <= 0;
  $('#ct-draw-winners-field').hidden = $('#ct-draw-mode').value === 'none';
  $('#ct-draw-at-field').hidden = $('#ct-draw-mode').value !== 'date';
  const req = ctRequirement({ invites, messages });
  $('#ct-hint').textContent = invites || messages
    ? `Osoba loguje się na stronie, klika „Zapisz się”, a potem musi ${req} - liczy się od chwili zapisu (najwcześniej od startu). Po spełnieniu warunku strona pokazuje „Dostałeś się!”, a bot pisze o tym na kanale wyników (nie na ogłoszeniach).${invites ? ' Liczą się tylko osoby, które zostaną na serwerze, nie były tu wcześniej i mają konto starsze niż podana liczba dni.' : ''}${messages ? ' Wiadomości liczą się tak jak XP w poziomach (cooldown, bez spamu).' : ''}`
    : 'Ustaw warunek - liczbę zaproszeń, wiadomości albo obie.';
  $('#ct-form-title').textContent = ctEditId ? 'Edycja eventu' : 'Nowy event';
  $('#ct-add').textContent = ctEditId ? 'Zapisz zmiany eventu' : 'Dodaj event';
  $('#ct-cancel').hidden = !ctEditId;
}
// Wypełnia formularz; `copy` = jako nowy event (od najbliższej pełnej godziny, ta sama długość).
function ctFill(c, { copy = false } = {}) {
  let start = Date.parse(c.startsAt);
  let end = Date.parse(c.endsAt);
  if (copy) {
    const length = Math.min(Math.max(end - start, HOUR), 92 * DAY);
    start = evDefaultStart();
    end = start + length;
  }
  $('#ct-name').value = c.name ?? '';
  $('#ct-start').value = localInput(start);
  $('#ct-end').value = localInput(end);
  $('#ct-invites').value = String(c.invites ?? 0);
  $('#ct-messages').value = String(c.messages ?? 0);
  $('#ct-age').value = String(c.minAccountDays ?? 7);
  $('#ct-prize').value = c.prize ?? '';
  $('#ct-desc').value = c.description ?? '';
  $('#ct-draw-mode').value = c.drawWinners > 0 ? (['auto', 'date'].includes(c.drawMode) ? c.drawMode : 'manual') : 'none';
  $('#ct-draw-winners').value = String(c.drawWinners > 0 ? c.drawWinners : 1);
  // Termin losowania: zapisany albo (przy kopii i nowym evencie) koniec eventu.
  const drawAt = !copy && c.drawMode === 'date' && c.drawAt ? Date.parse(c.drawAt) : end;
  $('#ct-draw-at').value = localInput(drawAt);
  $('#ct-claim-amount').value = String(c.claimAfter?.amount ?? 0);
  $('#ct-claim-unit').value = c.claimAfter?.unit ?? 'd';
  $('#ct-announce-mode').value = c.announce !== false ? (c.announceResults !== false ? 'both' : 'start') : c.announceResults !== false ? 'results' : 'none';
  ctLook = { color: c.color ?? '', color2: c.color2 ?? '', banner: c.banner ?? '' };
  ctPreview();
  ctSyncForm();
}
// Podgląd opisu tak, jak wygląda na stronie rankingu.
function ctPreview() {
  const text = $('#ct-desc').value.trim();
  $('#ct-desc-preview').hidden = !text;
  $('#ct-desc-preview').innerHTML = text ? richText(text) : '';
}
function ctReset() {
  ctEditId = null;
  const start = evDefaultStart();
  ctFill({ name: '', startsAt: new Date(start).toISOString(), endsAt: new Date(start + 7 * DAY).toISOString(), invites: 3, messages: 0, minAccountDays: 7 });
}

function renderContests() {
  const cfg = state.draft?.contests;
  if (!cfg) return;
  const list = ctList();
  if ((ctEditId && !list.some((c) => c.id === ctEditId)) || !$('#ct-start').value) ctReset();
  $('#ct-site-link').href = new URL('event', location.href).href;
  const lv = state.draft.levels;
  const warn = [];
  if (cfg.enabled && list.some((c) => c.messages > 0 && Date.parse(c.endsAt) > Date.now()) && !(lv.enabled && lv.message.enabled)) {
    warn.push('<strong>Wiadomości nie będą liczone</strong> - eventy liczą je tak jak XP za wiadomości. Włącz poziomy i XP za wiadomości (zakładka Poziomy).');
  }
  if (cfg.enabled && list.some((c) => c.invites > 0 && Date.parse(c.endsAt) > Date.now()) && state.guild.bot && state.guild.bot.membersIntent === false) {
    warn.push('<strong>Potrzebna intencja „Server Members”</strong> - bot włącza ją sam po zapisaniu ustawień; bez niej nie zobaczy wejść z zaproszeń.');
  }
  if (cfg.enabled && cfg.announceChannelId && state.guild.bot?.missingPing?.length) {
    warn.push(`<strong>Bot nie ma uprawnienia „${esc(state.guild.bot.missingPing[0])}”</strong> - ogłoszenia eventów przyjdą bez powiadomienia @everyone.`);
  }
  $('#ct-warning').innerHTML = warn.join('<br>');
  $('#ct-warning').classList.toggle('hidden', !warn.length);
  const now = Date.now();
  $('#ct-list').innerHTML = list.length
    ? list
        .map((c, i) => {
          const [label, cls] = evStatus(c, now);
          const id = esc(c.id);
          return `<div class="ev-item ${cls}${c.id === ctEditId ? ' editing' : ''}">
            <div class="ev-main">
              <div><span class="ct-swatch" style="background:linear-gradient(90deg, ${ctColors(c).join(', ')})" title="Kolory eventu"></span><strong>${esc(c.name)}</strong> <span class="ev-status">${label}</span>${c.banner ? ` <span class="muted small" title="Własny baner na stronie eventów">${uiIcon('image')}baner</span>` : ''}</div>
              <div class="muted small">${esc(evDate(Date.parse(c.startsAt)))} - ${esc(evDate(Date.parse(c.endsAt)))}</div>
              <div class="muted small">${uiIcon('target')}Warunek: ${esc(ctRequirement(c))}${c.prize ? ` ${uiIcon('gift')}${esc(c.prize)}` : ''}${c.drawWinners > 0 ? ` ${uiIcon('dice-five')}losowanie: ${c.drawWinners} ${plural(c.drawWinners, ['zwycięzca', 'zwycięzców', 'zwycięzców'])} (${ctDrawWhen(c)})` : ''}${ctClaimText(c) ? ` ${uiIcon('hourglass')}odbiór ${esc(ctClaimText(c))}` : ''}${ctAnnounceNote(c) ? ` ${uiIcon('megaphone')}${ctAnnounceNote(c)}` : ''}</div>
            </div>
            <div class="ev-actions">
              <button type="button" class="btn ghost small" data-ct-people="${id}">Zapisani</button>
              <button type="button" class="btn ghost small" data-ct-edit="${id}">Edytuj</button>
              <button type="button" class="btn ghost small" data-ct-dup="${id}" title="Nowy event z tymi samymi ustawieniami">Duplikuj</button>
              ${cls !== 'done' ? `<button type="button" class="btn ghost small" data-ct-announce="${id}" title="Zwykłe ogłoszenie z @everyone na kanale ogłoszeń o eventach">Ogłoś teraz</button>` : c.drawWinners > 0 ? `<button type="button" class="btn ghost small" data-ct-announce="${id}" data-results="1" title="Zwycięzcy ostatniego losowania z @everyone na kanale ogłoszeń o eventach">Ogłoś zwycięzców</button>` : ''}
              ${cls === 'live' ? `<button type="button" class="btn ghost small" data-ct-end="${id}">Zakończ teraz</button>` : ''}
              <button type="button" class="btn danger small" data-ct-del="${i}">Usuń</button>
            </div>
          </div>`;
        })
        .join('')
    : '<span class="muted small">Brak eventów - dodaj pierwszy obok. Strona eventów (i pasek z linkiem w rankingu) pokaże go, gdy będzie zaplanowany.</span>';
}

// Czy działa „Zaloguj przez Discord” na stronie (adres strony musi być na liście Redirects aplikacji).
async function loadContestOauth() {
  const box = $('#ct-oauth');
  let data;
  try {
    data = await api('/contests');
  } catch {
    box.innerHTML = '';
    return;
  }
  const o = data.oauth;
  const steps = `Wejdź na <a href="https://discord.com/developers/applications" target="_blank" rel="noopener">Discord Developer Portal</a> → aplikacja bota → <strong>OAuth2</strong> → <strong>Redirects</strong> → <strong>Add Redirect</strong>, wklej <code class="copyable" title="Kliknij, żeby skopiować">${esc(o.redirectUri)}</code> i kliknij <strong>Save Changes</strong>. Potem kliknij <button type="button" class="btn small" data-oauth-recheck>Sprawdź teraz</button> - logowanie włączy się od razu (sama strona też to wykryje w ciągu minuty).`;
  const viaRanking = o.registered === true && o.using && !/\/event(\.html)?$/.test(o.using);
  box.innerHTML = o.registered === true
    ? `<p class="ct-oauth-ok">${uiIcon('check-circle')}<strong>Logowanie przez Discord działa</strong> - na stronie eventów jest przycisk „Zaloguj przez Discord”.${viaRanking ? ` Discord wraca na adres strony rankingu, a ta od razu przekierowuje na eventy. Możesz dodać w Redirects też <code class="copyable" title="Kliknij, żeby skopiować">${esc(o.redirectUri)}</code> - wtedy Discord wróci prosto na stronę eventów.` : ''}</p>`
    : `<div class="banner warn"><strong>Logowanie przez Discord nie jest jeszcze włączone.</strong> Discord nie pozwala botowi dopisać adresu strony samemu - zrób to raz: ${steps}${o.registered === null ? ' (Bot nie mógł sprawdzić listy - jeśli adres już jest, wszystko działa.)' : ''} Do tego czasu osoby łączą konto komendą <code>/polacz</code>.</div>`;
}

async function loadContestPeople(id) {
  ctPeopleId = id;
  const card = $('#ct-people-card');
  const c = ctList().find((x) => x.id === id);
  card.hidden = false;
  $('#ct-people-title').textContent = `Zapisani - ${c?.name ?? 'event'}`;
  $('#ct-people').innerHTML = '<tbody><tr><td class="muted">Wczytywanie…</td></tr></tbody>';
  let data;
  try {
    data = await api(`/contests/${encodeURIComponent(id)}`);
  } catch (error) {
    $('#ct-people').innerHTML = `<tbody><tr><td class="muted">${esc(/Nie ma takiego eventu/.test(error.message) ? 'Ten event nie jest jeszcze zapisany - zapisz zmiany (przycisk na dole ekranu), wtedy zobaczysz zapisanych.' : error.message)}</td></tr></tbody>`;
    return;
  }
  if (ctPeopleId !== id) return;
  const ct = data.contest;
  const inCount = data.entries.filter((p) => p.reached).length;
  const drawBtn = $('#ct-draw-btn');
  drawBtn.hidden = !(ct.drawWinners > 0) || ct.status === 'upcoming';
  drawBtn.innerHTML = uiIcon('dice-five') + (data.draw ? 'Losuj ponownie' : 'Losuj zwycięzców');
  drawBtn.dataset.redo = data.draw ? '1' : '';
  $('#ct-draw-note').hidden = !data.draw;
  if (data.draw) $('#ct-draw-note').textContent = `Ostatnie losowanie: ${shortDate(data.draw.at)} (${data.draw.by ? `losował(a): ${data.draw.by}` : 'samo po końcu eventu'}) - wśród ${data.draw.pool} ${data.draw.pool === 1 ? 'osoby, która się dostała' : `${plural(data.draw.pool, ['osoby', 'osób', 'osób'])}, które się dostały`}.`;
  $('#ct-people-note').textContent = `${data.entries.length} ${plural(data.entries.length, ['osoba zapisana', 'osoby zapisane', 'osób zapisanych'])}, ${inCount} ${plural(inCount, ['dostała się', 'dostały się', 'dostało się'])}. Warunek: ${ctRequirement(ct)}. Postęp liczy się na bieżąco - gdy zaproszona osoba wyjdzie z serwera, spada.`;
  const who = (p) => `${esc(p.displayName && p.displayName !== p.userTag ? `${p.displayName} (${p.userTag})` : p.userTag ?? 'nieznana osoba')}<span class="note">${esc(p.userId)}${p.hidden ? ' · ukryta na stronie' : ''}</span>`;
  const progress = (p) =>
    [ct.invites > 0 ? `${p.invites}/${ct.invites} zaproszeń` : '', ct.messages > 0 ? `${p.messages}/${ct.messages} wiadomości` : ''].filter(Boolean).join('<br>');
  $('#ct-people').innerHTML = data.entries.length
    ? `<thead><tr><th>#</th><th>Osoba</th><th>Postęp</th><th>Status</th><th>Zapisał(a) się</th><th></th></tr></thead><tbody>${data.entries
        .map(
          (p) => `<tr>
            <td data-label="#">${p.rank}</td>
            <td data-label="Osoba">${p.won ? uiIcon('trophy') : ''}${who(p)}</td>
            <td data-label="Postęp">${progress(p)}</td>
            <td data-label="Status">${p.won ? `${uiIcon('trophy')}wylosowany(-a)<br>` : ''}${p.reached ? `${uiIcon('check-circle')}dostał(a) się${p.qualifiedAt ? `<span class="note">${esc(shortDate(p.qualifiedAt))}</span>` : ''}` : ct.status === 'upcoming' ? `${uiIcon('hourglass')}czeka na start` : `${uiIcon('hourglass')}w trakcie`}</td>
            <td data-label="Zapisał(a) się">${esc(shortDate(p.joinedAt))}</td>
            <td><button type="button" class="btn danger small" data-ct-kick="${esc(p.userId)}" title="Usuń z eventu (np. za oszukiwanie)">Usuń</button></td>
          </tr>`,
        )
        .join('')}</tbody>`
    : '<tbody><tr><td class="muted">Nikt jeszcze się nie zapisał.</td></tr></tbody>';
}

for (const sel of ['#ct-invites', '#ct-messages', '#ct-draw-mode']) {
  $(sel).addEventListener('input', ctSyncForm);
  $(sel).addEventListener('change', ctSyncForm);
}
$('#ct-desc').addEventListener('input', ctPreview);
$('#ct-name').addEventListener('input', ctSyncLook);
// Kolory: wybranie koloru = własny motyw; „Domyślne kolory” wraca do kolorów typu eventu.
$('#ct-color').addEventListener('input', (event) => {
  ctLook.color = event.target.value.toLowerCase();
  ctSyncLook();
});
$('#ct-color2').addEventListener('input', (event) => {
  ctLook.color2 = event.target.value.toLowerCase();
  ctSyncLook();
});
$('#ct-theme-reset').addEventListener('click', () => {
  ctLook.color = '';
  ctLook.color2 = '';
  ctSyncLook();
});
// Baner: w pełnej jakości (do 3 MB bez zmian, większy przeliczany do WebP, najwyżej 3840 px), wgrany do bota;
// event zapisuje jego adres. GIF zostaje bez zmian (animacja).
$('#ct-banner-file').addEventListener('change', async (event) => {
  const file = event.target.files?.[0];
  event.target.value = '';
  if (!file) return;
  const btn = $('#ct-banner-btn');
  btn.classList.add('busy');
  btn.firstChild.textContent = 'Wgrywanie…';
  try {
    const data = file.type === 'image/gif' ? await siBannerData(file) : (await siteImageData(file, 'bannerEvents')).data;
    const { url } = await api('/contests/banner', { method: 'POST', body: JSON.stringify({ data }) });
    ctLook.banner = url;
    toast('Wgrano baner - kliknij „Dodaj event” / „Zapisz zmiany eventu”, a potem zapisz ustawienia.');
  } catch (error) {
    toast(error.message, 'error');
  } finally {
    btn.classList.remove('busy');
    ctSyncLook();
  }
});
$('#ct-banner-del').addEventListener('click', () => {
  ctLook.banner = '';
  ctSyncLook();
});
$('#ct-desc-preview').addEventListener('click', (event) => event.target.closest('.spoiler')?.classList.add('on'));
// Emoji, którego nie ma na serwerze (albo literówka w id) → sama nazwa, zamiast pustego obrazka.
$('#ct-desc-preview').addEventListener('error', (event) => {
  const img = event.target;
  if (img.matches?.('img.emoji')) img.replaceWith(Object.assign(document.createElement('span'), { className: 'emoji-fallback', textContent: img.alt }));
}, true);
// Pasek formatowania: zaznaczony tekst dostaje znaczniki (albo wstawia się pusta para), linie - prefiks.
$('#ct-desc-tools').addEventListener('click', (event) => {
  const btn = event.target.closest('button');
  if (!btn) return;
  const area = $('#ct-desc');
  const { selectionStart: a, selectionEnd: b, value } = area;
  const picked = value.slice(a, b);
  let insert;
  let caret;
  if (btn.dataset.md) {
    const mark = btn.dataset.md;
    // Zaznaczone razem ze znacznikami (np. „**tekst**”) → zdejmij je.
    const wrapped = picked.length > 2 * mark.length && picked.startsWith(mark) && picked.endsWith(mark) && !(mark === '*' && picked.startsWith('**'));
    if (wrapped) {
      insert = picked.slice(mark.length, -mark.length);
      caret = [a, a + insert.length];
    } else {
      insert = `${mark}${picked || 'tekst'}${mark}`;
      caret = [a + mark.length, a + mark.length + (picked || 'tekst').length];
    }
  } else if (btn.dataset.mdLine) {
    // Całe linie z zaznaczenia (albo ta, w której stoi kursor); drugi klik zdejmuje prefiks.
    const prefix = btn.dataset.mdLine;
    const lineStart = a === 0 ? 0 : value.lastIndexOf('\n', a - 1) + 1;
    const end = b > a && value[b - 1] === '\n' ? b - 1 : b;
    const nl = value.indexOf('\n', end);
    const lineEnd = nl === -1 ? value.length : nl;
    const lines = (value.slice(lineStart, lineEnd) || 'tekst').split('\n');
    const on = lines.every((l) => l.startsWith(prefix));
    insert = lines.map((l) => (on ? l.slice(prefix.length) : `${prefix}${l}`)).join('\n');
    area.setRangeText(insert, lineStart, lineEnd, 'end');
    area.focus();
    ctPreview();
    return;
  } else {
    insert = `[${picked || 'tekst linku'}](https://)`;
    caret = [a + insert.length - 9, a + insert.length - 1];
  }
  area.setRangeText(insert, a, b, 'end');
  area.focus();
  if (caret) area.setSelectionRange(caret[0], caret[1]);
  ctPreview();
});
$('#ct-draw-btn').addEventListener('click', async () => {
  if (!ctPeopleId) return;
  const btn = $('#ct-draw-btn');
  // Zwycięzców bot od razu ogłasza z @everyone, jeśli event ma to włączone (zapisana wersja) i jest kanał ogłoszeń.
  const saved = (state.config?.contests?.list ?? []).find((x) => x.id === ctPeopleId);
  const channelId = state.config?.contests?.announceChannelId;
  const loud = saved && saved.announceResults !== false && channelId;
  const where = loud ? ` Bot ogłosi zwycięzców z @everyone na #${state.guild.channels.find((x) => x.id === channelId)?.name ?? channelId}.` : '';
  if (btn.dataset.redo ? !confirm(`Losować jeszcze raz? Nowi zwycięzcy zastąpią poprzednich.${where}`) : loud && !confirm(`Losować zwycięzców?${where}`)) return;
  btn.disabled = true;
  try {
    const { result } = await api(`/contests/${encodeURIComponent(ctPeopleId)}/draw`, { method: 'POST' });
    toast(result.winners.length ? `Wylosowano: ${result.winners.map((w) => w.displayName ?? w.userTag ?? w.userId).join(', ')}` : 'Nikt nie spełnił warunku - nie było kogo losować.');
  } catch (error) {
    toast(error.message, 'error');
  }
  btn.disabled = false;
  loadContestPeople(ctPeopleId);
});
$('#ct-cancel').addEventListener('click', () => {
  ctReset();
  renderContests();
});
$('#ct-oauth').addEventListener('click', async (event) => {
  const recheck = event.target.closest('[data-oauth-recheck]');
  if (recheck) {
    recheck.disabled = true;
    recheck.textContent = 'Sprawdzam…';
    await loadContestOauth();
    if ($('#ct-oauth .ct-oauth-ok')) toast('Logowanie przez Discord działa!');
    else toast('Adresu jeszcze nie ma na liście Redirects - sprawdź, czy kliknąłeś Save Changes.', 'error');
    return;
  }
  const code = event.target.closest('code.copyable');
  if (!code) return;
  try {
    await navigator.clipboard.writeText(code.textContent);
    toast('Skopiowano adres - wklej go w Redirects.');
  } catch {
    toast('Zaznacz adres i skopiuj go ręcznie.', 'error');
  }
});
$('#ct-add').addEventListener('click', () => {
  const start = Date.parse($('#ct-start').value);
  const end = Date.parse($('#ct-end').value);
  const invites = ctInt('#ct-invites', 0, 1000, 0);
  const messages = ctInt('#ct-messages', 0, 1_000_000, 0);
  if (!invites && !messages) return toast('Ustaw warunek - ile osób zaprosić albo ile wiadomości napisać.', 'error');
  if (!Number.isFinite(start) || !Number.isFinite(end)) return toast('Podaj początek i koniec eventu.', 'error');
  if (end <= start) return toast('Koniec musi być po początku.', 'error');
  if (end - start > 92 * DAY) return toast('Event może trwać najwyżej 92 dni.', 'error');
  const list = [...ctList()];
  const editing = ctEditId ? list.findIndex((c) => c.id === ctEditId) : -1;
  if (end <= Date.now() && editing < 0) return toast('Ten termin już minął.', 'error');
  const drawMode = $('#ct-draw-mode').value;
  const drawAt = Date.parse($('#ct-draw-at').value);
  if (drawMode === 'date') {
    if (!Number.isFinite(drawAt)) return toast('Podaj termin losowania.', 'error');
    if (drawAt < start) return toast('Losowanie może być najwcześniej na starcie eventu.', 'error');
    if (drawAt > end + 92 * DAY) return toast('Losowanie może być najpóźniej 92 dni po końcu eventu.', 'error');
  }
  const claimAmount = ctInt('#ct-claim-amount', 0, 1000, 0);
  const data = {
    name: $('#ct-name').value.replace(/\s+/g, ' ').trim().slice(0, 80) || 'Event',
    startsAt: new Date(start).toISOString(),
    endsAt: new Date(end).toISOString(),
    invites,
    messages,
    minAccountDays: ctInt('#ct-age', 0, 365, 7),
    prize: $('#ct-prize').value.replace(/\s+/g, ' ').trim().slice(0, 200),
    description: $('#ct-desc').value.trim().slice(0, 1500),
    drawWinners: drawMode === 'none' ? 0 : ctInt('#ct-draw-winners', 1, 50, 1),
    drawMode: ['auto', 'date'].includes(drawMode) ? drawMode : 'manual',
    drawAt: drawMode === 'date' ? new Date(drawAt).toISOString() : null,
    claimAfter: claimAmount ? { amount: claimAmount, unit: $('#ct-claim-unit').value } : null,
    announce: ['both', 'start'].includes($('#ct-announce-mode').value),
    announceResults: ['both', 'results'].includes($('#ct-announce-mode').value),
    color: ctLook.color,
    color2: ctLook.color2,
    banner: ctLook.banner,
  };
  let message;
  if (ctEditId) {
    if (editing < 0) {
      ctReset();
      renderContests();
      return toast('Tego eventu już nie ma na liście.', 'error');
    }
    // To samo id: zapisani i ich postęp zostają.
    list[editing] = { ...list[editing], ...data };
    message = 'Zmieniono event - zapisz zmiany (przycisk na dole ekranu).';
  } else {
    if (list.length >= 30) return toast('Za dużo eventów - usuń stare.', 'error');
    list.push({ id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, ...data });
    message = 'Dodano event - zapisz zmiany (przycisk na dole ekranu).';
  }
  setPath(state.draft, 'contests.list', list.sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt)));
  ctReset();
  renderContests();
  markDirty();
  toast(message);
});
$('#ct-list').addEventListener('click', async (event) => {
  // „Ogłoś teraz”: bot ogłasza zapisaną wersję eventu na kanale z zapisanych ustawień.
  const announce = event.target.closest('[data-ct-announce]');
  if (announce) {
    const saved = (state.config?.contests?.list ?? []).find((x) => x.id === announce.dataset.ctAnnounce);
    if (!saved) return toast('Najpierw zapisz zmiany (przycisk na dole ekranu), potem ogłoś event.', 'error');
    const channelId = state.config?.contests?.announceChannelId;
    if (!channelId) return toast('Wybierz kanał ogłoszeń o eventach i zapisz zmiany.', 'error');
    const name = state.guild.channels.find((x) => x.id === channelId)?.name ?? channelId;
    const results = Boolean(announce.dataset.results);
    if (!confirm(`Wysłać ogłoszenie ${results ? 'zwycięzców eventu' : 'eventu'} „${saved.name}” z @everyone na #${name}?`)) return;
    announce.disabled = true;
    try {
      await api(`/contests/${encodeURIComponent(saved.id)}/announce`, { method: 'POST' });
      toast(`Wysłano ogłoszenie ${results ? 'zwycięzców ' : ''}na #${name}.`);
    } catch (error) {
      toast(error.message, 'error');
    } finally {
      announce.disabled = false;
    }
    return;
  }
  const del = event.target.closest('[data-ct-del]');
  if (del) {
    const list = [...ctList()];
    const [removed] = list.splice(Number(del.dataset.ctDel), 1);
    if (!removed || !confirm(`Usunąć event „${removed.name}”? Lista zapisanych zniknie po zapisaniu (można to cofnąć w dzienniku zmian).`)) return;
    setPath(state.draft, 'contests.list', list);
    if (ctEditId === removed.id) ctReset();
    if (ctPeopleId === removed.id) {
      ctPeopleId = null;
      $('#ct-people-card').hidden = true;
    }
    renderContests();
    markDirty();
    return toast('Usunięto event - zapisz zmiany (przycisk na dole ekranu).');
  }
  const btn = event.target.closest('[data-ct-end], [data-ct-edit], [data-ct-dup], [data-ct-people]');
  if (!btn) return;
  const id = btn.dataset.ctEnd ?? btn.dataset.ctEdit ?? btn.dataset.ctDup ?? btn.dataset.ctPeople;
  const c = ctList().find((x) => x.id === id);
  if (!c) return;
  if (btn.dataset.ctPeople) {
    loadContestPeople(id);
    $('#ct-people-card').scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }
  if (btn.dataset.ctEnd) {
    c.endsAt = new Date(Math.max(Date.now(), Date.parse(c.startsAt) + MINUTE)).toISOString();
    if (ctEditId === c.id) ctReset();
    renderContests();
    markDirty();
    return toast('Zapisz zmiany, żeby zakończyć event.');
  }
  if (btn.dataset.ctEdit) {
    ctEditId = c.id;
    ctFill(c);
  } else {
    ctEditId = null;
    ctFill(c, { copy: true });
    toast('Skopiowano ustawienia - sprawdź termin i kliknij „Dodaj event”.');
  }
  renderContests();
  $('#ct-form').scrollIntoView({ behavior: 'smooth', block: 'start' });
  $('#ct-name').focus({ preventScroll: true });
});
$('#ct-people-refresh').addEventListener('click', () => ctPeopleId && loadContestPeople(ctPeopleId));
$('#ct-people').addEventListener('click', async (event) => {
  const btn = event.target.closest('[data-ct-kick]');
  if (!btn || !ctPeopleId || !confirm('Usunąć tę osobę z eventu? Może zapisać się ponownie (postęp liczy się wtedy od nowa).')) return;
  try {
    await api(`/contests/${encodeURIComponent(ctPeopleId)}/entries/${encodeURIComponent(btn.dataset.ctKick)}`, { method: 'DELETE' });
    toast('Usunięto z eventu.');
  } catch (error) {
    toast(error.message, 'error');
  }
  loadContestPeople(ctPeopleId);
});

function addLevelsItem(path, item) {
  setPath(state.draft, `levels.${path}`, [...getPath(state.draft, `levels.${path}`), item]);
  renderLevels();
  markDirty();
}
$('#levels-reward-add').addEventListener('click', () => {
  const level = Math.floor(Number($('#levels-reward-level').value));
  const roleId = $('#levels-reward-role').value;
  if (!(level >= 1) || !roleId) return toast('Podaj poziom i rolę.', 'error');
  addLevelsItem('rewards', { level, roleId });
  state.draft.levels.rewards.sort((a, b) => a.level - b.level);
  renderLevels();
});
$('#levels-rb-add').addEventListener('click', () => {
  const percent = Math.floor(Number($('#levels-rb-percent').value));
  const roleId = $('#levels-rb-role').value;
  if (!(percent >= 1) || !roleId) return toast('Podaj procent i rolę.', 'error');
  addLevelsItem('boosters.roles', { roleId, percent });
});
$('#levels-cb-add').addEventListener('click', () => {
  const percent = Math.floor(Number($('#levels-cb-percent').value));
  const channelId = $('#levels-cb-channel').value;
  if (!(percent >= 1) || !channelId) return toast('Podaj procent i kanał.', 'error');
  addLevelsItem('boosters.channels', { channelId, percent });
});
$('#view-poziomy').addEventListener('click', (event) => {
  const del = event.target.closest('[data-lv-del]');
  if (!del) return;
  const path = `levels.${del.dataset.lvDel}`;
  setPath(state.draft, path, getPath(state.draft, path).filter((_, i) => i !== Number(del.dataset.i)));
  renderLevels();
  markDirty();
});
$('#levels-test').addEventListener('click', async () => {
  if (isDirty()) return toast('Najpierw zapisz zmiany (przycisk na dole ekranu).', 'error');
  const channelId = $('#levels-test-channel').value;
  if (!channelId) return toast('Wybierz kanał testu.', 'error');
  try {
    await api('/levels/test', { method: 'POST', body: JSON.stringify({ channelId }) });
    toast('Wysłano test wiadomości o awansie');
  } catch (error) {
    toast(error.message, 'error');
  }
});

const LEVELS_PAGE = 50;
let levelsOffset = 0;
async function loadLevels() {
  try {
    const search = $('#levels-search').value.trim();
    const { entries, total } = await api(`/levels?limit=${LEVELS_PAGE}&offset=${levelsOffset}&search=${encodeURIComponent(search)}`);
    $('#levels-table').innerHTML = entries.length
      ? `<thead><tr><th>#</th><th>Osoba</th><th>Poziom</th><th>XP</th><th>Wiadomości</th><th>Głosowe</th><th></th></tr></thead><tbody>${entries
          .map((e) => {
            const pct = e.needed ? Math.floor((e.current / e.needed) * 100) : 100;
            return `<tr>
          <td>${e.rank}</td>
          <td><strong>${esc(e.displayName || e.userTag || e.userId)}</strong>${e.hidden ? ` <span title="Ukryty(a) na publicznej stronie rankingu (/prywatnosc)">${uiIcon('eye-slash')}</span>` : ''}${e.displayName && e.userTag && e.displayName !== e.userTag ? ` <small class="muted">(${esc(e.userTag)})</small>` : ''}<span class="note">${esc(e.userId)}</span></td>
          <td>${e.level}</td>
          <td class="xp-bar">${e.xp.toLocaleString('pl-PL')}<div class="xp-progress" title="${e.current} / ${e.needed} XP do kolejnego poziomu"><span style="width:${pct}%"></span></div></td>
          <td>${e.messages.toLocaleString('pl-PL')}</td>
          <td>${e.voiceMinutes.toLocaleString('pl-PL')} min</td>
          <td><button type="button" class="btn ghost small" data-lv-edit="${e.userId}" data-lv-xp="${e.xp}">Zmień XP</button> <button type="button" class="btn danger small" data-lv-reset="${e.userId}">Reset</button></td>
        </tr>`;
          })
          .join('')}</tbody>`
      : '<tr><td class="empty">Nikt jeszcze nie ma XP.</td></tr>';
    $('#levels-page').textContent = total ? `${levelsOffset + 1}-${Math.min(levelsOffset + LEVELS_PAGE, total)} z ${total}` : '';
    $('#levels-prev').disabled = levelsOffset === 0;
    $('#levels-next').disabled = levelsOffset + LEVELS_PAGE >= total;
  } catch (error) {
    toast(error.message, 'error');
  }
}
$('#levels-refresh').addEventListener('click', loadLevels);
$('#levels-search').addEventListener('change', () => {
  levelsOffset = 0;
  loadLevels();
});
$('#levels-prev').addEventListener('click', () => {
  levelsOffset = Math.max(0, levelsOffset - LEVELS_PAGE);
  loadLevels();
});
$('#levels-next').addEventListener('click', () => {
  levelsOffset += LEVELS_PAGE;
  loadLevels();
});
$('#levels-table').addEventListener('click', async (event) => {
  const edit = event.target.closest('[data-lv-edit]');
  const reset = event.target.closest('[data-lv-reset]');
  try {
    if (edit) {
      const value = prompt('Nowe łączne XP tej osoby:', edit.dataset.lvXp);
      if (value === null || !/^\d+$/.test(value.trim())) return;
      await api(`/levels/user/${edit.dataset.lvEdit}`, { method: 'POST', body: JSON.stringify({ mode: 'set', amount: Number(value) }) });
    } else if (reset) {
      if (!confirm('Wyzerować XP i poziom tej osoby? Statystyki zostaną.')) return;
      await api(`/levels/user/${reset.dataset.lvReset}`, { method: 'POST', body: JSON.stringify({ mode: 'reset' }) });
    } else return;
    toast('Zapisano');
    loadLevels();
  } catch (error) {
    toast(error.message, 'error');
  }
});
$('#levels-reset-all').addEventListener('click', async () => {
  if (!confirm('Wyzerować XP i poziomy WSZYSTKICH? Ranking zacznie się od zera (statystyki zostaną). Tego nie da się cofnąć.')) return;
  try {
    const { reset } = await api('/levels/reset-all', { method: 'POST', body: JSON.stringify({ confirm: true }) });
    toast(`Wyzerowano: ${reset}`);
    loadLevels();
  } catch (error) {
    toast(error.message, 'error');
  }
});
$('#levels-import').addEventListener('click', async () => {
  const text = $('#levels-import-text').value;
  if (!text.trim()) return toast('Wklej ranking do zaimportowania.', 'error');
  $('#levels-import').disabled = true;
  try {
    const r = await api('/levels/import', { method: 'POST', body: JSON.stringify({ text }) });
    $('#levels-import-result').textContent = `Zaimportowano: ${r.imported}.${r.notFound.length ? ` Nie znaleziono na serwerze: ${r.notFound.join(', ')}.` : ''}${r.invalid.length ? ` Pominięte linie: ${r.invalid.length}.` : ''}`;
    loadLevels();
  } catch (error) {
    toast(error.message, 'error');
  } finally {
    $('#levels-import').disabled = false;
  }
});

// ---------- Tickety ----------
// Każdy rodzaj ticketu (przycisk w panelu) ma własny formularz: maks. 5 pól w okienku Discorda.
const TICKET_FIELD_KINDS = { short: 'Krótka odpowiedź', long: 'Długi tekst', number: 'Liczba', invite: 'Link do serwera Discord' };

// Starsze rodzaje ticketów miały jedno pole `question` - w edytorze to formularz z jednym długim polem.
function ticketTypeFields(type) {
  if (!Array.isArray(type.fields)) {
    type.fields = type.question ? [{ label: type.question, placeholder: '', kind: 'long', required: true }] : [];
    delete type.question;
  }
  return type.fields;
}

function renderTicketTypes() {
  const types = state.draft.tickets.types;
  $('#ticket-types').innerHTML = types
    .map((t, i) => {
      const fields = Array.isArray(t.fields) ? t.fields : t.question ? [{ label: t.question, placeholder: '', kind: 'long', required: true }] : [];
      return `<div class="ttype" data-ttype="${i}">
        <div class="ttype-row">
          <button type="button" class="btn ghost small emoji-btn" data-emoji-open data-ttype-emoji title="Emoji na przycisku (emoji serwera albo zwykłe)">${t.emoji ? emojiHtml(t.emoji) : 'Emoji'}</button>
          <input type="text" maxlength="80" value="${esc(t.label)}" data-ttype-field="label" aria-label="Napis na przycisku">
          <select data-ttype-field="style" aria-label="Kolor przycisku">${Object.entries(BUTTON_STYLES).map(([v, l]) => `<option value="${v}" ${v === t.style ? 'selected' : ''}>${l}</option>`).join('')}</select>
          <button type="button" class="btn ghost small" data-ttype-del ${types.length <= 1 ? 'disabled' : ''}>Usuń</button>
        </div>
        <div class="tfields">
          <span class="muted small">Formularz przed otwarciem ticketu${fields.length ? '' : ' - brak pól, ticket otwiera się od razu'}</span>
          ${fields
            .map(
              (f, j) => `<div class="tfield" data-tfield="${j}">
            <input type="text" maxlength="45" value="${esc(f.label)}" data-tfield-prop="label" placeholder="Pytanie (maks. 45 znaków)" aria-label="Pytanie">
            <select data-tfield-prop="kind" aria-label="Rodzaj odpowiedzi">${Object.entries(TICKET_FIELD_KINDS).map(([v, l]) => `<option value="${v}" ${v === f.kind ? 'selected' : ''}>${l}</option>`).join('')}</select>
            <label class="toggle small"><input type="checkbox" data-tfield-prop="required" ${f.required !== false ? 'checked' : ''}><span></span>Wymagane</label>
            <button type="button" class="btn ghost small" data-tfield-del aria-label="Usuń pole">Usuń</button>
            <input type="text" maxlength="100" value="${esc(f.placeholder ?? '')}" data-tfield-prop="placeholder" placeholder="Podpowiedź w polu (opcjonalnie, np. https://discord.gg/…)" aria-label="Podpowiedź" class="tfield-hint">
          </div>`,
            )
            .join('')}
          <button type="button" class="btn ghost small" data-tfield-add ${fields.length >= 5 ? 'disabled' : ''}>Dodaj pole</button>
        </div>
        <label class="field"><span>Powitanie w tym rodzaju ticketu (puste = wspólne z ustawień)</span><textarea rows="2" maxlength="1500" data-ttype-field="welcome" placeholder="np. Dzięki za chęć partnerstwa, {uzytkownik}! Sprawdzimy Twój serwer.">${esc(t.welcome ?? '')}</textarea></label>
        <label class="field"><span>Regulamin przed formularzem (puste = bez ekranu regulaminu)</span><textarea rows="5" maxlength="3800" data-ttype-field="rules" placeholder="Osoba zobaczy ten tekst z przyciskami „Akceptuję regulamin” i „Nie akceptuję” - formularz pojawi się dopiero po akceptacji. Możesz użyć **pogrubienia**.">${esc(t.rules ?? '')}</textarea></label>
        <details class="ttype-own">
          <summary>Osobne ustawienia i uprawnienia tego rodzaju (kategoria, obsługa, logi, autor)</summary>
          <p class="muted small">Puste pola używają ustawień ogólnych z karty „Ustawienia”. Dzięki temu np. partnerstwa trafiają do innej kategorii i widzi je inna obsługa niż zgłoszenia.</p>
          <label class="field"><span>Kategoria</span><select data-ttype-field="categoryId">${channelOptions(state.guild.categories, t.categoryId ?? '', 'Jak w ustawieniach ogólnych', '')}</select></label>
          <label class="field"><span>Kategoria archiwum</span><select data-ttype-field="archiveCategoryId">${channelOptions(state.guild.categories, t.archiveCategoryId ?? '', 'Jak w ustawieniach ogólnych', '')}</select></label>
          <label class="field"><span>Kanał logów</span><select data-ttype-field="logChannelId">${channelOptions(state.guild.channels, t.logChannelId ?? '', 'Jak w ustawieniach ogólnych', '#')}</select></label>
          <div class="field"><span>Obsługa tego rodzaju (puste = obsługa z ustawień ogólnych; tylko te role widzą ticket)</span><div data-picker-slot="cfg:tickets.types.${i}.supportRoleIds"></div></div>
          <label class="toggle"><input type="checkbox" data-ttype-field="authorCanClose" ${t.authorCanClose !== false ? 'checked' : ''}><span></span>Autor może zamknąć ticket</label>
          <label class="toggle"><input type="checkbox" data-ttype-field="authorCanAdd" ${t.authorCanAdd !== false ? 'checked' : ''}><span></span>Autor może dodawać osoby</label>
          <label class="toggle"><input type="checkbox" data-ttype-field="authorCanAttach" ${t.authorCanAttach !== false ? 'checked' : ''}><span></span>Autor może wysyłać pliki i linki z podglądem</label>
        </details>
      </div>`;
    })
    .join('');
  $('#add-ticket-type').disabled = types.length >= 5;
  renderPickers();
  const saved = state.ticketPanel?.channelId;
  $('#ticket-panel-channel').innerHTML = channelOptions(state.guild.channels, saved ?? '', '- wybierz kanał -', '#');
}

function onTicketTypeChange(event) {
  const row = event.target.closest('[data-ttype]');
  if (!row) return;
  const type = state.draft.tickets.types[Number(row.dataset.ttype)];
  const field = event.target.dataset.ttypeField;
  const prop = event.target.dataset.tfieldProp;
  if (field) type[field] = event.target.type === 'checkbox' ? event.target.checked : event.target.value;
  else if (prop) {
    const item = ticketTypeFields(type)[Number(event.target.closest('[data-tfield]').dataset.tfield)];
    item[prop] = prop === 'required' ? event.target.checked : event.target.value;
  } else return;
  event.stopPropagation();
  markDirty();
}
$('#ticket-types').addEventListener('input', onTicketTypeChange);
$('#ticket-types').addEventListener('change', onTicketTypeChange);
$('#ticket-types').addEventListener('click', (event) => {
  const row = event.target.closest('[data-ttype]');
  if (!row) return;
  const types = state.draft.tickets.types;
  const type = types[Number(row.dataset.ttype)];
  if (event.target.closest('[data-ttype-emoji]')) {
    openEmojiPicker(event.target.closest('[data-ttype-emoji]'), type.emoji ?? '', (value) => {
      type.emoji = value;
      renderTicketTypes();
      markDirty();
    });
    return;
  }
  if (event.target.closest('[data-ttype-del]')) types.splice(Number(row.dataset.ttype), 1);
  else if (event.target.closest('[data-tfield-add]')) {
    const fields = ticketTypeFields(type);
    if (fields.length >= 5) return;
    fields.push({ label: '', placeholder: '', kind: 'short', required: true });
  } else if (event.target.closest('[data-tfield-del]')) {
    ticketTypeFields(type).splice(Number(event.target.closest('[data-tfield]').dataset.tfield), 1);
  } else return;
  renderTicketTypes();
  markDirty();
});
$('#add-ticket-type').addEventListener('click', () => {
  state.draft.tickets.types.push({ label: 'Nowy ticket', style: 'szary', emoji: '', welcome: '', rules: '', categoryId: '', archiveCategoryId: '', logChannelId: '', supportRoleIds: [], authorCanClose: true, authorCanAdd: true, authorCanAttach: true, fields: [{ label: 'Opisz krótko swoją sprawę', placeholder: '', kind: 'long', required: true }] });
  renderTicketTypes();
  markDirty();
});
// Eventy z klipami: przyciski „Event - nazwa” na wiadomości ticketów (nazwa = napis po „Event - ”, run = pola od-do).
// Skrót w nazwie kanału tak, jak zapisze go bot (małe litery, cyfry, myślniki, do 12 znaków).
const clipShortOf = (text) =>
  String(text ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 12).replace(/-+$/, '');
const clipChannelOf = (e, n) => [e.prefix === 'tkt' ? 'tkt' : 'ticket', clipShortOf(e.short), String(n).padStart(4, '0')].filter(Boolean).join('-');
function clipHint(e) {
  const name = String(e.name ?? '').trim();
  if (!name) return 'Wpisz nazwę - bez niej przycisk się nie pokaże.';
  const role = e.role ? ` · po ✅ rola <b>${esc(roleLabel(e.role).name)}</b>` : '';
  return `Przycisk: <span class="tclip-btn s-${esc(BUTTON_STYLES[e.style] ? e.style : 'niebieski')}">Event - ${esc(name)}</span> · kanały: <code>${esc(clipChannelOf(e, 1))}</code>, <code>${esc(clipChannelOf(e, 2))}</code>… · w okienku: ${e.run !== false ? 'run (od - do), ' : ''}link do klipu albo plik i TikTok (nieobowiązkowo)${role}`;
}
// Rola po akceptacji zgłoszenia: tylko role, które bot może dać (zapisana rola zostaje na liście, nawet gdy jest wyżej
// niż bot albo już jej nie ma - z dopiskiem).
function clipRoleOptions(selected) {
  const roles = state.guild?.roles ?? [];
  const known = roles.some((r) => r.id === selected);
  return `<option value="">bez roli</option>${roles
    .filter((r) => r.assignable || r.id === selected)
    .map((r) => `<option value="${esc(r.id)}" ${r.id === selected ? 'selected' : ''}>${esc(r.name)}${r.assignable ? '' : ' (wyżej niż bot)'}</option>`)
    .join('')}${selected && !known ? `<option value="${esc(selected)}" selected>usunięta rola</option>` : ''}`;
}
function renderTicketClips() {
  const list = state.draft.tickets.clipEvents ?? (state.draft.tickets.clipEvents = []);
  $('#ticket-clips').innerHTML = list.length
    ? list
        .map(
          (e, i) => `<div class="tclip" data-tclip="${i}">
        <label class="tclip-name"><span>Event -</span><input type="text" maxlength="60" value="${esc(e.name ?? '')}" data-tclip-field="name" placeholder="np. Poziomy" aria-label="Nazwa eventu - napis na przycisku po „Event - ”"></label>
        <select data-tclip-field="style" aria-label="Kolor przycisku">${Object.entries(BUTTON_STYLES).map(([v, l]) => `<option value="${v}" ${v === (e.style ?? 'niebieski') ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <label class="toggle"><input type="checkbox" data-tclip-field="run" ${e.run !== false ? 'checked' : ''}><span></span>Run od-do</label>
        <button type="button" class="btn ghost small" data-tclip-del>Usuń</button>
        <div class="tclip-chan">
          <label><span>Skrót w nazwie kanału</span><input type="text" maxlength="12" value="${esc(e.short ?? '')}" data-tclip-field="short" placeholder="np. poz"></label>
          <label><span>Kanał</span><select data-tclip-field="prefix"><option value="ticket" ${e.prefix !== 'tkt' ? 'selected' : ''}>ticket-skrót-numer</option><option value="tkt" ${e.prefix === 'tkt' ? 'selected' : ''}>tkt-skrót-numer</option></select></label>
          <label><span>Rola po akceptacji</span><select data-tclip-field="role" aria-label="Rola dla autora zaakceptowanego zgłoszenia">${clipRoleOptions(e.role ?? '')}</select></label>
        </div>
        <p class="muted small tclip-hint">${clipHint(e)}</p>
      </div>`,
        )
        .join('')
    : '<p class="muted small">Nie ma jeszcze żadnego eventu z klipami - dodaj pierwszy.</p>';
  $('#add-ticket-clip').disabled = list.length >= 10;
}
function onTicketClipChange(event) {
  const row = event.target.closest('[data-tclip]');
  const field = event.target.dataset.tclipField;
  if (!row || !field) return;
  const item = state.draft.tickets.clipEvents[Number(row.dataset.tclip)];
  item[field] = field === 'run' ? event.target.checked : event.target.value;
  row.querySelector('.tclip-hint').innerHTML = clipHint(item);
  event.stopPropagation();
  markDirty();
}
$('#ticket-clips').addEventListener('input', onTicketClipChange);
$('#ticket-clips').addEventListener('change', onTicketClipChange);
$('#ticket-clips').addEventListener('click', (event) => {
  const row = event.target.closest('[data-tclip]');
  if (!row || !event.target.closest('[data-tclip-del]')) return;
  state.draft.tickets.clipEvents.splice(Number(row.dataset.tclip), 1);
  renderTicketClips();
  markDirty();
});
$('#add-ticket-clip').addEventListener('click', () => {
  const list = state.draft.tickets.clipEvents ?? (state.draft.tickets.clipEvents = []);
  if (list.length >= 10) return;
  // id - stały identyfikator eventu: numery ticketów (0001, 0002…) liczą się osobno dla każdego eventu.
  list.push({ id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name: list.some((e) => String(e.name).toLowerCase() === 'poziomy') ? '' : 'Poziomy', run: true, style: 'niebieski', short: '', prefix: 'ticket', role: '' });
  renderTicketClips();
  markDirty();
  const inputs = $('#ticket-clips').querySelectorAll('input[data-tclip-field="name"]');
  inputs[inputs.length - 1]?.focus();
});
$('#ticket-panel-send').addEventListener('click', async () => {
  if (isDirty()) return toast('Najpierw zapisz zmiany (przycisk na dole ekranu).', 'error');
  const channelId = $('#ticket-panel-channel').value;
  if (!channelId) return toast('Wybierz kanał.', 'error');
  $('#ticket-panel-send').disabled = true;
  try {
    const { panel } = await api('/tickets/panel', { method: 'POST', body: JSON.stringify({ channelId }) });
    toast(panel.updated ? 'Panel ticketów zaktualizowany' : 'Panel ticketów wysłany');
    loadTickets();
  } catch (error) {
    toast(error.message, 'error');
  } finally {
    $('#ticket-panel-send').disabled = false;
  }
});

async function loadTickets() {
  try {
    const { tickets, panel } = await api('/tickets');
    state.ticketPanel = panel;
    const channelName = (id) => state.guild.channels.find((c) => c.id === id)?.name ?? id;
    $('#ticket-panel-info').textContent = !panel
      ? 'Panel nie został jeszcze wysłany.'
      : panel.gone
        ? `Wiadomość panelu na #${channelName(panel.channelId)} została usunięta - wyślij panel jeszcze raz.`
        : `Panel jest teraz na #${channelName(panel.channelId)} (wysłany ${relTime(panel.at)}). Po każdym zapisie zmian bot sam go aktualizuje; ponowne wysłanie na ten sam kanał też go tylko zaktualizuje.`;
    if (!$('#ticket-panel-channel').value && panel) $('#ticket-panel-channel').value = panel.channelId;
    const rows = tickets
      .map(
        (t) => `<tr>
          <td><strong>${t.label ? esc(t.label) : `#${String(t.id).padStart(4, '0')}`}</strong>${t.label ? `<span class="note">#${String(t.id).padStart(4, '0')}</span>` : ''}</td>
          <td>${esc(t.userTag ?? t.userId)}<span class="note">${esc(t.userId)}</span></td>
          <td>${esc(t.type ?? '-')}${t.subject ? `<span class="note">${esc(t.subject.slice(0, 80))}</span>` : ''}</td>
          <td><span class="dot ${t.status === 'open' ? 'ok' : 'wait'}"></span>${t.status === 'open' ? 'otwarty' : 'zamknięty'}${t.claimedBy ? '<span class="note">przejęty</span>' : ''}</td>
          <td>${esc(shortDate(t.createdAt))}${t.closedAt ? `<span class="note">zamknięty ${esc(shortDate(t.closedAt))}</span>` : ''}</td>
          <td>${t.status === 'open' ? `<button type="button" class="btn danger small" data-ticket-close="${t.id}">Zamknij</button>` : ''}</td>
        </tr>`,
      )
      .join('');
    $('#tickets-table').innerHTML = tickets.length
      ? `<thead><tr><th>#</th><th>Autor</th><th>Rodzaj / sprawa</th><th>Status</th><th>Otwarty</th><th></th></tr></thead><tbody>${rows}</tbody>`
      : '<tr><td class="empty">Nie było jeszcze żadnych ticketów.</td></tr>';
  } catch (error) {
    toast(error.message, 'error');
  }
}
$('#tickets-refresh').addEventListener('click', loadTickets);
$('#tickets-table').addEventListener('click', async (event) => {
  const id = event.target.closest('[data-ticket-close]')?.dataset.ticketClose;
  if (!id) return;
  const reason = (prompt('Powód zamknięcia ticketu (wymagany). Kanał trafi do archiwum i zniknie dla autora oraz każdego poza obsługą; zapis i powód trafią do logów, w DM do autora i na ten kanał.') ?? '').trim();
  if (!reason) return toast('Bez powodu nie zamknę ticketu.', 'error');
  try {
    await api(`/tickets/${id}/close`, { method: 'POST', body: JSON.stringify({ reason }) });
    toast('Ticket zamknięty');
  } catch (error) {
    toast(error.message, 'error');
  }
  loadTickets();
});

// ---------- Wiadomości (z przyciskami / listą ról) ----------
function blankMessage() {
  return {
    channelId: '',
    content: '',
    embed: { enabled: false, title: '', description: '', color: '#5865F2', image: '', footer: '' },
    roles: { mode: 'none', placeholder: '', multiple: true, items: [] },
  };
}

const roleById = (id) => state.guild.roles.find((r) => r.id === id);

function renderMessageEditor() {
  if (!state.msg) return;
  const { data, editingId } = state.msg;
  $('#msg-editor-title').textContent = editingId ? 'Edycja wysłanej wiadomości' : 'Nowa wiadomość';
  $('#msg-send').textContent = editingId ? 'Zapisz zmiany' : 'Wyślij';
  $('#msg-cancel').classList.toggle('hidden', !editingId);
  $('#msg-channel').innerHTML = channelOptions(state.guild.channels, data.channelId, '- wybierz kanał -', '#');
  $('#msg-channel').disabled = Boolean(editingId);
  $('#msg-content').value = data.content;
  $('#msg-embed-enabled').checked = data.embed.enabled;
  $('#msg-embed-title').value = data.embed.title;
  $('#msg-embed-description').value = data.embed.description;
  $('#msg-embed-color').value = data.embed.color;
  if (/^#[0-9a-f]{6}$/i.test(data.embed.color)) $('#msg-embed-color-picker').value = data.embed.color;
  $('#msg-embed-image').value = data.embed.image;
  $('#msg-embed-footer').value = data.embed.footer;
  $$('input[name="role-mode"]').forEach((el) => (el.checked = el.value === data.roles.mode));
  $('#msg-placeholder').value = data.roles.placeholder;
  $('#msg-multiple').checked = data.roles.multiple;
  renderMessageItems();
  syncMessageSections();
}

function syncMessageSections() {
  const { data } = state.msg;
  $('#msg-embed-fields').classList.toggle('hidden', !data.embed.enabled);
  $('#msg-roles').classList.toggle('hidden', data.roles.mode === 'none');
  $('#msg-select-options').classList.toggle('hidden', data.roles.mode !== 'select');
  renderMessagePreview();
}

function renderMessageItems() {
  const { mode, items } = state.msg.data.roles;
  const assignable = state.guild.roles.filter((r) => r.assignable);
  const roleSelect = (selected) => {
    let html = '<option value="">- wybierz rolę -</option>';
    html += assignable.map((r) => `<option value="${r.id}" ${r.id === selected ? 'selected' : ''}>${esc(r.name)}</option>`).join('');
    if (selected && !assignable.some((r) => r.id === selected)) {
      html += `<option value="${esc(selected)}" selected>${esc(roleById(selected)?.name ?? 'nieznana rola')} (bot nie może jej nadać)</option>`;
    }
    return html;
  };
  const rows = items
    .map(
      (item, i) => `<tr data-item="${i}">
        <td><select data-item-field="roleId" aria-label="Rola">${roleSelect(item.roleId)}</select></td>
        <td class="grow"><div class="emoji-own">
          <button type="button" class="btn ghost small emoji-btn" data-emoji-open data-emoji-item="${i}" title="Emoji przy roli (emoji serwera albo zwykłe)">${item.emoji ? emojiHtml(item.emoji) : 'Emoji'}</button>
          <input type="text" maxlength="80" value="${esc(item.label)}" data-item-field="label" placeholder="${esc(roleById(item.roleId)?.name ?? 'Nazwa roli')}" aria-label="Napis">
        </div></td>
        <td>${
          mode === 'buttons'
            ? `<select data-item-field="style" aria-label="Kolor przycisku">${Object.entries(BUTTON_STYLES).map(([v, l]) => `<option value="${v}" ${v === item.style ? 'selected' : ''}>${l}</option>`).join('')}</select>`
            : `<input type="text" maxlength="100" value="${esc(item.description)}" data-item-field="description" placeholder="Opis (opcjonalnie)" aria-label="Opis">`
        }</td>
        <td><button type="button" class="btn ghost small" data-item-del>Usuń</button></td>
      </tr>`,
    )
    .join('');
  const third = mode === 'buttons' ? 'Kolor' : 'Opis na liście';
  $('#msg-items').innerHTML = `<thead><tr><th>Rola</th><th>Emoji i napis</th><th>${third}</th><th></th></tr></thead>
    <tbody>${rows || '<tr><td colspan="4" class="empty">Dodaj role, które można będzie sobie wybrać.</td></tr>'}</tbody>`;
  $('#msg-add-item').disabled = items.length >= 25;
}

function readMessageForm() {
  const { data } = state.msg;
  data.channelId = $('#msg-channel').value;
  data.content = $('#msg-content').value;
  data.embed.enabled = $('#msg-embed-enabled').checked;
  data.embed.title = $('#msg-embed-title').value;
  data.embed.description = $('#msg-embed-description').value;
  data.embed.color = $('#msg-embed-color').value;
  data.embed.image = $('#msg-embed-image').value.trim();
  data.embed.footer = $('#msg-embed-footer').value;
  data.roles.mode = $('input[name="role-mode"]:checked')?.value ?? 'none';
  data.roles.placeholder = $('#msg-placeholder').value;
  data.roles.multiple = $('#msg-multiple').checked;
}

function onMessageFormChange(event) {
  if (!state.msg) return;
  const el = event.target;
  const row = el.closest('[data-item]');
  if (row && el.dataset.itemField) {
    state.msg.data.roles.items[Number(row.dataset.item)][el.dataset.itemField] = el.value;
    if (el.dataset.itemField === 'roleId') renderMessageItems();
    renderMessagePreview();
    return;
  }
  const modeBefore = state.msg.data.roles.mode;
  readMessageForm();
  if (el.id === 'msg-embed-color' && /^#[0-9a-f]{6}$/i.test(el.value)) $('#msg-embed-color-picker').value = el.value;
  if (state.msg.data.roles.mode !== modeBefore) renderMessageItems();
  syncMessageSections();
}
$('#view-wiadomosci').addEventListener('input', onMessageFormChange);
$('#view-wiadomosci').addEventListener('change', onMessageFormChange);
$('#msg-embed-color-picker').addEventListener('input', (event) => {
  event.stopPropagation();
  $('#msg-embed-color').value = event.target.value.toUpperCase();
  $('#msg-embed-color').dispatchEvent(new Event('input', { bubbles: true }));
});
$('#msg-items').addEventListener('click', (event) => {
  const emojiButton = event.target.closest('[data-emoji-item]');
  if (emojiButton) {
    const item = state.msg.data.roles.items[Number(emojiButton.dataset.emojiItem)];
    openEmojiPicker(emojiButton, item.emoji, (value) => {
      item.emoji = value;
      renderMessageItems();
      renderMessagePreview();
    });
    return;
  }
  const row = event.target.closest('[data-item-del]') && event.target.closest('[data-item]');
  if (!row) return;
  state.msg.data.roles.items.splice(Number(row.dataset.item), 1);
  renderMessageItems();
  renderMessagePreview();
});
$('#msg-add-item').addEventListener('click', () => {
  const used = new Set(state.msg.data.roles.items.map((i) => i.roleId));
  const next = state.guild.roles.find((r) => r.assignable && !used.has(r.id));
  state.msg.data.roles.items.push({ roleId: next?.id ?? '', label: '', description: '', style: 'niebieski', emoji: '' });
  renderMessageItems();
  renderMessagePreview();
});
$('#msg-cancel').addEventListener('click', () => {
  state.msg = { editingId: null, data: blankMessage() };
  renderMessageEditor();
});
$('#msg-send').addEventListener('click', async () => {
  readMessageForm();
  const { editingId, data } = state.msg;
  $('#msg-send').disabled = true;
  try {
    if (editingId) await api(`/messages/${editingId}`, { method: 'PUT', body: JSON.stringify(data) });
    else await api('/messages', { method: 'POST', body: JSON.stringify(data) });
    toast(editingId ? 'Wiadomość zaktualizowana' : 'Wiadomość wysłana');
    if (!editingId) {
      state.msg = { editingId: null, data: { ...blankMessage(), channelId: data.channelId } };
      renderMessageEditor();
    }
    loadSentMessages();
  } catch (error) {
    toast(error.message, 'error');
  } finally {
    $('#msg-send').disabled = false;
  }
});

function renderMessagePreview() {
  const d = state.msg.data;
  const time = new Date().toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
  const avatar = state.status?.bot?.avatar ? `<img src="${esc(state.status.bot.avatar)}" alt="">` : 'EH';
  const name = state.status?.bot?.tag?.split('#')[0] ?? 'Entuzjaści Hopkostki';
  const hasEmbed = d.embed.enabled && (d.embed.title || d.embed.description || d.embed.image);
  const embed = hasEmbed
    ? `<div class="embed" style="border-left-color:${esc(/^#[0-9a-f]{6}$/i.test(d.embed.color) ? d.embed.color : '#5865F2')}">
        <div>
          ${d.embed.title ? `<div class="embed-title">${md(d.embed.title)}</div>` : ''}
          ${d.embed.description ? `<div class="embed-desc">${md(d.embed.description)}</div>` : ''}
          ${/^https:\/\//i.test(d.embed.image) ? `<img class="embed-image" src="${esc(d.embed.image)}" alt="">` : ''}
        </div>
        ${d.embed.footer ? `<div class="embed-footer">${esc(d.embed.footer)}</div>` : ''}
      </div>`
    : '';
  const label = (item) => item.label || roleById(item.roleId)?.name || 'Rola';
  let components = '';
  if (d.roles.mode === 'buttons' && d.roles.items.length) {
    components = `<div class="dc-buttons">${d.roles.items.map((i) => `<span class="dc-button ${esc(i.style)}">${emojiHtml(i.emoji)}${esc(label(i))}</span>`).join('')}</div>`;
  } else if (d.roles.mode === 'select' && d.roles.items.length) {
    components = `<div class="dc-select"><span>${esc(d.roles.placeholder || 'Wybierz role')}</span><i></i></div>
      <div class="dc-options">${d.roles.items.map((i) => `<div>${i.emoji ? `<span class="dc-option-emoji">${emojiHtml(i.emoji)}</span>` : ''}<span><b>${esc(label(i))}</b>${i.description ? `<small>${esc(i.description)}</small>` : ''}</span></div>`).join('')}</div>`;
  }
  const empty = !d.content && !hasEmbed;
  $('#msg-preview').innerHTML = `<div class="msg">
    <div class="msg-avatar">${avatar}</div>
    <div>
      <div class="msg-head"><span class="msg-name">${esc(name)}</span><span class="msg-app">APP</span><span class="msg-time">Dzisiaj o ${time}</span></div>
      ${empty ? '<div class="muted small">Wpisz treść albo włącz embed.</div>' : ''}
      ${d.content ? `<div>${md(d.content)}</div>` : ''}
      ${embed}
      ${components}
    </div>
  </div>`;
}

async function loadSentMessages() {
  try {
    const { messages } = await api('/messages');
    state.sentMessages = messages;
    const channelName = (id) => state.guild.channels.find((c) => c.id === id)?.name ?? id;
    const modeText = (roles) => (roles.mode === 'buttons' ? `przyciski (${roles.items.length})` : roles.mode === 'select' ? `lista (${roles.items.length})` : '-');
    const rows = messages
      .map((m) => {
        const snippet = m.data.content || m.data.embed.title || m.data.embed.description || '';
        return `<tr>
          <td>#${esc(channelName(m.channelId))}</td>
          <td class="reason">${esc(snippet.slice(0, 120))}</td>
          <td>${esc(modeText(m.data.roles))}</td>
          <td>${esc(shortDate(m.updatedAt))}</td>
          <td class="nowrap"><button type="button" class="btn ghost small" data-msg-edit="${m.id}">Edytuj</button>
            <button type="button" class="btn danger small" data-msg-del="${m.id}">Usuń</button></td>
        </tr>`;
      })
      .join('');
    $('#msg-sent').innerHTML = messages.length
      ? `<thead><tr><th>Kanał</th><th>Treść</th><th>Wybór ról</th><th>Zmieniona</th><th></th></tr></thead><tbody>${rows}</tbody>`
      : '<tr><td class="empty">Nie wysłano jeszcze żadnej wiadomości z panelu.</td></tr>';
  } catch (error) {
    toast(error.message, 'error');
  }
}
$('#msg-sent').addEventListener('click', async (event) => {
  const editId = event.target.closest('[data-msg-edit]')?.dataset.msgEdit;
  const delId = event.target.closest('[data-msg-del]')?.dataset.msgDel;
  if (editId) {
    const found = state.sentMessages.find((m) => String(m.id) === editId);
    if (!found) return;
    state.msg = { editingId: found.id, data: { ...blankMessage(), ...clone(found.data) } };
    renderMessageEditor();
    $('#view-wiadomosci').scrollIntoView({ behavior: 'smooth' });
    return;
  }
  if (!delId || !confirm('Usunąć tę wiadomość z Discorda?')) return;
  try {
    await api(`/messages/${delId}`, { method: 'DELETE' });
    toast('Wiadomość usunięta');
    if (String(state.msg?.editingId) === delId) state.msg = { editingId: null, data: blankMessage() };
    renderMessageEditor();
  } catch (error) {
    toast(error.message, 'error');
  }
  loadSentMessages();
});

// ---------- Kopia i historia ustawień ----------
const isPlain = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
// Wczytane ustawienia na wzór obecnych: tylko znane klucze i zgodne typy, tablice w całości (jak w bocie).
function mergeKnown(current, incoming) {
  if (Array.isArray(current)) return Array.isArray(incoming) ? clone(incoming) : clone(current);
  if (!isPlain(current)) return incoming !== undefined && typeof incoming === typeof current ? incoming : current;
  const out = {};
  for (const [key, value] of Object.entries(current)) {
    const next = isPlain(incoming) ? incoming[key] : undefined;
    out[key] = key === 'commandPermissions' && isPlain(next) ? clone(next) : next === undefined ? clone(value) : mergeKnown(value, next);
  }
  return out;
}
function applyToDraft(config, label) {
  state.draft = mergeKnown(state.config, config);
  renderConfigUi();
  renderPreview();
  const changed = Object.keys(state.draft).filter((k) => JSON.stringify(state.draft[k]) !== JSON.stringify(state.config[k]));
  toast(changed.length ? `${label} - zmienione części: ${changed.length}. Sprawdź i zapisz (przycisk na dole ekranu).` : `${label} - bez różnic względem obecnych ustawień.`);
}
function downloadJson(name, data) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(link);
  link.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    link.remove();
  }, 1000);
}
$('#backup-export').addEventListener('click', () => {
  downloadJson(`hopkostki-ustawienia-${new Date().toISOString().slice(0, 10)}.json`, { format: 'hopkostki-config', version: 1, exportedAt: new Date().toISOString(), config: state.config });
  toast('Pobrano kopię ustawień');
});
$('#backup-import').addEventListener('click', () => $('#backup-file').click());
$('#backup-file').addEventListener('change', async (event) => {
  event.stopPropagation();
  const file = event.target.files?.[0];
  event.target.value = '';
  if (!file) return;
  try {
    if (file.size > 2_000_000) throw new Error('Plik jest za duży jak na kopię ustawień.');
    let data;
    try {
      data = JSON.parse(await file.text());
    } catch {
      throw new Error('Nie udało się odczytać pliku - to nie jest poprawny JSON.');
    }
    const config = data?.format === 'hopkostki-config' ? data.config : data;
    if (!isPlain(config) || !('actions' in config || 'levels' in config)) throw new Error('To nie jest kopia ustawień tego bota.');
    applyToDraft(config, `Wczytano kopię${data?.exportedAt ? ` z ${shortDate(Date.parse(data.exportedAt))}` : ''}`);
  } catch (error) {
    toast(error.message, 'error');
  }
});
async function loadHistory() {
  const box = $('#backup-section');
  box.hidden = !state.me?.full;
  if (box.hidden) return;
  try {
    const { items } = await api('/config/history?limit=30');
    $('#history-list').innerHTML = items.length
      ? items
          .map(
            (h) => `<div class="history-item">
          <div class="history-main"><strong>${esc(h.sections.join(', '))}</strong><div class="muted small">${esc(shortDate(h.createdAt))} · ${esc(h.changedBy ?? '-')}</div></div>
          <button type="button" class="btn ghost small" data-history-undo="${h.id}">Cofnij</button>
        </div>`,
          )
          .join('')
      : '<span class="muted small">Jeszcze nic nie zapisano z panelu.</span>';
  } catch (error) {
    $('#history-list').innerHTML = `<span class="muted small">${esc(error.message)}</span>`;
  }
}
$('#history-list').addEventListener('click', async (event) => {
  const button = event.target.closest('[data-history-undo]');
  if (!button) return;
  if (isDirty() && !confirm('Masz niezapisane zmiany. Cofnięcie zastąpi je w tych częściach ustawień. Kontynuować?')) return;
  try {
    const entry = await api(`/config/history/${button.dataset.historyUndo}`);
    const restored = clone(state.draft);
    for (const [key, change] of Object.entries(entry.changes)) restored[key] = change.before;
    applyToDraft(restored, `Cofnięto zmianę z ${shortDate(entry.createdAt)} (${entry.sections.join(', ')})`);
  } catch (error) {
    toast(error.message, 'error');
  }
});

// ---------- Automoderacja: lista słów (format AutoModa Discorda) ----------
function wordList(text) {
  const seen = new Set();
  return String(text ?? '')
    .split(/[\n\r,;]+/)
    .map((w) => w.trim().slice(0, 60))
    .filter((w) => w.replace(/\*/g, '').trim().length >= 2 && !seen.has(w.toLowerCase()) && seen.add(w.toLowerCase()));
}
function renderWordsCount() {
  const el = $('#automod-words');
  if (!el) return;
  const n = wordList(el.value).length;
  $('#automod-words-count').textContent = n ? `${n} ${plural(n, ['słowo', 'słowa', 'słów'])} na liście` : '';
}
$('#automod-words').addEventListener('input', renderWordsCount);
// „Dostosuj do bota”: lista z przecinkami → jedno słowo w linii, bez pustych i powtórzeń (gwiazdki zostają).
$('#automod-words-fix').addEventListener('click', () => {
  const el = $('#automod-words');
  const before = el.value;
  const words = wordList(before);
  el.value = words.join('\n');
  el.dispatchEvent(new Event('input', { bubbles: true }));
  toast(words.length ? `Gotowe: ${words.length} ${plural(words.length, ['słowo', 'słowa', 'słów'])} - zapisz zmiany.` : 'Lista jest pusta.');
});

// ---------- Serwer info ----------
// Wiadomość z informacjami dla społeczności: sekcje (embedy) z rolami, rolami za poziomy i komendami, nad każdą
// opcjonalny baner. Treść i limity Discorda jak w supabase/functions/hopkostki-bot/lib/serverInfo.js.
const SI_KINDS = { roles: 'Role', levels: 'Role za poziomy', commands: 'Komendy', text: 'Tekst' };
const SI_ITEMS = { role: 'Rola', command: 'Komenda', heading: 'Nagłówek', text: 'Tekst' };
const SI_LIMITS = { embeds: 10, total: 6000, description: 4096, sections: 6, items: 40 };
const SI_COMMAND = /^[\p{Ll}\p{N}_-]{1,32}(?: [\p{Ll}\p{N}_-]{1,32}){0,2}$/u;
const SI_BANNER_MAX = 3 * 1024 * 1024;
const si = { posted: null, commands: [], commandIds: {}, guildId: null, uploading: null };
const siInfo = () => state.draft?.serverInfo;
const str = (value) => String(value ?? '');

const SI_KNOWN_COMMANDS = { bump: '947088344167366698' }; // DISBOARD
function siCommand(command, commandId = '') {
  const base = command.split(' ')[0];
  const id = /^\d{15,25}$/.test(commandId) ? commandId : si.commandIds[base] || SI_KNOWN_COMMANDS[base];
  return id ? `</${command}:${id}>` : `\`/${command}\``;
}
const siWithCommands = (text) => str(text).replace(/\{\/([\p{Ll}\p{N}_-]{1,32}(?: [\p{Ll}\p{N}_-]{1,32}){0,2})\}/gu, (_, c) => siCommand(c));
// Element tak, jak zapisze go bot (puste i niepełne pomija) - null, gdy go nie będzie.
function siCleanItem(item) {
  const text = str(item.text).replace(/\r/g, '').trim();
  if (item.kind === 'heading' || item.kind === 'text') return text ? { kind: item.kind, text } : null;
  if (item.kind === 'role') return /^\d{15,25}$/.test(str(item.roleId)) ? { kind: 'role', roleId: item.roleId, text } : null;
  if (item.kind === 'command') {
    const command = str(item.command).trim().toLowerCase().replace(/^\//, '').replace(/\s+/g, ' ');
    return SI_COMMAND.test(command) ? { kind: 'command', command, commandId: str(item.commandId).trim(), text } : null;
  }
  return null;
}
function siItemText(item, bullet) {
  const b = bullet ? `${bullet} ` : '';
  if (item.kind === 'heading') return `**${item.text}**`;
  if (item.kind === 'role') {
    const quoted = siWithCommands(item.text).split('\n').filter((l) => l.trim()).map((l) => `> ${l}`).join('\n');
    return `${b}<@&${item.roleId}>${quoted ? `\n${quoted}` : ''}`;
  }
  if (item.kind === 'command') return `${b}${siCommand(item.command, item.commandId)}${item.text ? ` - ${siWithCommands(item.text)}` : ''}`;
  return siWithCommands(item.text);
}
// Między rolami pusta linia, między komendami nie; nagłówek przylega do pierwszego elementu pod nim.
function siItemsText(items, bullet) {
  return items
    .map((item, i) => {
      const text = siItemText(item, bullet);
      if (!i) return text;
      const prev = items[i - 1];
      const tight = prev.kind === 'heading' ? item.kind !== 'heading' : item.kind === 'command' && prev.kind === 'command';
      return (tight ? '\n' : '\n\n') + text;
    })
    .join('');
}
// Embedy wiadomości ({ banner } albo { title, description }) i problemy z limitami Discorda.
function siBuild(info) {
  const embeds = [];
  const problems = [];
  info.sections.forEach((section, s) => {
    const title = str(section.title).trim();
    const name = title || `sekcja ${s + 1}`;
    const items = section.items.map(siCleanItem);
    const skipped = items.filter((item) => !item).length;
    if (skipped) problems.push(`„${name}”: ${skipped} ${plural(skipped, ['element jest pusty albo niepełny', 'elementy są puste albo niepełne', 'elementów jest pustych albo niepełnych'])} - bot je pominie.`);
    const description = [siWithCommands(str(section.intro).trim()), siItemsText(items.filter(Boolean), info.bullet)].filter(Boolean).join('\n\n');
    const bannerText = str(section.banner).trim();
    const banner = /^https:\/\/\S+$/i.test(bannerText) ? bannerText : '';
    if (bannerText && !banner) problems.push(`„${name}”: link do baneru musi zaczynać się od https://.`);
    if (!title && !description && !banner) return;
    if (description.length > SI_LIMITS.description) problems.push(`„${name}” ma ${description.length} znaków, a embed mieści ${SI_LIMITS.description} - skróć opisy albo podziel sekcję na dwie.`);
    if (banner) embeds.push({ banner });
    if (title || description) embeds.push({ title, description });
  });
  const footer = str(info.footer).trim();
  const total = embeds.reduce((sum, e) => sum + str(e.title).length + str(e.description).length, 0) + (embeds.length ? footer.length : 0);
  if (!embeds.length) problems.push('Wiadomość jest pusta - dodaj sekcję z treścią.');
  if (embeds.length > SI_LIMITS.embeds) problems.push(`Wiadomość ma ${embeds.length} embedów (banery też się liczą), a Discord pozwala na ${SI_LIMITS.embeds}.`);
  if (total > SI_LIMITS.total) problems.push(`Wiadomość ma ${total} znaków, a Discord pozwala na ${SI_LIMITS.total} we wszystkich embedach razem.`);
  return { embeds, problems, total, footer };
}

function renderServerInfoPreview() {
  const info = siInfo();
  if (!info || state.view !== 'serwerinfo') return;
  const { embeds, problems, total, footer } = siBuild(info);
  const color = /^#[0-9a-f]{6}$/i.test(info.color) ? info.color : '#3CC3D6';
  const time = new Date().toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
  $('#si-counter').textContent = `${embeds.length}/${SI_LIMITS.embeds} embedów · ${total}/${SI_LIMITS.total} znaków`;
  $('#si-counter').classList.toggle('over', embeds.length > SI_LIMITS.embeds || total > SI_LIMITS.total);
  $('#si-problems').classList.toggle('hidden', !problems.length);
  $('#si-problems').innerHTML = problems.map((p) => `<div>${uiIcon('warning')}${esc(p)}</div>`).join('');
  const blocks = embeds
    .map((e, i) => {
      const foot = i === embeds.length - 1 && footer ? `<div class="embed-footer">${esc(footer)} • Dzisiaj o ${time}</div>` : '';
      const body = e.banner
        ? `<img class="embed-image" src="${esc(e.banner)}" alt="Baner sekcji" loading="lazy">`
        : `${e.title ? `<div class="embed-title">${md(e.title)}</div>` : ''}${e.description ? `<div class="embed-desc">${md(e.description)}</div>` : ''}`;
      return `<div class="embed si-embed${e.banner ? ' si-banner-embed' : ''}" style="border-left-color:${esc(color)}"><div>${body}</div>${foot}</div>`;
    })
    .join('');
  const avatar = state.status?.bot?.avatar ? `<img src="${esc(state.status.bot.avatar)}" alt="">` : 'EH';
  const name = state.status?.bot?.tag?.split('#')[0] ?? 'Entuzjaści Hopkostki';
  $('#si-preview').innerHTML = `<div class="msg">
    <div class="msg-avatar">${avatar}</div>
    <div class="si-msg-body">
      <div class="msg-head"><span class="msg-name">${esc(name)}</span><span class="msg-app">APP</span><span class="msg-time">Dzisiaj o ${time}</span></div>
      ${blocks || '<div class="muted small">Wiadomość jest pusta.</div>'}
    </div>
  </div>`;
}

const siChannelName = (id) => `#${state.guild.channels.find((c) => c.id === id)?.name ?? id}`;
function renderServerInfoPosted() {
  const info = siInfo();
  if (!info) return;
  const p = si.posted;
  const sameChannel = Boolean(p) && (!info.channelId || info.channelId === p.channelId);
  $('#si-send').textContent = sameChannel ? 'Zaktualizuj wiadomość' : 'Wyślij na kanał';
  $('#si-send-new').classList.toggle('hidden', !p);
  if (!p) {
    $('#si-posted').innerHTML = '<p class="muted small">Wiadomość nie była jeszcze wysłana - ułóż sekcje, zapisz zmiany i kliknij „Wyślij na kanał”.</p>';
    return;
  }
  const link = si.guildId ? ` · <a href="https://discord.com/channels/${esc(si.guildId)}/${esc(p.channelId)}/${esc(p.messageId)}" target="_blank" rel="noopener">otwórz w Discordzie</a>` : '';
  const updated = p.updatedAt && p.updatedAt - p.sentAt > 5000 ? ` · zaktualizowano ${relTime(p.updatedAt)}` : '';
  const moved = sameChannel ? '' : `<span class="note">Wybrany jest inny kanał - „Wyślij na kanał” wyśle nową wiadomość, a stara zostanie na ${esc(siChannelName(p.channelId))}.</span>`;
  $('#si-posted').innerHTML = `<p class="small">${uiIcon('check-circle')}Wysłano na <strong>${esc(siChannelName(p.channelId))}</strong> ${relTime(p.sentAt)}${updated}${link}</p>${moved}`;
}

function siRoleOptions(selected) {
  let html = '<option value="">- wybierz rolę -</option>';
  html += state.guild.roles.map((r) => `<option value="${r.id}" ${r.id === selected ? 'selected' : ''}>${esc(r.name)}</option>`).join('');
  if (selected && !roleById(selected)) html += `<option value="${esc(selected)}" selected>(usunięta rola ${esc(selected)})</option>`;
  return html;
}
const siBannerHtml = (banner) =>
  /^https:\/\/\S+$/i.test(str(banner).trim())
    ? `<div class="si-banner has"><img src="${esc(banner.trim())}" alt="Baner sekcji"></div>`
    : '<div class="si-banner"><div class="si-banner-empty">Bez baneru - wgraj obrazek albo wklej link</div></div>';
function siItemRow(item, i, count) {
  const tools = `<div class="si-item-tools">
      <span class="si-kind">${item.kind === 'role' ? `<span class="role-dot" style="background:${esc(roleLabel(item.roleId).color)}"></span>` : ''}${SI_ITEMS[item.kind] ?? ''}</span>
      <button type="button" class="btn ghost small" data-si-item-move="-1" ${i === 0 ? 'disabled' : ''} title="Wyżej" aria-label="Przesuń wyżej">↑</button>
      <button type="button" class="btn ghost small" data-si-item-move="1" ${i === count - 1 ? 'disabled' : ''} title="Niżej" aria-label="Przesuń niżej">↓</button>
      <button type="button" class="btn ghost small" data-si-item-del title="Usuń" aria-label="Usuń element">${uiIcon('x')}</button>
    </div>`;
  let body;
  if (item.kind === 'role') {
    body = `<select data-si-item-field="roleId" aria-label="Rola">${siRoleOptions(item.roleId)}</select>
      <textarea data-si-item-field="text" rows="2" maxlength="600" placeholder="Opis roli - pokaże się w cytacie pod rolą" aria-label="Opis roli">${esc(item.text)}</textarea>`;
  } else if (item.kind === 'command') {
    body = `<div class="si-command-row">
        <span class="si-slash">/</span>
        <input type="text" data-si-item-field="command" list="si-command-list" maxlength="100" value="${esc(item.command)}" placeholder="np. rank albo przypomnij dodaj" aria-label="Komenda" autocomplete="off" spellcheck="false">
        <input type="text" data-si-item-field="commandId" maxlength="25" value="${esc(item.commandId)}" placeholder="ID (inne boty)" aria-label="ID komendy innego bota" title="Tylko dla komend innych botów (np. /bump z DISBOARD): ID komendy, żeby była klikalna" inputmode="numeric">
      </div>
      <input type="text" data-si-item-field="text" maxlength="200" value="${esc(item.text)}" placeholder="Co robi ta komenda" aria-label="Opis komendy">`;
  } else if (item.kind === 'heading') {
    body = `<input type="text" data-si-item-field="text" maxlength="100" value="${esc(item.text)}" placeholder="Nagłówek (pogrubiony)" aria-label="Nagłówek">`;
  } else {
    body = `<textarea data-si-item-field="text" rows="2" maxlength="1000" placeholder="Dowolny tekst (markdown Discorda)" aria-label="Tekst">${esc(item.text)}</textarea>`;
  }
  return `<div class="si-item kind-${esc(item.kind)}" data-si-item="${i}">${tools}<div class="si-item-body">${body}</div></div>`;
}
function siSectionCard(section, s, total) {
  const items = section.items.map((item, i) => siItemRow(item, i, section.items.length)).join('');
  const uploading = si.uploading === s;
  return `<div class="card si-section" data-si-section="${s}" data-no-search>
    <div class="card-head">
      <h3><span class="si-num">${s + 1}</span><span class="si-title">${md(str(section.title).trim() || SI_KINDS[section.kind] || 'Sekcja')}</span></h3>
      <div class="si-section-tools">
        <select data-si-sec-field="kind" aria-label="Rodzaj sekcji" title="Rodzaj sekcji - „Uzupełnij role z serwera” dopisuje role do sekcji Role i Role za poziomy">${Object.entries(SI_KINDS)
          .map(([value, label]) => `<option value="${value}" ${value === section.kind ? 'selected' : ''}>${label}</option>`)
          .join('')}</select>
        <button type="button" class="btn ghost small" data-si-sec-move="-1" ${s === 0 ? 'disabled' : ''} title="Sekcja wyżej" aria-label="Sekcja wyżej">↑</button>
        <button type="button" class="btn ghost small" data-si-sec-move="1" ${s === total - 1 ? 'disabled' : ''} title="Sekcja niżej" aria-label="Sekcja niżej">↓</button>
        <button type="button" class="btn ghost small" data-si-sec-del>Usuń</button>
      </div>
    </div>
    <label class="field"><span>Tytuł</span><input type="text" data-si-sec-field="title" maxlength="256" value="${esc(section.title)}"></label>
    <label class="field"><span>Wstęp (opcjonalnie)</span><textarea data-si-sec-field="intro" rows="2" maxlength="1500">${esc(section.intro)}</textarea></label>
    <div class="field si-banner-field"><span>Baner nad sekcją</span>
      ${siBannerHtml(section.banner)}
      <div class="si-banner-row">
        <label class="btn ghost small si-upload${uploading ? ' busy' : ''}">${uploading ? 'Wgrywanie…' : section.banner ? 'Zmień obrazek' : 'Wgraj obrazek'}<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" data-si-banner-file hidden ${uploading ? 'disabled' : ''}></label>
        <input type="text" data-si-sec-field="banner" maxlength="500" value="${esc(section.banner)}" placeholder="albo link https://…" aria-label="Link do baneru">
        ${section.banner ? '<button type="button" class="btn ghost small" data-si-banner-clear>Usuń baner</button>' : ''}
      </div>
      <small>Najlepiej szeroki obrazek, np. 1200×300 px (PNG, JPG, WebP albo GIF do 3 MB). Większe panel zmniejsza do 1600 px szerokości.</small>
    </div>
    <div class="si-items">${items || '<p class="muted small">Sekcja jest pusta - dodaj elementy poniżej.</p>'}</div>
    <div class="si-add">
      <span class="muted small">Dodaj:</span>
      <button type="button" class="btn ghost small" data-si-add="role">+ Rola</button>
      <button type="button" class="btn ghost small" data-si-add="command">+ Komenda</button>
      <button type="button" class="btn ghost small" data-si-add="heading">+ Nagłówek</button>
      <button type="button" class="btn ghost small" data-si-add="text">+ Tekst</button>
    </div>
  </div>`;
}
function renderServerInfoSections() {
  const info = siInfo();
  if (!info) return;
  $('#si-sections').innerHTML = info.sections.map((section, s) => siSectionCard(section, s, info.sections.length)).join('');
  $('#si-add-section').disabled = info.sections.length >= SI_LIMITS.sections;
}
function renderServerInfo() {
  if (!state.draft) return;
  if (!siInfo()) {
    $('#si-sections').innerHTML = '<p class="muted">Bot nie ma jeszcze „Serwer info” - odśwież stronę za chwilę.</p>';
    return;
  }
  renderServerInfoSections();
  renderServerInfoPosted();
  renderServerInfoPreview();
}
async function loadServerInfo() {
  try {
    const data = await api('/serverinfo');
    Object.assign(si, { posted: data.posted ?? null, commands: data.commands ?? [], commandIds: data.commandIds ?? {}, guildId: data.guildId ?? null });
    $('#si-command-list').innerHTML = si.commands.map((c) => `<option value="${esc(c.name)}">${esc(stripEmoji(c.description))}</option>`).join('');
    renderServerInfoPosted();
    renderServerInfoPreview();
  } catch (error) {
    toast(error.message, 'error');
  }
}
function siChanged({ editor = false } = {}) {
  if (editor) renderServerInfoSections();
  markDirty();
  renderServerInfoPreview();
}
function siContext(el) {
  const card = el.closest('[data-si-section]');
  if (!card || !siInfo()) return null;
  const s = Number(card.dataset.siSection);
  const row = el.closest('[data-si-item]');
  return { card, s, section: siInfo().sections[s], row, i: row ? Number(row.dataset.siItem) : -1 };
}

const readAsDataUrl = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Nie udało się odczytać pliku.'));
    reader.readAsDataURL(blob);
  });
// Obrazek → data URL dla bota: GIF bez zmian (animacja), reszta zmniejszona do 1600 px szerokości (WebP, gdy się da).
async function siBannerData(file) {
  if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) throw new Error('Wybierz obrazek PNG, JPG, WebP albo GIF.');
  if (file.type === 'image/gif') {
    if (file.size > SI_BANNER_MAX) throw new Error('GIF jest za duży (maks. 3 MB).');
    return readAsDataUrl(file);
  }
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('Nie da się odczytać tego obrazka.');
  }
  const scale = Math.min(1, 1600 / bitmap.width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  for (const [type, quality] of [['image/webp', 0.9], ['image/png'], ['image/jpeg', 0.9], ['image/jpeg', 0.75]]) {
    const url = canvas.toDataURL(type, quality);
    if (url.startsWith(`data:${type};`) && (url.length - url.indexOf(',') - 1) * 0.75 <= SI_BANNER_MAX) return url;
  }
  throw new Error('Obrazek jest za duży nawet po zmniejszeniu (maks. 3 MB).');
}
async function uploadServerInfoBanner(section, s, file) {
  si.uploading = s;
  renderServerInfoSections();
  try {
    const data = await siBannerData(file);
    const { url } = await api('/serverinfo/banner', { method: 'POST', body: JSON.stringify({ data }) });
    section.banner = url;
    toast('Wgrano baner - zapisz zmiany, żeby został w wiadomości.');
  } catch (error) {
    toast(error.message, 'error');
  } finally {
    si.uploading = null;
    siChanged({ editor: true });
  }
}

$('#si-sections').addEventListener('input', (event) => {
  const el = event.target;
  const ctx = siContext(el);
  if (!ctx) return;
  if (el.dataset.siSecField) {
    ctx.section[el.dataset.siSecField] = el.value;
    if (el.dataset.siSecField === 'title') $('.si-title', ctx.card).innerHTML = md(el.value.trim() || SI_KINDS[ctx.section.kind] || 'Sekcja');
  } else if (el.dataset.siItemField && ctx.row) {
    ctx.section.items[ctx.i][el.dataset.siItemField] = el.value;
  } else {
    return;
  }
  siChanged();
});
$('#si-sections').addEventListener('change', (event) => {
  const el = event.target;
  const ctx = siContext(el);
  if (!ctx) return;
  if (el.matches('[data-si-banner-file]')) {
    const file = el.files?.[0];
    el.value = '';
    if (file) uploadServerInfoBanner(ctx.section, ctx.s, file);
    return;
  }
  // Bez przerysowania całego edytora (nie gubimy fokusu): miniatura baneru i kolor kropki roli.
  if (el.dataset.siSecField === 'banner') $('.si-banner', ctx.card).outerHTML = siBannerHtml(ctx.section.banner);
  if (el.dataset.siItemField === 'roleId' && ctx.row) $('.role-dot', ctx.row).style.background = roleLabel(el.value).color;
});
$('#si-sections').addEventListener('click', (event) => {
  const button = event.target.closest('button');
  const ctx = button && siContext(button);
  if (!ctx) return;
  const { sections } = siInfo();
  const { s, section, i } = ctx;
  const data = button.dataset;
  if ('siSecMove' in data) {
    const to = s + Number(data.siSecMove);
    if (to < 0 || to >= sections.length) return;
    [sections[s], sections[to]] = [sections[to], sections[s]];
  } else if ('siSecDel' in data) {
    const count = section.items.length;
    if (!confirm(`Usunąć sekcję „${str(section.title).trim() || SI_KINDS[section.kind]}”${count ? ` razem z ${count} ${plural(count, ['elementem', 'elementami', 'elementami'])}` : ''}?`)) return;
    sections.splice(s, 1);
  } else if ('siItemMove' in data) {
    const to = i + Number(data.siItemMove);
    if (to < 0 || to >= section.items.length) return;
    [section.items[i], section.items[to]] = [section.items[to], section.items[i]];
  } else if ('siItemDel' in data) {
    section.items.splice(i, 1);
  } else if (data.siAdd) {
    if (section.items.length >= SI_LIMITS.items) {
      toast(`Sekcja może mieć najwyżej ${SI_LIMITS.items} elementów.`, 'error');
      return;
    }
    const kind = data.siAdd;
    section.items.push(kind === 'role' ? { kind, roleId: '', text: '' } : kind === 'command' ? { kind, command: '', commandId: '', text: '' } : { kind, text: '' });
    siChanged({ editor: true });
    $(`[data-si-section="${s}"] [data-si-item="${section.items.length - 1}"]`)?.querySelector('select, input, textarea')?.focus();
    return;
  } else if ('siBannerClear' in data) {
    section.banner = '';
  } else {
    return;
  }
  siChanged({ editor: true });
});
$('#si-add-section').addEventListener('click', () => {
  const info = siInfo();
  if (!info || info.sections.length >= SI_LIMITS.sections) return;
  info.sections.push({ id: `sekcja-${Date.now().toString(36)}`, kind: 'text', title: 'Nowa sekcja', intro: '', banner: '', items: [] });
  siChanged({ editor: true });
  $(`[data-si-section="${info.sections.length - 1}"] [data-si-sec-field="title"]`)?.select();
});
$('#si-fill').addEventListener('click', async () => {
  const info = siInfo();
  if (!info) return;
  $('#si-fill').disabled = true;
  try {
    const { sections, added } = await api('/serverinfo/fill', { method: 'POST', body: JSON.stringify({ sections: info.sections }) });
    info.sections = sections;
    siChanged({ editor: true });
    toast(added ? `Dopisano ${added} ${plural(added, ['rolę', 'role', 'ról'])} - sprawdź opisy i zapisz zmiany.` : 'Wszystkie role z serwera już są na liście.');
  } catch (error) {
    toast(error.message, 'error');
  } finally {
    $('#si-fill').disabled = false;
  }
});
async function sendServerInfoMessage(asNew) {
  const info = siInfo();
  if (!info) return;
  if (JSON.stringify(info) !== JSON.stringify(state.config.serverInfo)) {
    toast('Najpierw zapisz zmiany (pasek na dole) - bot wysyła zapisaną wersję.', 'error');
    return;
  }
  const { problems } = siBuild(info);
  const blocking = problems.filter((p) => !p.includes('bot je pominie'));
  if (blocking.length) {
    toast(blocking[0], 'error');
    return;
  }
  const p = si.posted;
  const update = Boolean(p) && !asNew && (!info.channelId || info.channelId === p.channelId);
  if (!update && !info.channelId) {
    toast('Wybierz kanał i zapisz zmiany.', 'error');
    return;
  }
  const where = siChannelName(update ? p.channelId : info.channelId);
  if (!confirm(update ? `Zaktualizować wiadomość „Serwer info” na ${where}?` : `Wysłać wiadomość „Serwer info” na ${where}? Zobaczą ją wszyscy na tym kanale.`)) return;
  const buttons = [$('#si-send'), $('#si-send-new')];
  buttons.forEach((b) => (b.disabled = true));
  try {
    const { result } = await api('/serverinfo/send', { method: 'POST', body: JSON.stringify({ channelId: info.channelId, asNew }) });
    si.posted = { channelId: result.channelId, messageId: result.messageId, sentAt: result.sentAt, updatedAt: result.updatedAt, banners: result.banners };
    renderServerInfoPosted();
    toast(result.action === 'updated' ? 'Zaktualizowano wiadomość na Discordzie' : 'Wysłano wiadomość na Discord');
  } catch (error) {
    toast(error.message, 'error');
  } finally {
    buttons.forEach((b) => (b.disabled = false));
  }
}
$('#si-send').addEventListener('click', () => sendServerInfoMessage(false));
$('#si-send-new').addEventListener('click', () => sendServerInfoMessage(true));

// ---------- Ustawienia → Wygląd strony (ikona i banery stron enho.pl) ----------
// Obrazek idzie do bota w pełnej jakości: plik do 3 MB bez zmian; większy przeliczamy do WebP (najwyżej 3840 px szerokości).
const SITE_DEFAULTS = { icon: 'img/icon.webp', bannerHome: 'img/banner.webp', bannerRanking: 'img/banner.webp', bannerEvents: 'img/banner.webp' };
const SITE_MIN = { icon: [256, 256], bannerHome: [1920, 1080], bannerRanking: [1920, 600], bannerEvents: [1920, 800] };
async function siteImageData(file, key) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('Wybierz obrazek PNG, JPG albo WebP.');
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('Nie da się odczytać tego obrazka.');
  }
  const [minW, minH] = SITE_MIN[key];
  const small = bitmap.width < minW || bitmap.height < minH;
  if (file.size <= SI_BANNER_MAX && bitmap.width <= 3840) {
    bitmap.close?.();
    return { data: await readAsDataUrl(file), small };
  }
  const scale = Math.min(1, 3840 / bitmap.width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  for (const quality of [0.95, 0.9, 0.85, 0.8]) {
    const url = canvas.toDataURL('image/webp', quality);
    if (url.startsWith('data:image/webp;') && (url.length - url.indexOf(',') - 1) * 0.75 <= SI_BANNER_MAX) return { data: url, small };
  }
  throw new Error('Obrazek jest za duży nawet jako WebP (maks. 3 MB).');
}
function renderSiteLook() {
  const site = state.draft?.site ?? {};
  document.querySelectorAll('#site-look [data-site-key]').forEach((slot) => {
    const key = slot.dataset.siteKey;
    slot.querySelector('[data-site-img]').src = site[key] || SITE_DEFAULTS[key];
    slot.querySelector('[data-site-reset]').hidden = !site[key];
  });
}
document.getElementById('site-look').addEventListener('change', async (event) => {
  const input = event.target.closest('[data-site-file]');
  const slot = input?.closest('[data-site-key]');
  const file = input?.files?.[0];
  if (!slot || !file) return;
  const key = slot.dataset.siteKey;
  slot.classList.add('busy');
  try {
    const { data, small } = await siteImageData(file, key);
    const { url } = await api('/site/image', { method: 'POST', body: JSON.stringify({ data }) });
    state.draft.site = { ...(state.draft.site ?? {}), [key]: url };
    const [minW, minH] = SITE_MIN[key];
    toast(small ? `Wgrano, ale obrazek jest mniejszy niż ${minW} × ${minH} px - na dużym ekranie może być rozmyty. Zapisz zmiany.` : 'Wgrano - zapisz zmiany, żeby pojawił się na stronie.');
  } catch (error) {
    toast(error.message, 'error');
  } finally {
    input.value = '';
    slot.classList.remove('busy');
    renderSiteLook();
    markDirty();
  }
});
document.getElementById('site-look').addEventListener('click', (event) => {
  const slot = event.target.closest('[data-site-reset]')?.closest('[data-site-key]');
  if (!slot) return;
  state.draft.site = { ...(state.draft.site ?? {}), [slot.dataset.siteKey]: '' };
  renderSiteLook();
  markDirty();
});

// ---------- Zapis ----------
function isDirty() {
  return state.draft && JSON.stringify(state.draft) !== JSON.stringify(state.config);
}
function markDirty() {
  $('#savebar').classList.toggle('hidden', !isDirty());
}

$('#save').addEventListener('click', async () => {
  $('#save').disabled = true;
  try {
    const { config, intents } = await api('/config', { method: 'PUT', body: JSON.stringify(state.draft) });
    if (intents && state.guild.bot) {
      state.guild.bot = { ...state.guild.bot, membersIntent: intents.members, contentIntent: intents.content, intentsError: intents.error };
    }
    state.config = config;
    state.draft = clone(config);
    renderConfigUi();
    renderPreview();
    toast('Zapisano ustawienia');
    if (state.view === 'ustawienia') loadHistory();
    // Konflikty z Discordem liczone są z zapisanych list - po zapisie sprawdzamy je od nowa.
    if (state.view === 'uprawnienia') loadDiscordCommandPerms();
  } catch (error) {
    toast(error.message, 'error');
  } finally {
    $('#save').disabled = false;
  }
});

$('#discard').addEventListener('click', () => {
  state.draft = clone(state.config);
  renderConfigUi();
  renderPreview();
});

window.addEventListener('beforeunload', (event) => {
  if (isDirty()) event.preventDefault();
});

// ---------- Edytor embedów ----------
function renderEmbedTabs() {
  $('#embed-tabs').innerHTML = Object.keys(ACTION_LABELS)
    .map((action) => {
      const style = state.draft.actions[action];
      return `<button type="button" class="tab ${action === state.embedAction ? 'active' : ''}" data-action="${action}" style="--tab-color:${esc(style.color)}">${ACTION_LABELS[action]}</button>`;
    })
    .join('');
}

function fillEmbedFields() {
  const style = state.draft.actions[state.embedAction];
  $$('[data-embed-field]').forEach((el) => {
    if (document.activeElement !== el) el.value = style[el.dataset.embedField] ?? '';
  });
  if (/^#[0-9a-f]{6}$/i.test(style.color)) $('#embed-color-picker').value = style.color;
}

$('#embed-tabs').addEventListener('click', (event) => {
  const action = event.target.closest('[data-action]')?.dataset.action;
  if (!action) return;
  state.embedAction = action;
  renderEmbedTabs();
  fillEmbedFields();
  renderPreview();
});

$('#embed-color-picker').addEventListener('input', (event) => {
  event.stopPropagation();
  const field = $('[data-embed-field="color"]');
  field.value = event.target.value.toUpperCase();
  field.dispatchEvent(new Event('input', { bubbles: true }));
});

document.addEventListener('focusin', (event) => {
  if (event.target.dataset?.embedField && event.target.dataset.embedField !== 'color') state.lastField = event.target;
});

$('#placeholder-chips').addEventListener('click', (event) => {
  const text = event.target.closest('[data-placeholder]')?.dataset.placeholder;
  const field = state.lastField ?? $('[data-embed-field="description"]');
  if (!text) return;
  const start = field.selectionStart ?? field.value.length;
  const end = field.selectionEnd ?? field.value.length;
  field.value = field.value.slice(0, start) + text + field.value.slice(end);
  field.focus();
  field.setSelectionRange(start + text.length, start + text.length);
  field.dispatchEvent(new Event('input', { bubbles: true }));
});

$('#embed-reset').addEventListener('click', () => {
  state.draft.actions[state.embedAction] = clone(state.defaults.actions[state.embedAction]);
  renderEmbedTabs();
  $$('[data-embed-field]').forEach((el) => (el.value = state.draft.actions[state.embedAction][el.dataset.embedField] ?? ''));
  fillEmbedFields();
  renderPreview();
  markDirty();
});

// Mini-markdown Discorda do podglądu (cytaty „> ”, małe „-# ”, wzmianki, emoji serwera, komendy, pogrubienie…).
function roleMention(id) {
  const role = roleById(id);
  const color = role?.color && role.color !== '#000000' ? role.color : '';
  return `<span class="mention${color ? ' role' : ''}"${color ? ` style="--role:${esc(color)}"` : ''}>@${esc(role?.name ?? 'rola')}</span>`;
}
function md(text) {
  const names = { [SAMPLE.targetId]: SAMPLE.target, [SAMPLE.modId]: SAMPLE.mod };
  const lines = String(text ?? '')
    .split('\n')
    .map((raw) => {
      let line = raw;
      const quote = line.startsWith('> ');
      if (quote) line = line.slice(2);
      const small = line.startsWith('-# ');
      if (small) line = line.slice(3);
      const html = esc(line)
        .replace(/&lt;(a?):(\w+):(\d+)&gt;/g, (_, a, name, id) => `<img class="emoji" alt=":${name}:" src="https://cdn.discordapp.com/emojis/${id}.${a ? 'gif' : 'webp'}?size=48">`)
        .replace(/&lt;@!?(\d+)&gt;/g, (_, id) => `<span class="mention">@${esc(names[id] ?? 'użytkownik')}</span>`)
        .replace(/&lt;@&amp;(\d+)&gt;/g, (_, id) => roleMention(id))
        .replace(/&lt;#(\d+)&gt;/g, (_, id) => `<span class="mention">#${esc(state.guild.channels.find((c) => c.id === id)?.name ?? 'kanał')}</span>`)
        .replace(/&lt;\/([\w -]+):\d+&gt;/g, (_, name) => `<span class="mention">/${esc(name)}</span>`)
        .replace(/&lt;t:(\d+):([a-zA-Z])&gt;/g, (_, ts, style) => `<span class="ts">${style === 'R' ? relTime(ts * 1000) : fullDate(ts * 1000)}</span>`)
        .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
        .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
        .replace(/`([^`]+)`/g, '<code>$1</code>');
      return { quote, html: small ? `<small>${html}</small>` : html };
    });
  // Kolejne linie cytatu w jednym bloku; blok sam zaczyna i kończy linię, więc obok niego bez <br>.
  let out = '';
  lines.forEach((line, i) => {
    const prev = lines[i - 1];
    if (line.quote) {
      out += prev?.quote ? `<br>${line.html}` : `<span class="md-quote">${line.html}`;
      if (!lines[i + 1]?.quote) out += '</span>';
    } else {
      if (i > 0 && !prev.quote) out += '<br>';
      out += line.html;
    }
  });
  return out;
}

const ts = (ms, style) => `<t:${Math.floor(ms / 1000)}:${style}>`;
const withEmoji = (style, text) => {
  const cleaned = String(text ?? '').replace(/\s{2,}/g, ' ').trim();
  return style.emoji ? `${style.emoji} ${cleaned}` : cleaned;
};

// Odzwierciedla supabase/functions/hopkostki-bot/lib/embeds.js - przykładowe dane do podglądu.
function previewData(action) {
  const cfg = state.draft;
  const style = cfg.actions[action];
  const now = Date.now();
  const server = state.status?.guild?.name ?? 'Entuzjaści Hopkostki';
  const brand = 'Entuzjaści Hopkostki';
  const ctx = { duration: null, expiresAt: null, warn: null };
  if (action === 'ban') Object.assign(ctx, { duration: '14 dni', expiresAt: now + 14 * DAY });
  if (action === 'timeout') Object.assign(ctx, { duration: '2 godziny', expiresAt: now + 2 * HOUR });
  if (action === 'warn') {
    ctx.warn = { points: 2, count: 3, total: 5, expiresAt: cfg.warns.expiryDays > 0 ? now + cfg.warns.expiryDays * DAY : null };
  }
  const durationText = ctx.duration ?? (action === 'ban' ? 'Permanentny' : null);
  const vars = {
    uzytkownik: `<@${SAMPLE.targetId}>`,
    nick: SAMPLE.target,
    moderator: `<@${SAMPLE.modId}>`,
    moderatorNick: SAMPLE.mod,
    powod: SAMPLE.reason,
    czas: durationText ?? '-',
    serwer: server,
    sprawa: '#42',
    typ: action === 'ban' ? 'tymczasowo' : '',
  };
  const fill = (text) => String(text ?? '').replace(/\{(\w+)\}/g, (m, key) => (key in vars ? vars[key] : m));
  const stamp = (ms) => `${ts(ms, 'f')}\n${ts(ms, 'R')}`;

  const timeFields = [];
  if (durationText) timeFields.push({ name: '⏱️ Czas trwania', value: `**${durationText}**`, inline: true });
  if (ctx.expiresAt) timeFields.push({ name: '📅 Wygasa', value: stamp(ctx.expiresAt), inline: true });
  const warnFields = (points, totals) => {
    if (!ctx.warn) return [];
    const fields = [];
    if (points) fields.push({ name: '🔢 Punkty', value: `**+${ctx.warn.points}**${totals ? ` (razem **${ctx.warn.total}**)` : ''}`, inline: true });
    if (ctx.warn.expiresAt) fields.push({ name: '⏳ Ostrzeżenie wygasa', value: stamp(ctx.warn.expiresAt), inline: true });
    return fields;
  };
  const issued = { name: '🗓️ Nałożono', value: stamp(now), inline: true };
  const reason = { name: '📝 Powód', value: SAMPLE.reason, code: true };
  const showPoints = cfg.warns.showPointsToUser;

  const channel = {
    content: cfg.mentionTarget ? `<@${SAMPLE.targetId}>` : '',
    author: `${server} • Moderacja`,
    title: withEmoji(style, fill(style.title)),
    description: fill(style.description).trim(),
    fields: [
      { name: '👤 Użytkownik', value: `<@${SAMPLE.targetId}>\n\`${SAMPLE.target}\``, inline: true },
      { name: '🛡️ Moderator', value: `<@${SAMPLE.modId}>`, inline: true },
      ...timeFields,
      issued,
      ...warnFields(showPoints, false),
      reason,
    ],
    footer: `Sprawa #42 • ${brand}`,
    thumb: { placeholder: true },
  };

  const dmFields = [...timeFields, issued, ...warnFields(showPoints, showPoints)];
  if (cfg.dmShowModerator) dmFields.push({ name: '🛡️ Moderator', value: SAMPLE.mod, inline: true });
  dmFields.push(reason);
  if (cfg.appealText && ['ban', 'kick', 'timeout', 'warn'].includes(action)) dmFields.push({ name: '💬 Odwołania', value: cfg.appealText });
  const dm = {
    author: server,
    title: withEmoji(style, fill(style.dmTitle)),
    description: fill(style.dmDescription).trim(),
    fields: dmFields,
    footer: `Sprawa #42 • ${brand}`,
    thumb: state.status?.guild?.icon ? { src: state.status.guild.icon } : { placeholder: true },
  };

  return { color: style.color, channel, dm };
}

// Pola embeda jak w Discordzie: do 3 pól "inline" w rzędzie, pozostałe na całą szerokość.
function fieldsHtml(fields = []) {
  if (!fields.length) return '';
  const items = fields
    .map((f) => {
      const value = f.code ? `<pre class="codeblock">${esc(f.value)}</pre>` : md(f.value);
      return `<div class="embed-field ${f.inline ? 'inline' : ''}"><div class="embed-field-name">${md(f.name)}</div><div class="embed-field-value">${value}</div></div>`;
    })
    .join('');
  return `<div class="embed-fields">${items}</div>`;
}

function thumbHtml(thumb) {
  if (!thumb) return '<div></div>';
  if (thumb.src) return `<div class="embed-thumb"><img src="${esc(thumb.src)}" alt=""></div>`;
  return '<div class="embed-thumb"></div>';
}

function messageHtml({ color, embed, content, slash }) {
  const time = new Date().toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
  const avatar = state.status?.bot?.avatar ? `<img src="${esc(state.status.bot.avatar)}" alt="">` : 'EH';
  const name = state.status?.bot?.tag?.split('#')[0] ?? 'Entuzjaści Hopkostki';
  const icon = state.status?.guild?.icon ? `<img class="embed-author-icon" src="${esc(state.status.guild.icon)}" alt="">` : '';
  return `<div class="msg">
    <div class="msg-avatar">${avatar}</div>
    <div>
      ${slash ? `<div class="msg-reply">↱ <b>${SAMPLE.mod}</b> użył <span class="mention">${slash}</span></div>` : ''}
      <div class="msg-head"><span class="msg-name">${esc(name)}</span><span class="msg-app">APP</span><span class="msg-time">Dzisiaj o ${time}</span></div>
      ${content ? `<div>${md(content)}</div>` : ''}
      <div class="embed" style="border-left-color:${esc(color)}">
        <div>
          ${embed.author ? `<div class="embed-author">${icon}${esc(embed.author)}</div>` : ''}
          <div class="embed-title">${md(embed.title)}</div>
          ${embed.description ? `<div class="embed-desc">${md(embed.description)}</div>` : ''}
          ${fieldsHtml(embed.fields)}
        </div>
        ${thumbHtml(embed.thumb)}
        <div class="embed-footer">${esc(embed.footer)} • Dzisiaj o ${time}</div>
      </div>
    </div>
  </div>`;
}

function renderPreview() {
  if (!state.draft || state.view !== 'embedy') return;
  const data = previewData(state.embedAction);
  $('#preview-channel').innerHTML = messageHtml({
    color: data.color,
    embed: data.channel,
    content: data.channel.content,
    slash: SLASH_NAMES[state.embedAction],
  });
  $('#preview-dm').innerHTML = state.draft.dmUsers
    ? messageHtml({ color: data.color, embed: data.dm })
    : '<p class="muted small">Wysyłanie DM jest wyłączone w ustawieniach.</p>';
}

// ---------- Ostrzeżenia ----------
async function loadWarns() {
  try {
    const data = await api('/warns');
    state.warnUsers = data.users;
    renderWarns();
  } catch (error) {
    toast(error.message, 'error');
  }
}

function lifeBar(w) {
  if (!w.expiresAt) return '<span class="muted small">nie wygasa</span>';
  return `<div class="countdown" data-expires="${w.expiresAt}">${formatCountdown(w.expiresAt - Date.now())}</div>
    <div class="lifebar" title="Wygasa ${esc(fullDate(w.expiresAt))}"><i data-created="${w.createdAt}" data-until="${w.expiresAt}"></i></div>`;
}

function renderWarns() {
  const query = $('#warn-search').value.trim().toLowerCase();
  const users = state.warnUsers.filter((u) => !query || u.userTag?.toLowerCase().includes(query) || u.userId.includes(query));
  const scale = state.config.escalation.rules.at(-1)?.points ?? 10;

  if (!users.length) {
    $('#warn-users').innerHTML = `<p class="empty">${query ? 'Nic nie znaleziono.' : 'Nikt nie ma aktywnych ostrzeżeń.'}</p>`;
    return;
  }
  $('#warn-users').innerHTML = users
    .map((u) => {
      const ratio = u.points / scale;
      const color = ratio >= 1 ? 'var(--red)' : ratio >= 0.5 ? '#f0883e' : 'var(--yellow)';
      const rows = u.warns
        .map(
          (w) => `<div class="warn-row">
            <strong>#${w.id}</strong>
            <span class="badge" style="background:var(--yellow)">${w.points} pkt</span>
            <div class="reason">${esc(w.reason)}<span class="note">od ${esc(w.moderatorTag)} • ${esc(shortDate(w.createdAt))}</span></div>
            <div>${lifeBar(w)}</div>
            <button type="button" class="btn danger small" data-del-warn="${w.id}">Usuń</button>
          </div>`,
        )
        .join('');
      return `<details class="warn-user" data-user="${u.userId}" ${state.openWarnUsers.has(u.userId) ? 'open' : ''}>
        <summary>
          <span class="who">${esc(u.userTag)}</span>
          <code>${esc(u.userId)}</code>
          <span class="muted small">${u.count} ${plural(u.count, ['ostrzeżenie', 'ostrzeżenia', 'ostrzeżeń'])}</span>
          <span class="points">${u.points} pkt</span>
          <span class="severity" title="${u.points}/${scale} pkt"><i style="width:${Math.min(100, ratio * 100)}%;background:${color}"></i></span>
        </summary>
        <div class="warn-list">${rows}</div>
      </details>`;
    })
    .join('');
  tick();
}

$('#warn-search').addEventListener('input', (event) => {
  event.stopPropagation();
  renderWarns();
});
$('#warn-users').addEventListener(
  'toggle',
  (event) => {
    const id = event.target.dataset?.user;
    if (!id) return;
    if (event.target.open) state.openWarnUsers.add(id);
    else state.openWarnUsers.delete(id);
  },
  true,
);
$('#warn-users').addEventListener('click', async (event) => {
  const id = event.target.closest('[data-del-warn]')?.dataset.delWarn;
  if (!id || !confirm(`Usunąć ostrzeżenie #${id}?`)) return;
  try {
    await api(`/warns/${id}`, { method: 'DELETE' });
    toast(`Usunięto ostrzeżenie #${id}`);
    loadWarns();
  } catch (error) {
    toast(error.message, 'error');
  }
});

// ---------- Odwołania od kar ----------
const APPEAL_STATUS = { pending: ['czeka', 'pending'], accepted: ['przyjęte', 'accepted'], rejected: ['odrzucone', 'rejected'] };
async function loadAppeals() {
  try {
    const status = $('#appeal-status').value;
    const data = await api(`/appeals?limit=30${status ? `&status=${status}` : ''}`);
    $('#appeals-pending').hidden = !data.pending;
    $('#appeals-pending').textContent = `${data.pending} czeka`;
    $('#appeals-table').innerHTML = data.items.length
      ? `<thead><tr><th>Sprawa</th><th>Osoba</th><th>Kara</th><th>Odwołanie</th><th>Status</th><th>Data</th></tr></thead><tbody>${data.items
          .map((a) => {
            const [label, cls] = APPEAL_STATUS[a.status] ?? [a.status, ''];
            const link = data.guildId && a.channelId && a.messageId ? `<a class="note" href="https://discord.com/channels/${esc(data.guildId)}/${esc(a.channelId)}/${esc(a.messageId)}" target="_blank" rel="noopener">otwórz w Discordzie</a>` : '';
            const decided = a.decidedTag ? `<span class="note">${esc(a.decidedTag)}${a.undoResult ? ` · ${esc(a.undoResult)}` : ''}</span>` : '';
            return `<tr>
          <td><strong>#${a.caseId}</strong></td>
          <td>${esc(a.userTag ?? a.userId)}<span class="note">${esc(a.userId)}</span></td>
          <td>${caseBadge({ type: a.caseType })}<span class="note">${esc(a.caseReason ?? '')}</span></td>
          <td class="reason">${esc(a.text)}${a.decisionNote ? `<span class="note">Odpowiedź: ${esc(a.decisionNote)}</span>` : ''}</td>
          <td><span class="appeal-status ${cls}">${esc(label)}</span>${decided}${link}</td>
          <td>${esc(shortDate(a.createdAt))}</td>
        </tr>`;
          })
          .join('')}</tbody>`
      : '<tr><td class="empty">Brak odwołań.</td></tr>';
  } catch (error) {
    toast(error.message, 'error');
  }
}
$('#appeal-status').addEventListener('change', (event) => {
  event.stopPropagation();
  loadAppeals();
});

// ---------- Sprawy ----------
async function loadCases() {
  const params = new URLSearchParams({
    page: state.casesPage,
    limit: 25,
    user: $('#case-search').value.trim(),
    type: $('#case-type').value,
  });
  try {
    const data = await api(`/cases?${params}`);
    $('#cases-table').innerHTML = casesTable(data.items);
    const pages = Math.max(1, Math.ceil(data.total / data.limit));
    $('#cases-pager').innerHTML = `
      <button type="button" class="btn ghost small" data-page="${data.page - 1}" ${data.page <= 1 ? 'disabled' : ''}>← Nowsze</button>
      <span class="muted small">Strona ${data.page} z ${pages} • ${data.total} spraw</span>
      <button type="button" class="btn ghost small" data-page="${data.page + 1}" ${data.page >= pages ? 'disabled' : ''}>Starsze →</button>`;
  } catch (error) {
    toast(error.message, 'error');
  }
}
let caseSearchTimer = null;
$('#case-search').addEventListener('input', (event) => {
  event.stopPropagation();
  clearTimeout(caseSearchTimer);
  caseSearchTimer = setTimeout(() => {
    state.casesPage = 1;
    loadCases();
  }, 300);
});
$('#case-type').addEventListener('change', (event) => {
  event.stopPropagation();
  state.casesPage = 1;
  loadCases();
});
$('#cases-pager').addEventListener('click', (event) => {
  const page = event.target.closest('[data-page]')?.dataset.page;
  if (!page) return;
  state.casesPage = Number(page);
  loadCases();
});

// ---------- Tymczasowe bany ----------
async function loadBans() {
  try {
    const { bans } = await api('/tempbans');
    const rows = bans
      .map(
        (b) => `<tr>
          <td><strong>${esc(b.userTag)}</strong><span class="note">${esc(b.userId)}</span></td>
          <td><div class="countdown" data-expires="${b.expiresAt}">${formatCountdown(b.expiresAt - Date.now())}</div><span class="note">${esc(fullDate(b.expiresAt))}</span></td>
          <td>#${b.caseId}</td>
          <td><button type="button" class="btn success small" data-unban="${esc(b.userId)}">Odbanuj teraz</button></td>
        </tr>`,
      )
      .join('');
    $('#bans-table').innerHTML = bans.length
      ? `<thead><tr><th>Użytkownik</th><th>Pozostało</th><th>Sprawa</th><th></th></tr></thead><tbody>${rows}</tbody>`
      : '<tr><td class="empty">Brak aktywnych tymczasowych banów.</td></tr>';
  } catch (error) {
    toast(error.message, 'error');
  }
}
$('#bans-table').addEventListener('click', async (event) => {
  const userId = event.target.closest('[data-unban]')?.dataset.unban;
  if (!userId || !confirm('Zdjąć tego bana teraz?')) return;
  try {
    await api(`/tempbans/${userId}/unban`, { method: 'POST' });
    toast('Ban zdjęty');
  } catch (error) {
    toast(error.message, 'error');
  }
  loadBans();
});

// ---------- Odliczanie (co sekundę) ----------
function tick() {
  const now = Date.now();
  let expired = false;
  $$('[data-expires]').forEach((el) => {
    const left = Number(el.dataset.expires) - now;
    el.textContent = formatCountdown(left);
    if (left <= 0) expired = true;
  });
  $$('[data-until]').forEach((el) => {
    const created = Number(el.dataset.created);
    const until = Number(el.dataset.until);
    const left = Math.max(0, Math.min(1, (until - now) / (until - created)));
    el.style.width = `${(left * 100).toFixed(2)}%`;
  });
  // Bot sprawdza wygasanie co 30 s - po chwili odświeżamy listę.
  if (expired && !state.reloadPending) {
    state.reloadPending = true;
    setTimeout(() => {
      state.reloadPending = false;
      if (state.view === 'ostrzezenia') loadWarns();
      if (state.view === 'bany') loadBans();
    }, 35_000);
  }
}

// ---------- Wyszukiwarka ustawień ----------
// Szuka w tytułach kart, podpisach pól i przełącznikach wszystkich zakładek (bez wielkości liter i polskich
// znaków); wynik otwiera zakładkę, przewija do pola i je podświetla. Skrót: „/”.
const normText = (text) => String(text ?? '').toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
const search = { index: null, results: [], active: 0 };
function buildSearchIndex() {
  const items = [];
  for (const section of $$('section.view')) {
    const view = section.id.replace(/^view-/, '');
    const viewName = viewLabel(view);
    const add = (el, text, title, kind) => {
      const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
      if (!clean || clean.length > 160) return;
      if (items.some((i) => i.view === view && i.text === clean && i.title === title)) return;
      items.push({ view, viewName, title, text: clean, el, kind, key: normText(`${viewName} ${title} ${clean}`) });
    };
    section.querySelectorAll('.section-title').forEach((el) => add(el, el.textContent, '', 'section'));
    for (const card of section.querySelectorAll('.card:not([data-no-search])')) {
      const title = card.querySelector('h3')?.textContent.replace(/\s+/g, ' ').trim() ?? '';
      add(card, title || viewName, '', 'card');
      card.querySelectorAll('.field > span:first-child, label.toggle, .card-head h3 ~ h3, h4').forEach((el) => {
        add(el.closest('label, .field') ?? el, el.textContent, title, 'field');
      });
    }
  }
  return items;
}
function findSettings(query) {
  const words = normText(query).split(' ').filter(Boolean);
  if (!words.length) return [];
  search.index ??= buildSearchIndex();
  const phrase = words.join(' ');
  return search.index
    .filter((item) => canSee(item.view) && !$(`#nav a[data-view="${item.view}"]`)?.hidden && words.every((w) => item.key.includes(w)))
    .map((item) => ({ item, score: (normText(item.text).includes(phrase) ? 0 : 2) + (item.kind === 'field' ? 0.5 : 0) + item.text.length / 400 }))
    .sort((a, b) => a.score - b.score)
    .slice(0, 12)
    .map((r) => r.item);
}
function renderSearch() {
  const box = $('#search-results');
  const query = $('#settings-search').value;
  const open = Boolean(query.trim());
  box.classList.toggle('hidden', !open);
  $('#settings-search').setAttribute('aria-expanded', String(open));
  if (!open) return;
  box.innerHTML = search.results.length
    ? search.results
        .map(
          (r, i) => `<button type="button" class="search-hit-row${i === search.active ? ' active' : ''}" role="option" aria-selected="${i === search.active}" data-hit="${i}">
        <strong>${esc(r.text)}</strong><small>${esc(r.viewName)}${r.title && r.title !== r.text ? ` › ${esc(r.title)}` : ''}</small></button>`,
        )
        .join('')
    : '<div class="search-empty">Nic nie znaleziono - spróbuj innego słowa.</div>';
}
function openSearchHit(item) {
  $('#settings-search').value = '';
  search.results = [];
  renderSearch();
  $('#settings-search').blur();
  closeMobileMenu();
  if (state.view !== item.view) location.hash = item.view;
  setTimeout(() => {
    const el = item.el;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.remove('search-flash');
    void el.offsetWidth;
    el.classList.add('search-flash');
    const field = el.matches('input, select, textarea') ? el : el.querySelector('input:not([type=hidden]), select, textarea');
    if (field && item.kind === 'field') field.focus({ preventScroll: true });
  }, 80);
}
$('#settings-search').addEventListener('input', (event) => {
  event.stopPropagation();
  search.results = findSettings(event.target.value);
  search.active = 0;
  renderSearch();
});
$('#settings-search').addEventListener('keydown', (event) => {
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    if (!search.results.length) return;
    search.active = (search.active + (event.key === 'ArrowDown' ? 1 : -1) + search.results.length) % search.results.length;
    renderSearch();
    $(`#search-results [data-hit="${search.active}"]`)?.scrollIntoView({ block: 'nearest' });
  } else if (event.key === 'Enter') {
    event.preventDefault();
    const hit = search.results[search.active];
    if (hit) openSearchHit(hit);
  } else if (event.key === 'Escape') {
    event.target.value = '';
    search.results = [];
    renderSearch();
  }
});
$('#settings-search').addEventListener('change', (event) => event.stopPropagation());
// Klik w wynik bez utraty fokusu w polu (inaczej lista znika przed kliknięciem).
$('#search-results').addEventListener('pointerdown', (event) => event.preventDefault());
$('#search-results').addEventListener('click', (event) => {
  const row = event.target.closest('[data-hit]');
  if (row) openSearchHit(search.results[Number(row.dataset.hit)]);
});
$('#settings-search').addEventListener('blur', () => setTimeout(() => $('#search-results').classList.add('hidden'), 150));
$('#settings-search').addEventListener('focus', () => {
  if ($('#settings-search').value.trim()) renderSearch();
});
document.addEventListener('keydown', (event) => {
  if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
  event.preventDefault();
  $('#settings-search').focus();
});

// ---------- Tabele na telefonie ----------
// Na wąskim ekranie tabele z danymi stają się kartami (CSS) - każda komórka dostaje podpis z nagłówka kolumny.
function labelTable(table) {
  const heads = [...table.querySelectorAll('thead th')].map((th) => th.textContent.trim());
  if (!heads.length) return;
  table.querySelectorAll('tbody tr').forEach((tr) => {
    [...tr.children].forEach((td, i) => {
      const label = heads[i] ?? '';
      if (td.dataset.label !== label) td.dataset.label = label;
    });
  });
}
$$('table.table').forEach((table) => {
  labelTable(table);
  new MutationObserver(() => labelTable(table)).observe(table, { childList: true, subtree: true });
});

boot();
