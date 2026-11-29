// Statystyki serwera dla panelu (zakładka „Statystyki”): wejścia i wyjścia, liczba osób w czasie, aktywność
// z poziomów, kto najwięcej zaprasza i historia wejść i wyjść z wyszukiwarką.
//
// Zdarzenia (bot.member_events) zapisuje gateway na bieżąco (recordMemberJoin, recordMemberLeave). Wcześniejsze
// bot uzupełnia sam, raz, po kawałku w cronie (backfillTick), z tego, co już jest:
// 1. lista członków serwera: data dołączenia każdej osoby, która dalej jest na serwerze (aż do początku serwera),
// 2. bot.invite_joins: wejścia z wykrytym zaproszeniem (kto zaprosił),
// 3. historia kanałów na Discordzie, od najnowszych wiadomości wstecz:
//    - logi wejść i wyjść: embedy tego bota („… dołączył(a)”, „… wyszedł/wyszła”, stopka „ID: … • Członków: …”)
//      i innych botów logujących („Member joined”, „Member left” itp.),
//    - wiadomości systemowe Discorda o dołączeniu (typ 7) z kanału wiadomości systemowych,
//    - kanały logów z ustawień i kanały o nazwach w rodzaju „historia-dołączeń”, „logi”, „powitania”.
// To samo wejście znalezione w kilku źródłach zapisuje się raz (store.addMemberEvents łączy wpisy).
// Liczba osób w czasie to obecna liczba z Discorda cofana o kolejne wejścia i wyjścia, poprawiana dziennymi
// odczytami z bot.guild_daily (zapisuje je cron co 10 minut).

import { getApp, getGuildContext, isOurGuild, resolveGuildId } from './moderation.js';
import { dayKey } from './levels.js';

const DAY_MS = 24 * 60 * 60_000;
const STATE = 'stats_backfill';
const SNAPSHOT_STATE = 'stats_snapshot';
const SNAPSHOT_EVERY_MS = 10 * 60_000;
// Ile stron (po 100 wiadomości) bot przegląda wstecz w jednym kanale.
const BUDGET = { logs: 600, system: 300, named: 200 };
const MAX_NAMED = 8;
// Zakresy wykresów (dni); „all” = od pierwszego znanego wejścia.
export const STATS_RANGES = ['7', '30', '90', '365', 'all'];

// Bez wielkich liter i polskich znaków - do porównywania nazw kanałów i tekstów logów.
const plain = (text) =>
  String(text ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ł/g, 'l');

// Kanały warte przejrzenia poza logami z ustawień (np. „historia-dołączeń”, „join-log”, „powitania”).
const NAMED = /(dolacz|wejsc|wejsci|przyby|join|histori|log|powitan|witamy|welcome|pozegn|wyjsc|leave|nowe-osoby|nowi)/;
const WELCOME_CHANNEL = /(powitan|witamy|welcome|witaj|nowe-osoby|nowi|przyby)/;
const VOICE = /(voice|glosow|\bvc\b)/;
const JOIN = /(member joined|user joined|joined the server|joined server|member join|new member|dolaczyl|dolaczyla|wszedl na serwer|weszla na serwer|nowa osoba|nowy czlonek|nowa czlonkini)/;
const LEAVE = /(member left|user left|left the server|left server|member leave|member removed|member remove|wyszedl|wyszla|opuscil|opuscila)/;
const WELCOME = /(welcome|witaj|witamy|powitajmy)/;
const OUR_JOIN = / dołączył\(a\)$/;
const OUR_LEAVE = / wyszedł\/wyszła$/;
const ID = /\d{17,20}/;

const unescapeMarkdown = (text) => String(text ?? '').replace(/\\([\\*_`~|>#-])/g, '$1');
const avatarIn = (url) => String(url ?? '').match(/\/avatars\/(\d{17,20})\//)?.[1] ?? null;

// Embed logu wejścia albo wyjścia → zdarzenie (albo null). ours: wiadomość tego bota - wtedy tylko jego format.
// generic: false (kanał wiadomości systemowych, zwykle czat) - z innych botów tylko powitania.
function parseEmbed(embed, message, { ours, welcome, generic = true }) {
  const authorName = embed.author?.name ?? '';
  const description = String(embed.description ?? '');
  const firstLine = description.split('\n')[0];
  const footer = embed.footer?.text ?? '';
  let kind = null;
  if (OUR_JOIN.test(authorName)) kind = 'join';
  else if (OUR_LEAVE.test(authorName)) kind = 'leave';
  else if (!ours) {
    const text = plain(`${authorName} ${embed.title ?? ''} ${firstLine}`);
    if (VOICE.test(text)) return null;
    if (generic && LEAVE.test(text)) kind = 'leave';
    else if ((generic && JOIN.test(text)) || (welcome && WELCOME.test(text))) kind = 'join';
  }
  if (!kind) return null;
  const userId =
    footer.match(new RegExp(`\\bID:?\\s*(${ID.source})`, 'i'))?.[1] ??
    description.match(/<@!?(\d{17,20})>/)?.[1] ??
    avatarIn(embed.author?.icon_url) ??
    avatarIn(embed.thumbnail?.url) ??
    null;
  const at = Date.parse(embed.timestamp ?? message.timestamp ?? '');
  if (!userId || !Number.isFinite(at)) return null;
  const event = { userId, kind, at, source: 'log', avatar: embed.thumbnail?.url ?? embed.author?.icon_url ?? null };
  if (OUR_JOIN.test(authorName) || OUR_LEAVE.test(authorName)) {
    // Format tego bota: „<@id> Nazwa (bot)” w pierwszej linii, nazwa użytkownika w nagłówku.
    event.username = authorName.replace(kind === 'join' ? OUR_JOIN : OUR_LEAVE, '') || null;
    const shown = firstLine.match(/^<@!?\d+>\s+(.*?)\s*$/)?.[1] ?? '';
    event.bot = / \(bot\)$/.test(shown);
    event.displayName = unescapeMarkdown(shown.replace(/ \(bot\)$/, '')) || null;
    const invite = description.match(/\*\*Zaprosił\(a\):\*\*\s*<@!?(\d{17,20})>\s*\(zaproszenie `([^`]+)`/);
    const invitedBy = description.match(/\*\*Zaproszony\/a przez:\*\*\s*<@!?(\d{17,20})>\s*\(`([^`]+)`\)/);
    const vanity = description.match(/własny link serwera `discord\.gg\/([^`]+)`/);
    const found = invite ?? invitedBy;
    if (found) {
      event.inviterId = found[1];
      event.inviteCode = found[2];
    } else if (vanity) {
      event.inviteCode = vanity[1];
    }
    const count = footer.match(/Członków:\s*(\d+)/)?.[1];
    if (count) event.memberCount = Number(count);
  }
  return event;
}

// Wiadomość z historii kanału → zdarzenie wejścia/wyjścia albo null. Wiadomość systemowa Discorda o dołączeniu
// (typ 7) ma za autora nową osobę. Logi czytamy tylko z wiadomości botów (zwykła osoba nie podrobi wpisu).
export function parseMemberMessage(message, { botId = null, welcome = false, generic = true } = {}) {
  if (!message) return null;
  if (message.type === 7 && message.author?.id) {
    const at = Date.parse(message.timestamp ?? '');
    if (!Number.isFinite(at)) return null;
    const a = message.author;
    return { userId: a.id, kind: 'join', at, source: 'system', username: a.username ?? null, displayName: a.global_name ?? null, avatar: a.avatar ?? null, bot: Boolean(a.bot) };
  }
  if (!message.author?.bot) return null;
  const ours = Boolean(botId) && message.author.id === botId;
  for (const embed of message.embeds ?? []) {
    const event = parseEmbed(embed, message, { ours, welcome, generic });
    if (event) return event;
  }
  // Zwykły tekst innych botów („<@id> dołączył(a) do serwera”, na kanale powitań też „Witaj <@id>”).
  if (!ours && message.content) {
    const text = plain(message.content);
    const userId = message.content.match(/<@!?(\d{17,20})>/)?.[1];
    const at = Date.parse(message.timestamp ?? '');
    if (!userId || !Number.isFinite(at) || VOICE.test(text)) return null;
    const kind = generic && LEAVE.test(text) ? 'leave' : (generic && JOIN.test(text)) || (welcome && WELCOME.test(text)) ? 'join' : null;
    if (kind) return { userId, kind, at, source: 'log' };
  }
  return null;
}

// ---------- Na bieżąco (gateway) ----------

const userFields = (user) => ({ username: user.username ?? null, displayName: user.global_name ?? null, avatar: user.avatar ?? null, bot: Boolean(user.bot) });

export async function recordMemberJoin(bot, member) {
  const user = member?.user;
  if (!user?.id || !(await isOurGuild(bot, member.guild_id))) return;
  const at = Date.parse(member.joined_at ?? '') || Date.now();
  await bot.store.addMemberEvents([{ userId: user.id, kind: 'join', at, source: 'live', ...userFields(user) }]);
}

export async function recordMemberLeave(bot, data) {
  const user = data?.user;
  if (!user?.id || !(await isOurGuild(bot, data.guild_id))) return;
  await bot.store.addMemberEvents([{ userId: user.id, kind: 'leave', at: Date.now(), source: 'live', ...userFields(user) }]);
}

// Pseudonim po resecie (/nick bez nowego pseudonimu): „User(DD/MM/RRRR#N)” - dzień wejścia na serwer (czas
// polski) i która to osoba tego dnia według historii wejść (bez botów).
export async function joinNickname(bot, userId, joinedAt) {
  const day = dayKey(joinedAt);
  const n = await bot.store.joinOrdinal({ userId, from: warsawMidnight(day), before: joinedAt });
  const [y, m, d] = day.split('-');
  return `User(${d}/${m}/${y}#${n})`;
}

// ---------- Cron: dzienny odczyt i uzupełnianie historii ----------

// Co 10 minut: liczba osób i osób online (najwięcej w ciągu doby).
export async function guildDailyTick(bot) {
  const last = await bot.store.getState(SNAPSHOT_STATE);
  if (last && Date.now() - last < SNAPSHOT_EVERY_MS) return null;
  await bot.store.setState(SNAPSHOT_STATE, Date.now());
  const { guild } = await getGuildContext(bot);
  if (guild.memberCount === null || guild.memberCount === undefined) return null;
  await bot.store.saveGuildDaily({ day: dayKey(), members: guild.memberCount, online: guild.onlineCount ?? null });
  return { members: guild.memberCount, online: guild.onlineCount ?? null };
}

// Plan: które kanały przejrzeć (od najważniejszych), stan zapisany w bot.state.
async function planBackfill(bot) {
  const guildId = await resolveGuildId(bot);
  const config = await bot.store.getConfig();
  const [guild, channels] = await Promise.all([bot.discord.get(`/guilds/${guildId}`), bot.discord.get(`/guilds/${guildId}/channels`)]);
  const text = (channels ?? []).filter((c) => c.type === 0 || c.type === 5);
  const byId = new Map(text.map((c) => [c.id, c]));
  const logs = config.logs ?? {};
  // Kanały logów innych rzeczy (wiadomości, role, kanały, głosowe) i logi moderacji - tam wejść nie ma.
  const other = new Set([logs.messagesChannelId, logs.membersChannelId, logs.serverChannelId, logs.voiceChannelId, config.modLogChannelId].filter(Boolean));
  const list = [];
  const add = (id, kind) => {
    const channel = byId.get(id);
    if (!channel || list.some((c) => c.id === id)) return;
    const welcome = kind === 'system' || WELCOME_CHANNEL.test(plain(channel.name));
    list.push({ id, name: channel.name, kind, welcome, before: null, pages: 0, scanned: 0, found: 0, done: false, error: null });
  };
  add(logs.joinLeaveChannelId, 'logs');
  add(logs.channelId, 'logs');
  add(guild?.system_channel_id, 'system');
  add(config.members?.welcome?.channelId, 'named');
  add(config.members?.goodbye?.channelId, 'named');
  text
    .filter((c) => !other.has(c.id) && NAMED.test(plain(c.name)))
    .slice(0, MAX_NAMED)
    .forEach((c) => add(c.id, 'named'));
  return { v: 1, startedAt: Date.now(), finishedAt: null, members: null, invites: null, found: 0, channels: list };
}

// Daty dołączenia wszystkich osób, które są na serwerze.
async function backfillMembers(bot) {
  const guildId = await resolveGuildId(bot);
  let after = '0';
  let count = 0;
  try {
    for (let page = 0; page < 20; page += 1) {
      const list = await bot.discord.get(`/guilds/${guildId}/members`, { query: { limit: 1000, after } });
      if (!list?.length) break;
      const events = list
        .filter((m) => m.user?.id && m.joined_at)
        .map((m) => ({ userId: m.user.id, kind: 'join', at: Date.parse(m.joined_at), source: 'member', ...userFields(m.user) }));
      count += (await bot.store.addMemberEvents(events)).inserted;
      after = list.at(-1).user.id;
      if (list.length < 1000) break;
    }
    return { count, error: null };
  } catch (error) {
    return { count, error: error.message };
  }
}

async function backfillInvites(bot) {
  const rows = await bot.store.inviteJoinsAll();
  let count = 0;
  for (let i = 0; i < rows.length; i += 500) {
    const events = rows.slice(i, i + 500).map((r) => ({ userId: r.userId, kind: 'join', at: r.joinedAt, source: 'invite', inviterId: r.inviterId, inviteCode: r.code }));
    count += (await bot.store.addMemberEvents(events)).inserted;
  }
  return { count, error: null };
}

// Jedna strona (100 wiadomości) historii kanału, od najnowszych wstecz.
async function scanPage(bot, state, channel, botId) {
  let list;
  try {
    list = await bot.discord.get(`/channels/${channel.id}/messages`, { query: { limit: 100, before: channel.before ?? undefined } });
  } catch (error) {
    // Limit zapytań albo chwilowy błąd Discorda: ta sama strona przy następnym cronie.
    if (error.status === 429 || error.status >= 500 || !error.status) return 'retry';
    channel.done = true;
    channel.error = [403, 404].includes(error.status) ? 'bot nie ma dostępu do historii kanału' : error.message;
    return 'done';
  }
  list = list ?? [];
  channel.pages += 1;
  channel.scanned += list.length;
  const events = list.map((m) => parseMemberMessage(m, { botId, welcome: channel.welcome, generic: channel.kind !== 'system' })).filter(Boolean);
  if (events.length) {
    const { inserted } = await bot.store.addMemberEvents(events);
    channel.found += inserted;
    state.found += inserted;
  }
  if (list.length) channel.before = list.at(-1).id;
  if (list.length < 100 || channel.pages >= (BUDGET[channel.kind] ?? BUDGET.named)) channel.done = true;
  return 'ok';
}

// Kawałek uzupełniania historii (cron co 30 s): najwyżej maxPages stron albo maxMs czasu. Po skończeniu nic nie robi.
export async function backfillTick(bot, { maxPages = 12, maxMs = 9_000 } = {}) {
  if (!bot.discord) return null;
  let state = await bot.store.getState(STATE);
  if (state?.finishedAt) return null;
  const started = Date.now();
  if (!state?.channels) state = await planBackfill(bot);
  if (!state.members) {
    // Lista członków: przy błędzie (np. chwilowo bez intencji „Server Members”) próbujemy jeszcze 2 razy.
    const result = await backfillMembers(bot);
    state.membersTries = (state.membersTries ?? 0) + 1;
    if (!result.error || state.membersTries >= 3) state.members = result;
  }
  if (!state.invites) state.invites = await backfillInvites(bot);
  await bot.store.setState(STATE, state);
  const app = await getApp(bot).catch(() => null);
  const botId = app?.bot?.id ?? app?.id ?? null;
  let pages = 0;
  let stop = false;
  for (const channel of state.channels) {
    while (!channel.done && !stop && pages < maxPages && Date.now() - started < maxMs) {
      stop = (await scanPage(bot, state, channel, botId)) === 'retry';
      pages += 1;
    }
    if (stop || pages >= maxPages || Date.now() - started >= maxMs) break;
  }
  if (state.channels.every((c) => c.done)) state.finishedAt = Date.now();
  await bot.store.setState(STATE, state);
  return { pages, found: state.found, done: Boolean(state.finishedAt) };
}

export async function statsTick(bot) {
  const snapshot = await guildDailyTick(bot).catch((error) => ({ error: error.message }));
  const backfill = await backfillTick(bot);
  return { snapshot, backfill };
}

// Panel: „Wczytaj historię jeszcze raz” - od nowa przy następnym cronie (zapisane zdarzenia zostają, duble się łączą).
export async function restartBackfill(bot) {
  await bot.store.setState(STATE, null);
}

// ---------- Wykresy i podsumowanie ----------

const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
// Północ danego dnia w Polsce (UTC+1 zimą, UTC+2 latem) jako znacznik czasu.
export function warsawMidnight(day) {
  const utc = Date.parse(`${day}T00:00:00Z`);
  for (const hours of [1, 2]) {
    const ms = utc - hours * 60 * 60_000;
    if (dayKey(ms) === day && dayKey(ms - 1) !== day) return ms;
  }
  return utc;
}
const weekStart = (day) => addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));
const bucketOf = (day, unit) => (unit === 'week' ? weekStart(day) : unit === 'month' ? `${day.slice(0, 7)}-01` : day);
const nextBucket = (key, unit) => {
  if (unit === 'day') return addDays(key, 1);
  if (unit === 'week') return addDays(key, 7);
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + 1);
  return d.toISOString().slice(0, 10);
};
export const statsUnit = (days) => (days <= 92 ? 'day' : days <= 400 ? 'week' : 'month');

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

// Czyste liczenie (testy): zdarzenia, dzienne odczyty, aktywność i obecna liczba osób → seria i podsumowanie.
// events: [{ userId, kind, at, bot, source }] rosnąco po czasie; daily: { 'YYYY-MM-DD': { members, onlineMax } };
// activity: { klucz przedziału: { messages, voice, reactions, active } }.
export function computeStats({ events, daily = {}, activity = {}, current = null, range = '30', now = Date.now() }) {
  const today = dayKey(now);
  const first = events.length ? dayKey(events[0].at) : today;
  const span = Math.max(1, Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / DAY_MS) + 1);
  const days = range === 'all' ? span : Number(range) || 30;
  const unit = statsUnit(days);
  const fromDay = addDays(today, -(days - 1));
  const startKey = bucketOf(fromDay, unit);
  const inRange = (day) => day >= fromDay && day <= today;

  // Od kiedy dane są pełne: od pierwszego zapisanego wyjścia (logi, gateway) i pierwszego wejścia spoza listy
  // członków. Liczymy osobno, bo stary bot mógł logować same wejścia.
  const sinceOf = (kind, sources) => events.find((e) => e.kind === kind && sources.includes(e.source))?.at ?? null;
  const leavesSince = sinceOf('leave', ['log', 'live']);
  const joinsSince = sinceOf('join', ['log', 'live', 'system', 'invite']);

  const perDay = new Map();
  const dayRow = (day) => perDay.get(day) ?? perDay.set(day, { joins: 0, leaves: 0, net: 0 }).get(day);
  for (const e of events) {
    const row = dayRow(dayKey(e.at));
    row.net += e.kind === 'join' ? 1 : -1; // z botami - tak liczy Discord
    if (!e.bot) row[e.kind === 'join' ? 'joins' : 'leaves'] += 1;
  }

  // Liczba osób na koniec każdego dnia: od dziś wstecz (obecna liczba), z dziennymi odczytami jako punktami zaczepienia.
  // Znana od dnia przed pierwszym logiem (stan tuż przed jego początkiem) - wcześniej brakuje wyjść.
  const membersAt = new Map();
  let count = current ?? daily[today]?.members ?? null;
  const knownFrom = leavesSince === null ? null : addDays(dayKey(leavesSince), -1);
  if (count !== null && knownFrom !== null) {
    for (let day = today; day >= knownFrom && day >= addDays(fromDay, -1); day = addDays(day, -1)) {
      if (day !== today && daily[day]?.members !== null && daily[day]?.members !== undefined) count = daily[day].members;
      membersAt.set(day, count);
      count -= perDay.get(day)?.net ?? 0;
    }
  }

  const series = [];
  for (let key = startKey; key <= today; key = nextBucket(key, unit)) {
    const end = unit === 'day' ? key : addDays(nextBucket(key, unit), -1);
    const last = end > today ? today : end;
    const point = { key, joins: 0, leaves: 0, members: membersAt.get(last) ?? null, onlineMax: null, messages: 0, voice: 0, reactions: 0, active: 0, partialJoins: false, partialLeaves: false };
    for (let day = key < fromDay ? fromDay : key; day <= last; day = addDays(day, 1)) {
      const row = perDay.get(day);
      if (row) {
        point.joins += row.joins;
        point.leaves += row.leaves;
      }
      const online = daily[day]?.onlineMax;
      if (online !== null && online !== undefined) point.onlineMax = Math.max(point.onlineMax ?? 0, online);
    }
    const act = activity[key];
    if (act) Object.assign(point, { messages: act.messages, voice: act.voice, reactions: act.reactions, active: act.active });
    // Przedział, w którym dane zaczynają się dopiero w środku (albo później), jest niepełny.
    const startMs = warsawMidnight(key < fromDay ? fromDay : key);
    point.partialJoins = joinsSince === null || joinsSince > startMs;
    point.partialLeaves = leavesSince === null || leavesSince > startMs;
    series.push(point);
  }

  // Podsumowanie zakresu (bez botów): ile osób weszło, ile z nich wyszło i po jakim czasie.
  const byUser = new Map();
  for (const e of events) if (!e.bot) (byUser.get(e.userId) ?? byUser.set(e.userId, []).get(e.userId)).push(e);
  let joins = 0;
  let leaves = 0;
  let stayed = 0;
  let leftDay = 0;
  let leftWeek = 0;
  let returning = 0;
  const stays = [];
  const joiners = new Set();
  for (const list of byUser.values()) {
    list.forEach((e, i) => {
      if (!inRange(dayKey(e.at))) return;
      if (e.kind === 'leave') {
        leaves += 1;
        return;
      }
      joins += 1;
      joiners.add(e.userId);
      if (list.slice(0, i).some((x) => x.kind === 'join' || x.kind === 'leave')) returning += 1;
      const exit = list.slice(i + 1).find((x) => x.kind === 'leave');
      if (!exit) {
        stayed += 1;
        return;
      }
      const stay = exit.at - e.at;
      stays.push(stay);
      if (stay < DAY_MS) leftDay += 1;
      if (stay < 7 * DAY_MS) leftWeek += 1;
    });
  }
  const prev = range === 'all' ? null : (() => {
    const pFrom = addDays(fromDay, -days);
    const pTo = addDays(fromDay, -1);
    let j = 0;
    let l = 0;
    for (const e of events) {
      if (e.bot) continue;
      const day = dayKey(e.at);
      if (day < pFrom || day > pTo) continue;
      if (e.kind === 'join') j += 1;
      else l += 1;
    }
    const pStart = warsawMidnight(pFrom);
    return { joins: j, leaves: l, joinsComplete: joinsSince !== null && joinsSince <= pStart, leavesComplete: leavesSince !== null && leavesSince <= pStart };
  })();
  const peak = series.reduce((best, p) => (p.joins > (best?.joins ?? 0) ? p : best), null);
  const startMembers = membersAt.get(addDays(fromDay, -1)) ?? null;
  return {
    range,
    days,
    unit,
    from: fromDay,
    to: today,
    series,
    totals: {
      joins,
      leaves,
      net: joins - leaves,
      people: joiners.size,
      stayed,
      left: joins - stayed,
      leftDay,
      leftWeek,
      returning,
      medianStay: median(stays),
      peak: peak ? { key: peak.key, joins: peak.joins } : null,
      membersStart: startMembers,
      membersNow: current,
      prev,
    },
    complete: { joinsSince, leavesSince },
  };
}

const avatarFor = (userId, value, size = 64) => {
  if (value && /^https?:\/\//.test(value)) return value.replace(/size=\d+/, `size=${size}`);
  if (value) return `https://cdn.discordapp.com/avatars/${userId}/${value}.${value.startsWith('a_') ? 'gif' : 'png'}?size=${size}`;
  const index = ID.test(userId ?? '') ? Number((BigInt(userId) >> 22n) % 6n) : 0;
  return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
};
const card = (userId, info) => ({
  id: userId,
  name: info?.displayName || info?.username || null,
  username: info?.username ?? null,
  avatar: avatarFor(userId, info?.avatar),
});

function backfillProgress(state) {
  if (!state) return { state: 'waiting', found: 0, scanned: 0, channels: [] };
  return {
    state: state.finishedAt ? 'done' : 'running',
    startedAt: state.startedAt ?? null,
    finishedAt: state.finishedAt ?? null,
    found: state.found ?? 0,
    members: state.members?.count ?? null,
    membersError: state.members?.error ?? null,
    scanned: (state.channels ?? []).reduce((sum, c) => sum + (c.scanned ?? 0), 0),
    channels: (state.channels ?? []).map((c) => ({ id: c.id, name: c.name, kind: c.kind, scanned: c.scanned, found: c.found, done: c.done, error: c.error })),
  };
}

// GET /panel/stats?range=30
export async function memberStats(bot, { range = '30', now = Date.now() } = {}) {
  const key = STATS_RANGES.includes(String(range)) ? String(range) : '30';
  const [events, backfill, current] = await Promise.all([
    bot.store.memberEventTimeline(),
    bot.store.getState(STATE),
    bot.discord ? getGuildContext(bot).then(({ guild }) => guild).catch(() => null) : null,
  ]);
  const today = dayKey(now);
  const first = events.length ? dayKey(events[0].at) : today;
  const span = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / DAY_MS) + 1;
  const days = key === 'all' ? Math.max(1, span) : Number(key);
  const unit = statsUnit(days);
  const fromDay = addDays(today, -(days - 1));
  const [dailyRows, activityRows, levelsSince] = await Promise.all([
    bot.store.guildDailySince(addDays(fromDay, -1)),
    bot.store.levelActivity({ from: fromDay, unit }),
    bot.store.levelDailyStart(),
  ]);
  const daily = Object.fromEntries(dailyRows.map((r) => [r.day, { members: r.members, onlineMax: r.onlineMax }]));
  const activity = Object.fromEntries(activityRows.map((r) => [r.key, r]));
  const stats = computeStats({ events, daily, activity, current: current?.memberCount ?? null, range: key, now });
  const fromMs = key === 'all' ? 0 : warsawMidnight(fromDay);
  const inviters = await bot.store.topInviters({ from: fromMs, limit: 8 });
  const cards = await bot.store.userCards(inviters.map((i) => i.userId));
  return {
    ...stats,
    online: current?.onlineCount ?? null,
    levelsSince,
    inviters: inviters.map((i) => ({ ...card(i.userId, cards[i.userId]), joins: i.joins, stayed: i.stayed })),
    backfill: backfillProgress(backfill),
    now,
  };
}

// GET /panel/stats/events?kind=join|leave&q=&before=&limit=
export async function memberEventsPage(bot, { kind = '', q = '', before = '', limit = 50 } = {}) {
  const size = Math.min(100, Math.max(1, Number(limit) || 50));
  const rows = await bot.store.memberEventsPage({ kind: ['join', 'leave'].includes(kind) ? kind : '', q: String(q ?? '').trim().slice(0, 64), before: String(before ?? ''), limit: size + 1 });
  const page = rows.slice(0, size);
  const inviters = await bot.store.userCards([...new Set(page.map((r) => r.inviterId).filter(Boolean))]);
  return {
    events: page.map((r) => ({
      id: r.id,
      kind: r.kind,
      at: r.at,
      source: r.source,
      user: { ...card(r.userId, r), bot: r.bot },
      inviter: r.inviterId ? card(r.inviterId, inviters[r.inviterId]) : null,
      code: r.code,
      memberCount: r.memberCount,
      joinedAt: r.joinedAt,
      here: r.here,
      reason: r.reason,
    })),
    next: rows.length > size ? `${page.at(-1).at}_${page.at(-1).id}` : null,
  };
}
