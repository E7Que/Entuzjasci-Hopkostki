// Eventy serwera - mają własną stronę (/event, event.html); ranking poziomów pokazuje do niej pasek z linkiem, gdy
// jakiś event jest zaplanowany, trwa albo skończył się w ostatnich 3 dniach. Każdy event może mieć własny wygląd
// (kolory - gradient - i baner w nagłówku strony). Każdy event ma warunek dostania się: zaprosić `invites` osób
// i/lub napisać `messages` wiadomości (0 = bez tego warunku). Jak to działa dla osoby:
//   1. łączy konto („Zaloguj przez Discord” na stronie albo link z /polacz) i klika „Zapisz się”,
//   2. od chwili zapisu (najwcześniej od startu eventu) liczą się jej zaproszenia i wiadomości - pasek postępu,
//   3. po spełnieniu warunku „Dostałeś się!” - bot ogłasza to na kanale wybranym w panelu,
//   4. opcjonalnie losowanie nagród wśród tych, którzy się dostali: ręcznie (panel) albo samo po końcu eventu,
//   5. na kanale ogłoszeń (@everyone) bot ogłasza start eventu i zwycięzców - każde osobno do wyboru w evencie.
// Zaproszenia liczą się tylko za osoby, które weszły z zaproszenia, nadal są na serwerze, nie były na nim wcześniej
// i mają konto starsze niż minAccountDays dni. Wiadomości liczą się tak jak do poziomów (cooldown, kanały bez XP,
// ochrona przed nabijaniem).

import { GITHUB_SITE, PANEL_SITE } from './access.js';
import { DiscordError, avatarUrl } from './rest.js';
import { ActionError, getGuildContext, resolveGuildId } from './moderation.js';
import * as embeds from './embeds.js';
import { discordTimestamp, plural } from './duration.js';

const DAY = 24 * 60 * 60_000;
export const CONTEST_SHOW_AFTER_MS = 3 * DAY;
const LINK_TTL_MS = 15 * 60_000;
const SESSION_TTL_MS = 90 * DAY;
const SEEN_EVERY_MS = 60 * 60_000;
const TOP = 100;
// Strona rankingu - tu wraca też logowanie przez Discord (adres musi być na liście Redirects aplikacji w Developer Portal).
// Eventy mają własną stronę (/event - event.html na GitHub Pages); ranking zostaje przy poziomach.
export const CONTEST_SITE = `${PANEL_SITE}event`;
// Logowanie przez Discord: adres, który warto mieć w Redirects aplikacji (pokazuje go panel), i wszystkie, które
// strona obsłuży - pierwszy z nich obecny na liście wygrywa. Strona rankingu przekazuje powrót z Discorda dalej
// (zgodność z adresem dodanym, zanim eventy dostały własną stronę).
export const OAUTH_REDIRECT = CONTEST_SITE;
const LEGACY_REDIRECT = `${GITHUB_SITE}ranking.html`;
export const OAUTH_REDIRECTS = [...new Set([CONTEST_SITE, `${PANEL_SITE}event.html`, `${GITHUB_SITE}event`, `${GITHUB_SITE}event.html`, LEGACY_REDIRECT])];
// Lista Redirects z Discorda → adres do logowania; undefined = Discord nie podał listy.
export function pickOAuthRedirect(uris) {
  if (!Array.isArray(uris)) return undefined;
  return OAUTH_REDIRECTS.find((uri) => uris.includes(uri)) ?? null;
}
// Biernik („zaprosić 1 osobę / 2 osoby”, „napisać 1 wiadomość”).
const UNITS = { invites: ['osobę', 'osoby', 'osób'], messages: ['wiadomość', 'wiadomości', 'wiadomości'] };
// Dopełniacz („brakuje 1 osoby / 2 osób”).
const UNITS_OF = { invites: ['osoby', 'osób', 'osób'], messages: ['wiadomości', 'wiadomości', 'wiadomości'] };
const DRAWS = 'contest_draws';
const ANNOUNCED = 'contest_announced';
// Ogłoszone wyniki: id eventu → chwila losowania (nowe losowanie = nowe ogłoszenie zwycięzców).
const RESULTS = 'contest_results_announced';
const ANNOUNCE_DEFAULT = 'contests_announce_default';
// Ogłoszenie startu idzie najpóźniej tyle po starcie: event dodany „od teraz” - tak, dawny event po wdrożeniu - nie.
const ANNOUNCE_LATE_MS = 6 * 60 * 60_000;
// Odbiór nagrody „po 2 tygodniach” (miejscownik po „po”: dla 1 forma pojedyncza, poza tym mnoga).
export const CLAIM_UNITS = { h: ['godzinie', 'godzinach'], d: ['dniu', 'dniach'], w: ['tygodniu', 'tygodniach'], mo: ['miesiącu', 'miesiącach'] };

// Brak połączenia albo wygasła sesja - API odpowiada 401 (strona prosi o ponowne połączenie).
export class MemberAuthError extends Error {}
// Nie da się zapisać (np. event się skończył) - API odpowiada 400 z tym komunikatem.
export class ContestError extends Error {}

const pl = (n) => Number(n).toLocaleString('pl-PL');
export const unitText = (kind, n, { of = false } = {}) => `${pl(n)} ${plural(Math.abs(n), (of ? UNITS_OF : UNITS)[kind])}`;

export function contestStatus(c, now = Date.now()) {
  if (now < Date.parse(c.startsAt)) return 'upcoming';
  return now < Date.parse(c.endsAt) ? 'live' : 'ended';
}

// Kiedy bot losuje sam: „auto” - na koniec eventu, „date” - w wybranym terminie; ręczne losowanie - null.
export function drawTime(c) {
  if (!(c.drawWinners > 0)) return null;
  if (c.drawMode === 'date' && c.drawAt) return Date.parse(c.drawAt);
  return c.drawMode === 'auto' ? Date.parse(c.endsAt) : null;
}
// Do kiedy event widać na stronie: 3 dni po końcu albo po zaplanowanym losowaniu, gdy jest później.
const visibleUntil = (c) => Math.max(Date.parse(c.endsAt), drawTime(c) ?? 0) + CONTEST_SHOW_AFTER_MS;

// Odbiór nagrody: „po 2 tygodniach od losowania” (event z losowaniem) albo „od końca eventu”.
export function claimText(c) {
  const claim = c.claimAfter;
  if (!claim?.amount || !CLAIM_UNITS[claim.unit]) return '';
  const [one, many] = CLAIM_UNITS[claim.unit];
  return `po ${pl(claim.amount)} ${claim.amount === 1 ? one : many} od ${c.drawWinners > 0 ? 'losowania' : 'końca eventu'}`;
}
// Od kiedy można odebrać nagrodę; from - chwila losowania albo końca eventu.
export function claimDate(c, from) {
  const claim = c.claimAfter;
  if (!claim?.amount || !CLAIM_UNITS[claim.unit] || !Number.isFinite(from)) return null;
  const d = new Date(from);
  if (claim.unit === 'mo') d.setUTCMonth(d.getUTCMonth() + claim.amount);
  else d.setTime(d.getTime() + claim.amount * { h: 60 * 60_000, d: DAY, w: 7 * DAY }[claim.unit]);
  return d.getTime();
}
// Rodzaj do wyglądu (ikona, kolor): tylko zaproszenia, tylko wiadomości albo oba warunki.
export const contestKind = (c) => (c.invites > 0 && c.messages > 0 ? 'mixed' : c.invites > 0 ? 'invites' : 'messages');
export function requirementText(c) {
  const parts = [];
  if (c.invites > 0) parts.push(`zaprosić ${unitText('invites', c.invites)}`);
  if (c.messages > 0) parts.push(`napisać ${unitText('messages', c.messages)}`);
  return parts.join(' i ');
}

const contestsOn = (config) => config.contests?.enabled !== false;
const contestList = (config) => (contestsOn(config) ? (config.contests?.list ?? []) : []);

// Widoczne na stronie: zaplanowane, trwające i zakończone w ostatnich 3 dniach.
export const visibleContests = (config, now = Date.now()) => contestList(config).filter((c) => visibleUntil(c) > now);
export const liveContests = (config, now = Date.now()) => contestList(config).filter((c) => contestStatus(c, now) === 'live');

// Trwające eventy z warunkiem wiadomości - policzona wiadomość zapisanej osoby to +1 (store.awardXp).
export const messageContestIds = (config, now = Date.now()) => liveContests(config, now).filter((c) => c.messages > 0).map((c) => c.id);
// Trwa event z zaproszeniami - bot musi sprawdzać, kto kogo zaprosił, nawet bez logów wejść.
export const inviteContestLive = (config, now = Date.now()) => liveContests(config, now).some((c) => c.invites > 0);
// Event z zaproszeniami zaplanowany albo trwający - gateway potrzebuje wtedy wejść i wyjść z serwera.
export const inviteContestPlanned = (config, now = Date.now()) => contestList(config).some((c) => c.invites > 0 && Date.parse(c.endsAt) > now);
// Najwcześniejszy start trwającego eventu z zaproszeniami (stan zaproszeń sprzed niego trzeba odświeżyć).
export function inviteContestStart(config, now = Date.now()) {
  const starts = liveContests(config, now).filter((c) => c.invites > 0).map((c) => Date.parse(c.startsAt));
  return starts.length ? Math.min(...starts) : null;
}

// Czy warunek jest spełniony i jak daleko (0-1, średnia z warunków - do kolejności).
export const meetsRequirement = (c, p) => (c.invites <= 0 || p.invites >= c.invites) && (c.messages <= 0 || p.messages >= c.messages);
function progressRatio(c, p) {
  const parts = [];
  if (c.invites > 0) parts.push(Math.min(1, p.invites / c.invites));
  if (c.messages > 0) parts.push(Math.min(1, p.messages / c.messages));
  return parts.length ? parts.reduce((a, b) => a + b, 0) / parts.length : 0;
}

// Zapisani z postępem, w kolejności: najpierw ci, którzy się dostali (kto pierwszy, ten wyżej), potem wg postępu.
async function standings(bot, c, now = Date.now()) {
  const rows = await bot.store.contestProgress(c.id, {
    start: Date.parse(c.startsAt),
    end: Math.min(Date.parse(c.endsAt), now + 60_000),
    invites: c.invites > 0,
    minAccountMs: (c.minAccountDays ?? 0) * DAY,
  });
  return rows
    .map((r) => ({
      ...r,
      reached: contestStatus(c, now) !== 'upcoming' && meetsRequirement(c, r),
      ratio: progressRatio(c, r),
      // Ponad cel event nie liczy: 5 zaproszeń przy celu 3 to 3/3 na stronie, w panelu i w ogłoszeniach
      // (kolejność i tak bierze, kto pierwszy spełnił warunek).
      invites: c.invites > 0 ? Math.min(r.invites, c.invites) : r.invites,
      messages: c.messages > 0 ? Math.min(r.messages, c.messages) : r.messages,
    }))
    .sort(
      (a, b) =>
        Number(b.reached) - Number(a.reached) ||
        (a.reached ? (a.qualifiedAt ?? Infinity) - (b.qualifiedAt ?? Infinity) : b.ratio - a.ratio) ||
        a.createdAt - b.createdAt,
    )
    .map((r, i) => ({ ...r, rank: i + 1 }));
}

// ---------- Połączenie konta ze stroną ----------
function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function sha256(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const linkHash = (token) => sha256(`polacz:${token}`);
const sessionHash = (token) => sha256(`konto:${token}`);

export function describeMember(session) {
  return {
    id: session.userId,
    name: session.displayName || session.userTag || 'Użytkownik',
    tag: session.userTag ?? null,
    avatar: avatarUrl({ id: session.userId, avatar: session.avatar }, 64),
    expiresAt: session.expiresAt,
  };
}

async function newSession(bot, person) {
  const token = randomToken();
  const saved = await bot.store.addMemberLink({ kind: 'session', tokenHash: await sessionHash(token), ...person, ttlMs: SESSION_TTL_MS });
  return { token, me: describeMember(saved) };
}

// /polacz: nowy jednorazowy link (poprzednie, jeszcze nieużyte, przestają działać).
export async function issueMemberLink(bot, ix) {
  await bot.store.deleteMemberLinks({ userId: ix.user.id, kind: 'link' });
  const token = randomToken();
  await bot.store.addMemberLink({
    kind: 'link',
    tokenHash: await linkHash(token),
    userId: ix.user.id,
    userTag: ix.user.username ?? null,
    displayName: ix.member?.nick ?? ix.user.global_name ?? null,
    avatar: ix.user.avatar ?? null,
    ttlMs: LINK_TTL_MS,
  });
  return { url: `${CONTEST_SITE}#polacz=${token}`, expiresAt: Date.now() + LINK_TTL_MS };
}

// Strona: link z /polacz → sesja przeglądarki. Link działa raz.
export async function exchangeMemberLink(bot, token) {
  const text = String(token ?? '');
  const row = /^[\w-]{20,100}$/.test(text) ? await bot.store.takeMemberLink(await linkHash(text)) : null;
  if (!row || row.expiresAt <= Date.now()) throw new MemberAuthError('Link wygasł albo był już użyty - zaloguj się jeszcze raz.');
  return newSession(bot, { userId: row.userId, userTag: row.userTag, displayName: row.displayName, avatar: row.avatar });
}

// Logowanie przez Discord (OAuth2, kod z PKCE - bez sekretu aplikacji). Gotowe, gdy adres strony jest na liście
// Redirects aplikacji (bot sprawdza to przy konfiguracji: setup.oauthRedirect; null = Discord nie podał listy).
export async function oauthInfo(bot) {
  let setup = await bot.store.getState('setup');
  if (setup?.oauthRedirect === false) setup = await refreshOAuthRedirect(bot, setup);
  if (!setup?.appId || setup.oauthRedirect === false) return null;
  // Zapis sprzed listy adresów: wtedy jedynym był adres strony rankingu.
  const redirectUri = setup.oauthRedirectUri ?? (setup.oauthRedirect === true ? LEGACY_REDIRECT : OAUTH_REDIRECT);
  return { clientId: setup.appId, redirectUri };
}

// Póki adresu nie ma na liście, bot zagląda do Discorda najwyżej raz na minutę (strona) albo od razu (panel) -
// logowanie włącza się chwilę po dopisaniu adresu w Developer Portal, bez czekania na pełne sprawdzenie co 10 minut.
const OAUTH_RECHECK_MS = 60_000;
async function refreshOAuthRedirect(bot, setup, { force = false } = {}) {
  if (!bot.discord || !setup?.appId || setup.oauthRedirect === true) return setup;
  if (!force && Date.now() - (setup.oauthCheckedAt ?? 0) < OAUTH_RECHECK_MS) return setup;
  const app = await bot.discord.get('/applications/@me').catch(() => null);
  const fresh = (await bot.store.getState('setup')) ?? setup;
  const picked = pickOAuthRedirect(app?.redirect_uris);
  const next = {
    ...fresh,
    oauthCheckedAt: Date.now(),
    oauthRedirect: picked === undefined ? (fresh.oauthRedirect ?? null) : Boolean(picked),
    oauthRedirectUri: picked === undefined ? (fresh.oauthRedirectUri ?? null) : picked,
  };
  await bot.store.setState('setup', next);
  return next;
}

// Strona: kod z Discorda (+ code_verifier PKCE) → kto to jest → sesja przeglądarki.
export async function exchangeOAuthCode(bot, { code, verifier, redirectUri = null }) {
  const info = await oauthInfo(bot);
  if (info && OAUTH_REDIRECTS.includes(redirectUri)) info.redirectUri = redirectUri;
  if (!info || !bot.discord) throw new ContestError('Logowanie przez Discord nie jest jeszcze włączone - połącz konto komendą /polacz.');
  if (!/^[\w-]{10,200}$/.test(String(code ?? '')) || !/^[\w.~-]{43,128}$/.test(String(verifier ?? ''))) {
    throw new MemberAuthError('Logowanie nie powiodło się - spróbuj jeszcze raz.');
  }
  let token;
  try {
    token = await bot.discord.post('/oauth2/token', undefined, {
      auth: null,
      form: { grant_type: 'authorization_code', code: String(code), redirect_uri: info.redirectUri, client_id: info.clientId, code_verifier: String(verifier) },
    });
  } catch (error) {
    if (error instanceof DiscordError && error.status < 500) throw new MemberAuthError('Logowanie wygasło albo zostało przerwane - spróbuj jeszcze raz.');
    throw error;
  }
  if (!String(token?.scope ?? '').split(' ').includes('identify')) throw new MemberAuthError('Discord nie podał, kim jesteś - spróbuj jeszcze raz.');
  const user = await bot.discord.get('/users/@me', { auth: `Bearer ${token.access_token}` });
  if (!user?.id || user.bot) throw new MemberAuthError('Logowanie nie powiodło się - spróbuj jeszcze raz.');
  // Pseudonim na serwerze (jeśli tu jest) - tak jak w rankingu.
  const gctx = await getGuildContext(bot).catch(() => null);
  const member = gctx ? await bot.discord.get(`/guilds/${gctx.guild.id}/members/${user.id}`).catch(() => null) : null;
  return newSession(bot, { userId: user.id, userTag: user.username ?? null, displayName: member?.nick ?? user.global_name ?? null, avatar: user.avatar ?? null });
}

// Sesja z nagłówka x-member-session. null = brak nagłówka.
export async function memberSession(bot, token) {
  if (!token) return null;
  const text = String(token);
  const session = /^[\w-]{20,100}$/.test(text) ? await bot.store.getMemberSession(await sessionHash(text)) : null;
  if (!session) throw new MemberAuthError('Połączenie z kontem wygasło - zaloguj się jeszcze raz.');
  if (!session.lastSeenAt || Date.now() - session.lastSeenAt > SEEN_EVERY_MS) await bot.store.touchMemberSession(session.id).catch(() => {});
  return session;
}

export async function endMemberSession(bot, token) {
  const text = String(token ?? '');
  if (!/^[\w-]{20,100}$/.test(text)) return 0;
  return bot.store.deleteMemberLinks({ tokenHash: await sessionHash(text), kind: 'session' });
}

// ---------- Widok eventów na stronie ----------
function personView(p, session, gctx) {
  const mine = session?.userId === p.userId;
  const base = { rank: p.rank, invites: p.invites, messages: p.messages, reached: p.reached, won: Boolean(p.wonAt), me: mine, joinedAt: p.createdAt, qualifiedAt: p.qualifiedAt };
  // Osoba ukryta komendą /prywatnosc: miejsce i postęp zostają, bez nazwy, avatara i ID.
  if (p.hidden && !mine) return { ...base, hidden: true, userId: null, name: 'Ukryta osoba', displayName: null, avatar: null };
  return {
    ...base,
    userId: p.userId,
    name: p.userTag ?? 'Użytkownik',
    displayName: p.displayName && p.displayName !== p.userTag ? p.displayName : null,
    avatar:
      p.guildAvatar && gctx
        ? `https://cdn.discordapp.com/guilds/${gctx.guild.id}/users/${p.userId}/avatars/${p.guildAvatar}.png?size=64`
        : avatarUrl({ id: p.userId, avatar: p.avatar }, 64),
  };
}

async function contestView(bot, c, { session, now, gctx, draws }) {
  const status = contestStatus(c, now);
  const people = await standings(bot, c, now);
  let me = null;
  if (session) {
    const mine = people.find((p) => p.userId === session.userId);
    me = mine
      ? { joined: true, rank: mine.rank, invites: mine.invites, messages: mine.messages, reached: mine.reached, won: Boolean(mine.wonAt), joinedAt: mine.createdAt, canJoin: false, canLeave: status !== 'ended' && !mine.wonAt, blocker: null }
      : { joined: false, rank: null, invites: 0, messages: 0, reached: false, won: false, joinedAt: null, canJoin: status !== 'ended', canLeave: false, blocker: status === 'ended' ? 'Ten event już się skończył.' : null };
  }
  const drawn = draws?.[c.id] ?? null;
  const scheduled = drawTime(c);
  const claimFrom = drawn?.at ?? (c.drawWinners > 0 ? scheduled : Date.parse(c.endsAt));
  return {
    id: c.id,
    name: c.name,
    description: c.description,
    prize: c.prize,
    type: contestKind(c),
    // Motyw z panelu: kolory (gradient) i baner; puste = domyślne dla typu eventu.
    color: c.color || null,
    color2: c.color2 || null,
    banner: c.banner || null,
    status,
    startsAt: c.startsAt,
    endsAt: c.endsAt,
    invites: c.invites,
    messages: c.messages,
    minAccountDays: c.invites > 0 ? c.minAccountDays : null,
    participants: people.length,
    qualified: people.filter((p) => p.reached).length,
    draw: c.drawWinners > 0 || drawn
      ? { winners: c.drawWinners, mode: c.drawMode, done: Boolean(drawn), at: drawn?.at ?? null, scheduledAt: scheduled ? new Date(scheduled).toISOString() : null }
      : null,
    claim: claimText(c) ? { text: claimText(c), at: claimDate(c, claimFrom) } : null,
    winners: people.filter((p) => p.wonAt).map((p) => personView(p, session, gctx)),
    entries: people.slice(0, TOP).map((p) => personView(p, session, gctx)),
    me,
  };
}

// GET /panel/public/contests - eventy na stronie (z postępem połączonej osoby, gdy jest sesja).
// Nieważna sesja nie psuje strony: expired = true, a strona prosi o ponowne połączenie.
export async function publicContests(bot, { token = null, now = Date.now() } = {}) {
  const config = await bot.store.getConfig();
  const list = visibleContests(config, now);
  let session = null;
  let expired = false;
  try {
    session = await memberSession(bot, token);
  } catch (error) {
    if (!(error instanceof MemberAuthError)) throw error;
    expired = true;
  }
  const gctx = list.length && bot.discord ? await getGuildContext(bot).catch(() => null) : null;
  const draws = list.length ? ((await bot.store.getState(DRAWS)) ?? {}) : {};
  const contests = [];
  for (const c of list) contests.push(await contestView(bot, c, { session, now, gctx, draws }));
  return { enabled: contestsOn(config), contests, me: session ? describeMember(session) : null, expired, oauth: await oauthInfo(bot), now };
}

async function stillMember(bot, userId) {
  if (!bot.discord) return true;
  const gctx = await getGuildContext(bot);
  try {
    await bot.discord.get(`/guilds/${gctx.guild.id}/members/${userId}`);
    return true;
  } catch (error) {
    if (error instanceof DiscordError && error.status === 404) return false;
    throw error;
  }
}

// POST /panel/public/contests/:id/join - zapis. Od tej chwili liczą się zaproszenia i wiadomości tej osoby.
export async function joinContest(bot, { token, contestId, now = Date.now() }) {
  const session = await memberSession(bot, token);
  if (!session) throw new MemberAuthError('Najpierw połącz konto - zaloguj się przez Discord.');
  const config = await bot.store.getConfig();
  const c = visibleContests(config, now).find((x) => x.id === contestId);
  if (!c) throw new ContestError('Nie ma takiego eventu.');
  if (contestStatus(c, now) === 'ended') throw new ContestError('Ten event już się skończył.');
  if (!(await stillMember(bot, session.userId))) throw new ContestError('Nie ma Cię na serwerze - wróć na niego, żeby się zapisać.');
  const entry = await bot.store.addContestEntry({
    contestId: c.id,
    userId: session.userId,
    userTag: session.userTag,
    displayName: session.displayName,
    avatar: session.avatar,
  });
  return { joined: true, already: !entry };
}

// POST /panel/public/contests/:id/leave - wypisanie się. Postęp przepada (ponowny zapis liczy od nowa); po końcu
// eventu i po wylosowaniu już się nie da - wyniki są ostateczne, a rezygnację z nagrody załatwia administracja.
export async function leaveContest(bot, { token, contestId, now = Date.now() }) {
  const session = await memberSession(bot, token);
  if (!session) throw new MemberAuthError('Najpierw połącz konto - zaloguj się przez Discord.');
  const config = await bot.store.getConfig();
  const c = visibleContests(config, now).find((x) => x.id === contestId);
  if (!c) throw new ContestError('Nie ma takiego eventu.');
  if (contestStatus(c, now) === 'ended') throw new ContestError('Ten event już się skończył - wyniki są ostateczne.');
  const entry = (await bot.store.contestEntries(c.id)).find((e) => e.userId === session.userId);
  if (!entry) return { left: false, already: true };
  if (entry.wonAt) throw new ContestError('Wylosowano Cię w tym evencie - jeśli chcesz zrezygnować z nagrody, napisz do administracji.');
  await bot.store.removeContestEntry(c.id, session.userId);
  return { left: true, already: false };
}

// ---------- Kto się dostał (cron) ----------
// Trwające eventy (i te zakończone w ostatniej godzinie - ostatnie zaproszenia): osoby, które właśnie spełniły
// warunek, dostają znacznik qualified_at, a bot ogłasza to na kanale z panelu.
export async function contestsTick(bot, { now = Date.now() } = {}) {
  await ensureAnnounceChannel(bot).catch((error) => console.warn(`[eventy] Kanał ogłoszeń: ${error.message}`));
  const config = await bot.store.getConfig();
  // Ogłoszenie startu (zwykły tekst z @everyone na kanale ogłoszeń) - raz na event, gdy ruszył niedawno.
  if (config.contests?.announceChannelId) {
    const announced = (await bot.store.getState(ANNOUNCED)) ?? {};
    const start = contestList(config).filter((c) => c.announce !== false && !announced[c.id] && contestStatus(c, now) === 'live' && now - Date.parse(c.startsAt) < ANNOUNCE_LATE_MS);
    for (const c of start) await announceContest(bot, c, { now }).catch((error) => console.warn(`[eventy] Ogłoszenie eventu: ${error.message}`));
  }
  const list = contestList(config).filter((c) => Date.parse(c.startsAt) <= now && Date.parse(c.endsAt) + 60 * 60_000 > now);
  let marked = 0;
  for (const c of list) {
    const fresh = (await standings(bot, c, now)).filter((p) => p.reached && !p.qualifiedAt);
    if (!fresh.length) continue;
    const ids = await bot.store.markContestQualified(c.id, fresh.map((p) => p.userId));
    marked += ids.length;
    for (const p of fresh.filter((x) => ids.includes(x.userId))) {
      await logQualified(bot, config, c, p).catch((error) => console.warn(`[eventy] Ogłoszenie: ${error.message}`));
    }
  }
  // Losowanie samo: na koniec eventu albo w wybranym terminie (raz).
  const due = contestList(config).filter((c) => {
    const at = drawTime(c);
    return at !== null && at <= now && at + CONTEST_SHOW_AFTER_MS > now;
  });
  if (due.length) {
    const draws = (await bot.store.getState(DRAWS)) ?? {};
    for (const c of due.filter((x) => !draws[x.id])) await drawContest(bot, c.id, { by: null, now }).catch((error) => console.warn(`[eventy] Losowanie: ${error.message}`));
  }
  // Zwycięzcy na kanale ogłoszeń (@everyone): raz na losowanie, tylko świeże (do 6 h od losowania). Zwykle idzie
  // już przy losowaniu - tu dochodzą te, których wtedy nie dało się wysłać.
  if (config.contests?.announceChannelId) {
    const draws = (await bot.store.getState(DRAWS)) ?? {};
    const done = (await bot.store.getState(RESULTS)) ?? {};
    const fresh = contestList(config).filter((c) => {
      const d = draws[c.id];
      return c.announceResults !== false && d?.winners?.length && done[c.id] !== d.at && now - d.at < ANNOUNCE_LATE_MS;
    });
    for (const c of fresh) await announceResults(bot, c, draws[c.id]).catch((error) => console.warn(`[eventy] Ogłoszenie zwycięzców: ${error.message}`));
  }
  return marked;
}

// ---------- Losowanie ----------
// Liczba całkowita z [0, n) z kryptograficznego generatora, bez przewagi żadnej wartości: 2^32 nie dzieli się
// równo przez n, więc losy z niepełnego ostatniego przedziału odrzucamy i losujemy jeszcze raz.
export function randomInt(n, fill = (buf) => crypto.getRandomValues(buf)) {
  if (!(n > 1)) return 0;
  const limit = Math.floor(0x1_0000_0000 / n) * n;
  const buf = new Uint32Array(1);
  for (;;) {
    fill(buf);
    if (buf[0] < limit) return buf[0] % n;
  }
}
// Tasowanie Fishera-Yatesa na randomInt: każda kolejność jest równie prawdopodobna, pierwsze `n` osób wygrywa.
function pickRandom(list, n) {
  const pool = [...list];
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const r = randomInt(i + 1);
    [pool[i], pool[r]] = [pool[r], pool[i]];
  }
  return pool.slice(0, n);
}

// Losuje zwycięzców wśród osób, które teraz spełniają warunek (kolejne losowanie zastępuje poprzednie).
// by - kto losował (null = automatycznie po końcu eventu). Zwraca { winners: [...], pool }.
export async function drawContest(bot, contestId, { by = null, now = Date.now() } = {}) {
  const config = await bot.store.getConfig();
  const c = (config.contests?.list ?? []).find((x) => x.id === contestId);
  if (!c) throw new ContestError('Nie ma takiego eventu - może nie został jeszcze zapisany.');
  if (contestStatus(c, now) === 'upcoming') throw new ContestError('Event jeszcze się nie zaczął - nie ma kogo losować.');
  const eligible = (await standings(bot, c, now)).filter((p) => p.reached);
  const picked = pickRandom(eligible, Math.max(1, c.drawWinners || 1));
  await bot.store.setContestWinners(c.id, picked.map((p) => p.userId));
  const draws = (await bot.store.getState(DRAWS)) ?? {};
  draws[c.id] = { at: now, by, winners: picked.map((p) => p.userId), pool: eligible.length };
  await bot.store.setState(DRAWS, draws);
  await logDraw(bot, config, c, picked, { by, pool: eligible.length, now }).catch((error) => console.warn(`[eventy] Ogłoszenie losowania: ${error.message}`));
  if (picked.length && c.announceResults !== false && config.contests?.announceChannelId) {
    await announceResults(bot, c, draws[c.id]).catch((error) => console.warn(`[eventy] Ogłoszenie zwycięzców: ${error.message}`));
  }
  return { winners: picked.map((p) => ({ userId: p.userId, userTag: p.userTag, displayName: p.displayName })), pool: eligible.length };
}

async function logDraw(bot, config, c, picked, { by, pool, now = Date.now() }) {
  const { logChannelId, pingRoleId } = config.contests;
  if (!logChannelId || !bot.discord) return;
  const names = picked.map((p, i) => `${['🥇', '🥈', '🥉'][i] ?? '🏅'} <@${p.userId}>`);
  const ids = picked.map((p) => p.userId);
  await bot.discord.post(`/channels/${logChannelId}/messages`, {
    content: [pingRoleId ? `<@&${pingRoleId}>` : '', ...ids.map((id) => `<@${id}>`)].filter(Boolean).join(' ') || undefined,
    allowed_mentions: { users: ids, roles: pingRoleId ? [pingRoleId] : [] },
    embeds: [
      {
        color: embeds.COLORS.success,
        title: `🎲 Losowanie - ${c.name}`.slice(0, 256),
        description: [
          picked.length
            ? `**${picked.length === 1 ? 'Zwycięzca' : 'Zwycięzcy'}:**\n${names.join('\n')}`
            : 'Nikt nie spełnił warunku - nie było kogo losować.',
          ...(c.prize ? [`**Nagroda:** ${c.prize}`] : []),
          ...(picked.length && claimText(c) ? [`**Odbiór nagrody:** ${claimText(c)} (od ${discordTimestamp(claimDate(c, now), 'D')})`] : []),
          `-# Losowanie wśród ${pool} ${pool === 1 ? 'osoby, która się dostała' : `${plural(pool, ['osoby', 'osób', 'osób'])}, które się dostały`}${by ? ` · losował(a): ${by}` : c.drawMode === 'date' ? ' · automatycznie w zaplanowanym terminie' : ' · automatycznie po końcu eventu'}.`,
        ].join('\n'),
        footer: { text: embeds.BRAND },
        timestamp: new Date().toISOString(),
      },
    ],
    components: [{ type: 1, components: [{ type: 2, style: 5, label: 'Zobacz event', url: `${CONTEST_SITE}#${c.id}` }] }],
  });
}

async function logQualified(bot, config, c, p) {
  const { logChannelId, pingRoleId } = config.contests;
  if (!logChannelId || !bot.discord) return;
  const done = [];
  if (c.invites > 0) done.push(`zaprosił(a) **${unitText('invites', p.invites)}** (warunek: ${c.invites})`);
  if (c.messages > 0) done.push(`napisał(a) **${unitText('messages', p.messages)}** (warunek: ${c.messages})`);
  await bot.discord.post(`/channels/${logChannelId}/messages`, {
    ...(pingRoleId ? { content: `<@&${pingRoleId}>`, allowed_mentions: { roles: [pingRoleId] } } : { allowed_mentions: { parse: [] } }),
    embeds: [
      {
        color: embeds.COLORS.success,
        title: `✅ Dostał(a) się - ${c.name}`.slice(0, 256),
        description: [
          `<@${p.userId}> spełnił(a) warunek eventu: ${done.join(', ')}.`,
          ...(c.prize ? [`**Nagroda:** ${c.prize}`] : []),
          ...(c.prize && claimText(c) ? [`**Odbiór nagrody:** ${claimText(c)}`] : []),
          `**Koniec eventu:** ${discordTimestamp(Date.parse(c.endsAt), 'f')}`,
        ].join('\n'),
        footer: { text: `ID: ${p.userId} • ${embeds.BRAND}` },
        timestamp: new Date().toISOString(),
      },
    ],
    components: [{ type: 1, components: [{ type: 2, style: 5, label: 'Zobacz event', url: `${CONTEST_SITE}#${c.id}` }] }],
  });
}

// ---------- Ogłoszenie eventu (kanał ogłoszeń, @everyone) ----------
const pickOne = (list) => list[randomInt(list.length)];
// Kilka wersji zdań na początek, zapis i koniec - kolejne ogłoszenia lekko się różnią.
const ANNOUNCE_TEXT = {
  live: ['Rusza nowy event na serwerze.', 'Startuje nowy event na serwerze.', 'Od teraz trwa nowy event na serwerze.'],
  upcoming: ['Zapowiadamy nowy event na serwerze.', 'Już niedługo rusza nowy event na serwerze.', 'Szykujemy dla Was nowy event.'],
  joinLive: [
    'Żeby wziąć udział, zapisz się na stronie eventu przyciskiem pod tą wiadomością. Liczy się to, co zrobisz od chwili zapisu.',
    'Zapisz się na stronie eventu (przycisk poniżej). Postęp liczy się od chwili zapisu.',
    'Udział jest prosty: zapisz się na stronie eventu przyciskiem poniżej, a postęp będzie liczony od chwili zapisu.',
  ],
  joinUpcoming: [
    'Zapisać się możesz już teraz na stronie eventu (przycisk poniżej). Postęp zacznie się liczyć od startu.',
    'Zapisy są już otwarte na stronie eventu (przycisk poniżej), a postęp liczy się od startu eventu.',
  ],
  end: ['Powodzenia!', 'Powodzenia wszystkim!', 'Życzymy powodzenia!'],
};
const capitalize = (text) => text.charAt(0).toUpperCase() + text.slice(1);

// Treść ogłoszenia: zwykły tekst do 2000 znaków - nagłówek, opis eventu (skrócony, gdy trzeba) i najważniejsze
// informacje. Przed startem to zapowiedź (z datą startu), w trakcie - ogłoszenie startu.
export function announcementText(c, { now = Date.now(), pick = pickOne } = {}) {
  const status = contestStatus(c, now) === 'upcoming' ? 'upcoming' : 'live';
  const start = Date.parse(c.startsAt);
  const end = Date.parse(c.endsAt);
  const facts = [];
  if (status === 'upcoming') facts.push(`**Start:** ${discordTimestamp(start, 'F')} (${discordTimestamp(start, 'R')})`);
  facts.push(`**Zadanie:** ${capitalize(requirementText(c))}.`);
  if (c.invites > 0) {
    const age = c.minAccountDays ? ` i mają konto starsze niż ${c.minAccountDays} ${plural(c.minAccountDays, ['dzień', 'dni', 'dni'])}` : '';
    facts.push(`-# Liczą się osoby, które wejdą z Twojego zaproszenia, zostaną na serwerze${age}.`);
  }
  if (c.prize) facts.push(`**Nagroda:** ${c.prize}`);
  if (c.drawWinners > 0) {
    const when = c.drawMode === 'date' && c.drawAt ? ` (${discordTimestamp(Date.parse(c.drawAt), 'F')})` : c.drawMode === 'auto' ? ' (po końcu eventu)' : '';
    facts.push(`**Losowanie:** ${pl(c.drawWinners)} ${plural(c.drawWinners, ['zwycięzca', 'zwycięzców', 'zwycięzców'])} spośród osób, które spełnią warunek${when}.`);
  }
  if (claimText(c)) facts.push(`**Odbiór nagrody:** ${claimText(c)}.`);
  facts.push(`**Koniec eventu:** ${discordTimestamp(end, 'F')} (${discordTimestamp(end, 'R')})`);
  const head = ['@everyone', `# ${c.name}`, pick(ANNOUNCE_TEXT[status])];
  const tail = ['', facts.join('\n'), '', pick(ANNOUNCE_TEXT[status === 'live' ? 'joinLive' : 'joinUpcoming']), pick(ANNOUNCE_TEXT.end)];
  let description = String(c.description ?? '').trim();
  const room = 2000 - [...head, ...tail].join('\n').length - 2;
  if (description.length > room) description = `${description.slice(0, Math.max(0, room - 1)).trimEnd()}…`;
  return [...head, ...(description ? ['', description] : []), ...tail].join('\n');
}

// Wysyła ogłoszenie eventu na kanał ogłoszeń (z @everyone i przyciskiem do strony eventu) i zapamiętuje to.
export async function announceContest(bot, c, { now = Date.now() } = {}) {
  const config = await bot.store.getConfig();
  const channelId = config.contests?.announceChannelId;
  if (!channelId) throw new ContestError('Wybierz kanał ogłoszeń o eventach (ustawienia na górze zakładki Eventy).');
  if (!bot.discord) throw new ContestError('Bot nie jest połączony z Discordem.');
  if (contestStatus(c, now) === 'ended') throw new ContestError('Ten event już się skończył.');
  const message = await bot.discord.post(`/channels/${channelId}/messages`, {
    content: announcementText(c, { now }),
    allowed_mentions: { parse: ['everyone'] },
    components: [{ type: 1, components: [{ type: 2, style: 5, label: 'Zapisz się na event', url: `${CONTEST_SITE}#${c.id}` }] }],
  });
  const announced = (await bot.store.getState(ANNOUNCED)) ?? {};
  const ids = new Set(contestList(config).map((x) => x.id));
  const next = Object.fromEntries(Object.entries(announced).filter(([id]) => ids.has(id)));
  next[c.id] = now;
  await bot.store.setState(ANNOUNCED, next);
  return { channelId, messageId: message?.id ?? null };
}

// Panel: „Ogłoś teraz” - zapisany event, zaplanowany albo trwający (ogłoszenie startu); po końcu - „Ogłoś
// zwycięzców” (ostatnie losowanie).
export async function announceContestById(bot, contestId, options = {}) {
  const config = await bot.store.getConfig();
  const c = (config.contests?.list ?? []).find((x) => x.id === contestId);
  if (!c) throw new ContestError('Nie ma takiego eventu - zapisz zmiany, zanim go ogłosisz.');
  if (contestStatus(c, options.now ?? Date.now()) === 'ended') {
    const draw = ((await bot.store.getState(DRAWS)) ?? {})[c.id];
    if (!draw?.winners?.length) throw new ContestError('Ten event już się skończył i nikt w nim nie wygrał losowania - nie ma czego ogłosić.');
    return { ...(await announceResults(bot, c, draw)), kind: 'results' };
  }
  return { ...(await announceContest(bot, c, options)), kind: 'start' };
}

// ---------- Zwycięzcy (kanał ogłoszeń, @everyone) ----------
// Tylko kto wygrał - kto się dostał, idzie na kanał wyników, nie na ogłoszenia.
const RESULTS_TEXT = {
  ended: [
    ['Event dobiegł końca i znamy już zwycięzcę losowania.', 'Event się zakończył, a losowanie wyłoniło zwycięzcę.', 'Koniec eventu - mamy zwycięzcę losowania!'],
    ['Event dobiegł końca i znamy już zwycięzców losowania.', 'Event się zakończył, a losowanie wyłoniło zwycięzców.', 'Koniec eventu - mamy zwycięzców losowania!'],
  ],
  live: [['Mamy zwycięzcę losowania.', 'Losowanie za nami - oto zwycięzca.'], ['Mamy zwycięzców losowania.', 'Losowanie za nami - oto zwycięzcy.']],
  thanks: [
    ['Gratulacje dla zwycięzcy i dziękujemy wszystkim za udział!', 'Gratulujemy zwycięzcy i dziękujemy wszystkim za udział.', 'Gratulacje! Dzięki wszystkim za udział.'],
    ['Gratulacje dla zwycięzców i dziękujemy wszystkim za udział!', 'Gratulujemy zwycięzcom i dziękujemy wszystkim za udział.', 'Gratulacje! Dzięki wszystkim za udział.'],
  ],
};
// Treść: kto wygrał, nagroda, od kiedy odbiór, wśród ilu osób losowano. draw - { at, winners, pool }.
export function resultsText(c, draw, { pick = pickOne } = {}) {
  const winners = draw.winners ?? [];
  const many = winners.length > 1 ? 1 : 0;
  const pool = draw.pool ?? winners.length;
  const head = pick(RESULTS_TEXT[contestStatus(c, draw.at) === 'ended' ? 'ended' : 'live'][many]);
  const facts = [
    many ? `**Zwycięzcy:**\n${winners.map((id, i) => `${['🥇', '🥈', '🥉'][i] ?? '🏅'} <@${id}>`).join('\n')}` : `**Zwycięzca:** <@${winners[0]}>`,
  ];
  if (c.prize) facts.push(`**Nagroda:** ${c.prize}`);
  const claimAt = claimDate(c, draw.at);
  if (claimText(c) && claimAt) facts.push(`**Odbiór nagrody:** ${claimText(c)} (od ${discordTimestamp(claimAt, 'D')}).`);
  facts.push(`-# Losowanie wśród ${pl(pool)} ${pool === 1 ? 'osoby, która spełniła warunek' : `${plural(pool, ['osoby', 'osób', 'osób'])}, które spełniły warunek`}.`);
  const tail = [pick(RESULTS_TEXT.thanks[many])];
  if (c.prize) tail.push('Szczegóły odbioru nagrody znajdziesz na stronie eventu (przycisk poniżej).');
  return ['@everyone', `# Wyniki: ${c.name}`, head, '', facts.join('\n'), '', ...tail].join('\n').slice(0, 2000);
}

// Wysyła zwycięzców na kanał ogłoszeń (z @everyone, ping dla zwycięzców) i zapamiętuje to losowanie.
export async function announceResults(bot, c, draw) {
  const config = await bot.store.getConfig();
  const channelId = config.contests?.announceChannelId;
  if (!channelId) throw new ContestError('Wybierz kanał ogłoszeń o eventach (ustawienia na górze zakładki Eventy).');
  if (!bot.discord) throw new ContestError('Bot nie jest połączony z Discordem.');
  if (!draw?.winners?.length) throw new ContestError('Nikt nie wygrał losowania - nie ma kogo ogłosić.');
  const message = await bot.discord.post(`/channels/${channelId}/messages`, {
    content: resultsText(c, draw),
    allowed_mentions: { parse: ['everyone'], users: draw.winners },
    components: [{ type: 1, components: [{ type: 2, style: 5, label: 'Zobacz event', url: `${CONTEST_SITE}#${c.id}` }] }],
  });
  const done = (await bot.store.getState(RESULTS)) ?? {};
  const ids = new Set(contestList(config).map((x) => x.id));
  const next = Object.fromEntries(Object.entries(done).filter(([id]) => ids.has(id)));
  next[c.id] = draw.at;
  await bot.store.setState(RESULTS, next);
  return { channelId, messageId: message?.id ?? null };
}

const plainName = (text) =>
  String(text ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ł/g, 'l')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
// Kanał ogłoszeń: najpierw „ogłoszenia … enh” (np. 📢︳ogłoszenia-enh), potem pierwszy z „ogłoszenia” w nazwie.
export function findAnnounceChannel(channels) {
  const text = (channels ?? []).filter((c) => c.type === 0 || c.type === 5).sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  const isAnnounce = (c) => /ogloszeni/.test(plainName(c.name));
  return text.find((c) => isAnnounce(c) && /\benh\b/.test(plainName(c.name))) ?? text.find(isAnnounce) ?? null;
}
// Raz: domyślny kanał ogłoszeń eventów („ogłoszenia enh”), jeśli nikt go jeszcze nie wybrał w panelu.
async function ensureAnnounceChannel(bot) {
  if (!bot.discord || bot.cache.has(ANNOUNCE_DEFAULT)) return null;
  bot.cache.set(ANNOUNCE_DEFAULT, { at: Date.now(), value: true });
  if (await bot.store.getState(ANNOUNCE_DEFAULT)) return null;
  const config = await bot.store.getConfig();
  const channel = findAnnounceChannel(await bot.discord.get(`/guilds/${await resolveGuildId(bot)}/channels`));
  if (channel && !config.contests?.announceChannelId) await bot.store.updateConfig({ contests: { announceChannelId: channel.id } });
  await bot.store.setState(ANNOUNCE_DEFAULT, { at: Date.now(), channelId: channel?.id ?? null });
  return channel?.id ?? null;
}

// ---------- Panel ----------
// Zapisani z postępem (także osoby ukryte na stronie).
export async function contestDetails(bot, contestId, { now = Date.now() } = {}) {
  const config = await bot.store.getConfig();
  const c = (config.contests?.list ?? []).find((x) => x.id === contestId);
  if (!c) return null;
  const people = (await standings(bot, c, now)).map((p) => ({
    rank: p.rank,
    userId: p.userId,
    userTag: p.userTag,
    displayName: p.displayName,
    hidden: p.hidden,
    invites: p.invites,
    messages: p.messages,
    reached: p.reached,
    joinedAt: p.createdAt,
    qualifiedAt: p.qualifiedAt,
    won: Boolean(p.wonAt),
  }));
  const drawn = ((await bot.store.getState(DRAWS)) ?? {})[c.id] ?? null;
  return { contest: { ...c, status: contestStatus(c, now) }, entries: people, draw: drawn };
}

// Panel: czy logowanie przez Discord na stronie jest gotowe (adres strony na liście Redirects aplikacji).
export async function oauthStatus(bot) {
  let setup = await bot.store.getState('setup');
  if (setup?.oauthRedirect === false) setup = await refreshOAuthRedirect(bot, setup, { force: true });
  const using = setup?.oauthRedirectUri ?? (setup?.oauthRedirect === true ? LEGACY_REDIRECT : null);
  return { redirectUri: OAUTH_REDIRECT, registered: setup?.oauthRedirect ?? null, using, checkedAt: setup?.oauthCheckedAt ?? setup?.checkedAt ?? null };
}

export async function contestsCleanupTick(bot) {
  await bot.store.pruneMemberLinks();
  const config = await bot.store.getConfig();
  await bot.store.pruneContestData((config.contests?.list ?? []).map((c) => c.id));
}

// ---------- /polacz ----------
const polacz = {
  permission: null,
  defer: 'ephemeral',
  data: { name: 'polacz', description: '🔗 Połącz konto ze stroną eventów (gdy logowanie przez Discord nie działa)', contexts: [0] },
  async execute(ix, bot) {
    const config = await bot.store.getConfig();
    if (!contestsOn(config)) throw new ActionError('Eventy są wyłączone - administrator może je włączyć w panelu (zakładka „Eventy”).');
    const { url, expiresAt } = await issueMemberLink(bot, ix);
    const live = visibleContests(config).filter((c) => contestStatus(c) !== 'ended');
    const list = live.length
      ? live.map((c) => `• **${c.name}** - trzeba ${requirementText(c)}${contestStatus(c) === 'upcoming' ? `, start ${discordTimestamp(Date.parse(c.startsAt), 'R')}` : `, koniec ${discordTimestamp(Date.parse(c.endsAt), 'R')}`}`).join('\n')
      : 'Teraz nie trwa żaden event - połączenie i tak się przyda, gdy ruszy następny.';
    return ix.edit({
      embeds: [
        {
          color: embeds.COLORS.info,
          title: '🔗 Połącz konto ze stroną eventów',
          description: [
            'Kliknij przycisk poniżej - strona eventów otworzy się już połączona z Twoim kontem. Zapiszesz się tam do eventu i zobaczysz swój postęp.',
            '',
            list,
            '',
            `-# Link działa raz i wygasa ${discordTimestamp(expiresAt, 'R')}. Nie dawaj go nikomu - kto go otworzy, ten zostanie połączony z Twoim kontem.`,
          ].join('\n'),
          footer: { text: embeds.BRAND },
        },
      ],
      components: [{ type: 1, components: [{ type: 2, style: 5, label: 'Połącz konto', emoji: { name: '🔗' }, url }] }],
    });
  },
};

export const CONTEST_COMMANDS = [polacz];
