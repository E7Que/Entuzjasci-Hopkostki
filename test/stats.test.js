import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTestStore } from './support/db.js';
import { makeBot } from './support/discord.js';
import { backfillTick, computeStats, memberEventsPage, memberStats, parseMemberMessage, recordMemberJoin, recordMemberLeave, warsawMidnight } from '../supabase/functions/hopkostki-bot/lib/stats.js';
import { handlePanel } from '../supabase/functions/hopkostki-bot/lib/panel.js';
import { dayKey } from '../supabase/functions/hopkostki-bot/lib/levels.js';

const BOT = '900000000000000001';
const A = '111111111111111111';
const B = '222222222222222222';
const C = '333333333333333333';
const D = '444444444444444444';
const H = 60 * 60_000;
const DAY = 24 * H;
const iso = (ms) => new Date(ms).toISOString();
const snow = (ms, n = 0) => String((BigInt(ms - 1420070400000) << 22n) | BigInt(n));

// Embedy logu wejścia i wyjścia tego bota (logs.js).
const ourJoin = (id, at, { name = 'kostka', shown = 'Kostka', inviter = null, count = 500 } = {}) => ({
  id: snow(at),
  type: 0,
  author: { id: BOT, bot: true },
  timestamp: iso(at),
  embeds: [
    {
      author: { name: `${name} dołączył(a)` },
      thumbnail: { url: `https://cdn.discordapp.com/avatars/${id}/abc.png?size=128` },
      description: `<@${id}> ${shown}\n**Konto założone:** <t:1:f> (<t:1:R>)${inviter ? `\n**Zaprosił(a):** <@${inviter}> (zaproszenie \`kod1\`, użyte 3×) - zaprosił(a) już **2** osoby` : ''}`,
      footer: { text: `ID: ${id}${count ? ` • Członków: ${count}` : ''}` },
      timestamp: iso(at),
    },
  ],
});
const ourLeave = (id, at) => ({
  id: snow(at),
  type: 0,
  author: { id: BOT, bot: true },
  timestamp: iso(at),
  embeds: [{ author: { name: 'kostka wyszedł/wyszła' }, description: `<@${id}> Kostka\n**Zaproszony/a przez:** <@${B}> (\`kod1\`)`, footer: { text: `ID: ${id}` }, timestamp: iso(at) }],
});

test('odczyt logów: format tego bota, inne boty, wiadomości systemowe, bez głosowych i zwykłych osób', () => {
  const t = Date.UTC(2026, 9, 1, 12);
  const join = parseMemberMessage(ourJoin(A, t, { inviter: B, shown: 'Kost\\*ka' }), { botId: BOT });
  assert.equal(join.kind, 'join');
  assert.equal(join.userId, A);
  assert.equal(join.at, t);
  assert.equal(join.username, 'kostka');
  assert.equal(join.displayName, 'Kost*ka');
  assert.equal(join.inviterId, B);
  assert.equal(join.inviteCode, 'kod1');
  assert.equal(join.memberCount, 500);
  assert.equal(join.bot, false);

  const leave = parseMemberMessage(ourLeave(A, t + H), { botId: BOT });
  assert.equal(leave.kind, 'leave');
  assert.equal(leave.inviterId, B);

  // Log kanału głosowego tego bota („dołączył(a) do kanału głosowego”) to nie wejście na serwer.
  const voice = { id: snow(t), author: { id: BOT, bot: true }, timestamp: iso(t), embeds: [{ author: { name: 'kostka' }, description: `**<@${A}> dołączył(a) do kanału głosowego <#1>**`, footer: { text: `ID: ${A}` } }] };
  assert.equal(parseMemberMessage(voice, { botId: BOT }), null);
  assert.equal(parseMemberMessage(voice, { botId: null }), null);

  // Inny bot logujący (np. Carl-bot).
  const carlJoin = { id: snow(t), author: { id: '900000000000000002', bot: true }, timestamp: iso(t), embeds: [{ author: { name: 'Member joined' }, description: `<@${C}> 120th to join\ncreated 2 years ago`, footer: { text: `ID: ${C}` }, timestamp: iso(t) }] };
  const carlLeft = { ...carlJoin, embeds: [{ author: { name: 'Member left' }, description: `<@${C}> joined 3 days ago`, footer: { text: `ID: ${C}` } }] };
  const carlVoice = { ...carlJoin, embeds: [{ author: { name: 'Member joined voice channel' }, description: `<@${C}> joined #ogólny`, footer: { text: `ID: ${C}` } }] };
  assert.deepEqual([parseMemberMessage(carlJoin, { botId: BOT }).kind, parseMemberMessage(carlLeft, { botId: BOT }).kind], ['join', 'leave']);
  assert.equal(parseMemberMessage(carlJoin, { botId: BOT }).userId, C);
  assert.equal(parseMemberMessage(carlVoice, { botId: BOT }), null);

  // Wiadomość systemowa Discorda o dołączeniu: autorem jest nowa osoba.
  const system = parseMemberMessage({ id: snow(t), type: 7, author: { id: D, username: 'nowy', global_name: 'Nowy', avatar: 'h1' }, timestamp: iso(t) });
  assert.deepEqual([system.kind, system.userId, system.source, system.displayName, system.avatar], ['join', D, 'system', 'Nowy', 'h1']);

  // Zwykła osoba nie podrobi logu; powitanie innego bota liczy się tylko na kanale powitań.
  assert.equal(parseMemberMessage({ ...carlJoin, author: { id: A } }, { botId: BOT }), null);
  const hello = { id: snow(t), author: { id: '900000000000000003', bot: true }, timestamp: iso(t), content: `Witaj <@${D}> na serwerze!`, embeds: [] };
  assert.equal(parseMemberMessage(hello, { botId: BOT }), null);
  assert.equal(parseMemberMessage(hello, { botId: BOT, welcome: true }).kind, 'join');
  // Kanał wiadomości systemowych (czat): „dołączył do gry” innego bota to nie wejście na serwer.
  const game = { ...hello, content: `<@${D}> dołączył do gry!` };
  assert.equal(parseMemberMessage(game, { botId: BOT, welcome: true, generic: false }), null);
  assert.equal(parseMemberMessage(hello, { botId: BOT, welcome: true, generic: false }).kind, 'join');
});

test('zapis zdarzeń bez dubli między źródłami, ponowne wejście po wyjściu zostaje osobno', async () => {
  const { store } = await createTestStore();
  const t = Date.UTC(2026, 9, 1, 12);
  assert.deepEqual(await store.addMemberEvents([{ userId: A, kind: 'join', at: t, source: 'log', username: 'kostka', memberCount: 500 }]), { inserted: 1, updated: 0 });
  // To samo wejście z listy członków (30 s później) i z zaproszeń: uzupełnia wpis.
  assert.deepEqual(await store.addMemberEvents([{ userId: A, kind: 'join', at: t + 30_000, source: 'member', avatar: 'hash' }]), { inserted: 0, updated: 1 });
  await store.addMemberEvents([{ userId: A, kind: 'join', at: t + 5_000, source: 'invite', inviterId: B, inviteCode: 'kod1' }]);
  // Wyjście i powrót po 4 minutach: dwa nowe wpisy (wyjście pomiędzy rozdziela wejścia).
  await store.addMemberEvents([{ userId: A, kind: 'leave', at: t + 2 * 60_000, source: 'live' }]);
  await store.addMemberEvents([{ userId: A, kind: 'join', at: t + 4 * 60_000, source: 'live' }]);
  // Dubel w jednej partii.
  await store.addMemberEvents([
    { userId: C, kind: 'join', at: t, source: 'log' },
    { userId: C, kind: 'join', at: t + 1000, source: 'system', displayName: 'Ce' },
  ]);
  const rows = await store.query(`select user_id, kind, source, username, avatar, inviter_id, invite_code, member_count, display_name from bot.member_events where user_id in ('${A}', '${C}') order by at, id`);
  assert.equal(rows.length, 4);
  const first = rows.find((r) => r.user_id === A && r.source === 'log');
  assert.deepEqual([first.username, first.avatar, first.inviter_id, first.invite_code, first.member_count], ['kostka', 'hash', B, 'kod1', 500]);
  assert.deepEqual(rows.filter((r) => r.user_id === A).map((r) => r.kind), ['join', 'leave', 'join']);
  assert.equal(rows.find((r) => r.user_id === C).display_name, 'Ce');
  // Wiadomość systemowa przychodzi po akceptacji regulaminu (tu 3 dni po wejściu): to samo wejście.
  await store.addMemberEvents([{ userId: D, kind: 'join', at: t, source: 'member' }]);
  assert.deepEqual(await store.addMemberEvents([{ userId: D, kind: 'join', at: t + 3 * DAY, source: 'system', displayName: 'Dee' }]), { inserted: 0, updated: 1 });
  // Odwrotna kolejność (najpierw wiadomość systemowa): wpis dostaje wcześniejszą datę.
  await store.addMemberEvents([{ userId: B, kind: 'join', at: t + 20 * 60_000, source: 'system' }]);
  assert.deepEqual(await store.addMemberEvents([{ userId: B, kind: 'join', at: t, source: 'invite', inviterId: C }]), { inserted: 0, updated: 1 });
  const merged = await store.query(`select user_id, (extract(epoch from at) * 1000)::float8 as at, display_name, inviter_id from bot.member_events where user_id in ($1, $2) order by user_id`, [B, D]);
  assert.deepEqual(merged.map((r) => [r.user_id, Number(r.at)]), [[B, t], [D, t]]);
  assert.equal(merged.find((r) => r.user_id === D).display_name, 'Dee');
  // Wiadomość systemowa sprzed wejścia z listy członków to inne (wcześniejsze) wejście - osobny wpis.
  const E = '555555555555555555';
  await store.addMemberEvents([{ userId: E, kind: 'join', at: t, source: 'system' }]);
  assert.deepEqual(await store.addMemberEvents([{ userId: E, kind: 'join', at: t + 2 * DAY, source: 'member' }]), { inserted: 1, updated: 0 });
  // Złe dane odpadają.
  assert.deepEqual(await store.addMemberEvents([{ userId: 'x', kind: 'join', at: t }, { userId: A, kind: 'ban', at: t }, { userId: A, kind: 'join', at: NaN }]), { inserted: 0, updated: 0 });
});

test('wykres: liczba osób cofana od obecnej, niepełne przedziały, podsumowanie zakresu', () => {
  const now = Date.UTC(2026, 10, 29, 12);
  const day = (n) => now - n * DAY;
  const events = [
    // Stare wejście znane tylko z listy członków (przed logami).
    { userId: 'old', kind: 'join', at: day(400), bot: false, source: 'member' },
    // Logi od 20 dni temu.
    { userId: A, kind: 'join', at: day(20), bot: false, source: 'log' },
    { userId: 'gone', kind: 'leave', at: day(20) + H, bot: false, source: 'log' },
    { userId: B, kind: 'join', at: day(10), bot: false, source: 'log' },
    { userId: B, kind: 'leave', at: day(10) + 2 * H, bot: false, source: 'log' },
    { userId: C, kind: 'join', at: day(5), bot: false, source: 'live' },
    { userId: 'botx', kind: 'join', at: day(5), bot: true, source: 'live' },
    { userId: B, kind: 'join', at: day(2), bot: false, source: 'live' },
  ].sort((a, b) => a.at - b.at);
  const stats = computeStats({ events, current: 100, range: '30', now });
  assert.equal(stats.unit, 'day');
  assert.equal(stats.series.length, 30);
  const point = (n) => stats.series.find((p) => p.key === dayKey(day(n)));
  assert.equal(point(0).members, 100);
  // Dzień przed powrotem B: 99; przed wejściem C i bota: 97; przed pierwszym logiem (wejście A i wyjście): 97.
  assert.equal(point(3).members, 99);
  assert.equal(point(6).members, 97);
  assert.equal(point(21).members, 97);
  assert.equal(point(22).members, null);
  // Przed pierwszym logiem liczby osób nie znamy, a wejścia są niepełne.
  assert.equal(point(25).members, null);
  assert.equal(point(25).partialJoins, true);
  assert.equal(point(19).partialJoins, false);
  assert.equal(point(5).joins, 1); // bot się nie liczy
  const t = stats.totals;
  assert.deepEqual([t.joins, t.leaves, t.net, t.people, t.stayed, t.left, t.leftDay, t.returning], [4, 2, 2, 3, 3, 1, 1, 1]);
  assert.equal(t.medianStay, 2 * H);
  // Początek zakresu (30 dni temu) jest przed logami - nieznany; w zakresie 7 dni już znany.
  assert.equal(t.membersStart, null);
  assert.equal(t.membersNow, 100);
  assert.equal(computeStats({ events, current: 100, range: '7', now }).totals.membersStart, 97);
  assert.equal(t.prev.joinsComplete, false);

  // Cały czas: miesiące, od pierwszego wejścia.
  const all = computeStats({ events, current: 100, range: 'all', now });
  assert.equal(all.unit, 'month');
  assert.equal(all.series[0].key.slice(0, 7), dayKey(day(400)).slice(0, 7));
  // Dzienny odczyt poprawia cofanie (np. zdarzenia z czasu, gdy bot był rozłączony).
  const fixed = computeStats({ events, current: 100, daily: { [dayKey(day(4))]: { members: 90, onlineMax: 12 } }, range: '7', now });
  assert.equal(fixed.series.find((p) => p.key === dayKey(day(4))).members, 90);
  assert.equal(fixed.series.find((p) => p.key === dayKey(day(4))).onlineMax, 12);
});

test('północ w Polsce zimą i latem', () => {
  assert.equal(new Date(warsawMidnight('2026-01-15')).toISOString(), '2026-01-14T23:00:00.000Z');
  assert.equal(new Date(warsawMidnight('2026-07-15')).toISOString(), '2026-07-14T22:00:00.000Z');
});

test('historia: filtr, wyszukiwanie, kursor, kto zaprosił, czy jest na serwerze, wyrzucenie', async () => {
  const { store } = await createTestStore();
  const bot = makeBot({ store, discord: null });
  const t = Date.UTC(2026, 9, 1, 12);
  await store.query(`insert into bot.member_profiles (user_id, username, global_name, avatar) values ($1, 'zapraszacz', 'Zapraszacz', 'av1')`, [B]);
  await store.addMemberEvents([
    { userId: A, kind: 'join', at: t, source: 'live', username: 'kostka', displayName: 'Kostka' },
    { userId: A, kind: 'leave', at: t + 3 * H, source: 'live', username: 'kostka' },
    { userId: C, kind: 'join', at: t + H, source: 'live', username: 'ce' },
  ]);
  await store.query(`insert into bot.invite_joins (user_id, inviter_id, code, joined_at) values ($1, $2, 'kod1', $3::timestamptz)`, [C, B, iso(t + H + 5_000)]);
  await store.addCase({ type: 'kick', guildId: 'g1', userId: A, reason: 'test' });
  await store.query(`update bot.cases set created_at = $1::timestamptz`, [iso(t + 3 * H + 10_000)]);

  const all = await memberEventsPage(bot, {});
  assert.deepEqual(all.events.map((e) => `${e.kind}:${e.user.id}`), [`leave:${A}`, `join:${C}`, `join:${A}`]);
  const leave = all.events[0];
  assert.equal(leave.joinedAt, t);
  assert.equal(leave.reason, 'kick');
  assert.equal(leave.user.name, 'Kostka');
  const cJoin = all.events[1];
  assert.equal(cJoin.here, true);
  assert.equal(cJoin.inviter.id, B);
  assert.equal(cJoin.inviter.name, 'Zapraszacz');
  assert.equal(cJoin.inviter.avatar, `https://cdn.discordapp.com/avatars/${B}/av1.png?size=64`);
  assert.equal(cJoin.code, 'kod1');
  assert.equal(all.events[2].here, false);

  assert.deepEqual((await memberEventsPage(bot, { kind: 'join' })).events.map((e) => e.user.id), [C, A]);
  assert.deepEqual((await memberEventsPage(bot, { q: 'kost' })).events.map((e) => e.kind), ['leave', 'join']);
  assert.deepEqual((await memberEventsPage(bot, { q: C })).events.length, 1);
  const page1 = await memberEventsPage(bot, { limit: 2 });
  assert.equal(page1.events.length, 2);
  assert.ok(page1.next);
  const page2 = await memberEventsPage(bot, { limit: 2, before: page1.next });
  assert.deepEqual(page2.events.map((e) => `${e.kind}:${e.user.id}`), [`join:${A}`]);
  assert.equal(page2.next, null);

  // Kto zaprasza najwięcej (z tego, kto dalej jest na serwerze).
  assert.deepEqual(await store.topInviters({ from: 0 }), [{ userId: B, joins: 1, stayed: 1 }]);
});

test('na bieżąco: wejście i wyjście z gatewaya trafiają do historii', async () => {
  const { store } = await createTestStore();
  const bot = makeBot({ store, discord: null, env: { guildId: 'g1' } });
  const t = Date.now() - 1000;
  await recordMemberJoin(bot, { guild_id: 'g1', joined_at: iso(t), user: { id: A, username: 'kostka', global_name: 'Kostka', avatar: 'h' } });
  await recordMemberJoin(bot, { guild_id: 'inny', joined_at: iso(t), user: { id: B, username: 'obcy' } });
  await recordMemberLeave(bot, { guild_id: 'g1', user: { id: A, username: 'kostka' } });
  const rows = await store.query('select user_id, kind, source, display_name from bot.member_events order by at');
  assert.deepEqual(rows.map((r) => `${r.kind}:${r.user_id}:${r.source}`), [`join:${A}:live`, `leave:${A}:live`]);
  assert.equal(rows[0].display_name, 'Kostka');
});

// Atrapa Discorda dla wczytywania historii: kanały, lista członków i strony wiadomości (before = starsze).
function historyDiscord({ channels, messages, members, failOnce = null }) {
  const calls = [];
  let failed = false;
  return {
    calls,
    async get(path, { query = {} } = {}) {
      calls.push({ path, query });
      if (path === '/applications/@me') return { id: BOT, bot: { id: BOT }, flags: 1 << 15 };
      if (path === '/guilds/g1') return { id: 'g1', name: 'Serwer', system_channel_id: 'sys', roles: [], emojis: [], approximate_member_count: 3 };
      if (path === '/guilds/g1/channels') return channels;
      if (path === '/guilds/g1/members') return query.after === '0' ? members : [];
      if (path.startsWith('/guilds/g1/members/')) return { user: { id: BOT, bot: true }, roles: [] };
      const m = /^\/channels\/(\w+)\/messages$/.exec(path);
      if (m) {
        if (failOnce === m[1] && !failed) {
          failed = true;
          const error = new Error('limit');
          error.status = 429;
          throw error;
        }
        if (m[1] === 'tajny') {
          const error = new Error('Missing Access');
          error.status = 403;
          throw error;
        }
        const list = [...(messages[m[1]] ?? [])].sort((a, b) => (BigInt(b.id) > BigInt(a.id) ? 1 : -1));
        const before = query.before ? BigInt(query.before) : null;
        return list.filter((x) => before === null || BigInt(x.id) < before).slice(0, query.limit ?? 50);
      }
      throw new Error(`nieobsłużone ${path}`);
    },
  };
}

test('wczytywanie historii: lista członków, zaproszenia, logi po stronach i wiadomości systemowe', async () => {
  const { store } = await createTestStore();
  const t0 = Date.UTC(2026, 8, 28, 12);
  await store.updateConfig({ logs: { enabled: true, channelId: '700000000000000002', joinLeaveChannelId: '700000000000000001', messagesChannelId: '700000000000000003', events: { memberJoin: true, memberLeave: true } } });
  await store.query(`insert into bot.invite_joins (user_id, inviter_id, code, joined_at) values ($1, $2, 'kod9', $3::timestamptz)`, [C, B, iso(t0 + 50 * H + 3_000)]);
  // 150 wejść i wyjść w kanale logów wejść (dwie strony), wiadomości systemowe i zwykły czat.
  const jl = [];
  for (let i = 0; i < 150; i += 1) {
    const id = String(500000000000000000n + BigInt(i));
    jl.push(i % 3 === 2 ? ourLeave(id, t0 + i * H) : ourJoin(id, t0 + i * H));
  }
  jl.push({ ...ourJoin(C, t0 + 50 * H, { inviter: null }), id: snow(t0 + 50 * H, 7) });
  const sys = [
    { id: snow(t0 - 30 * DAY), type: 7, author: { id: D, username: 'dawny' }, timestamp: iso(t0 - 30 * DAY) },
    { id: snow(t0 - 29 * DAY), type: 0, author: { id: A, username: 'kostka' }, content: 'siema', timestamp: iso(t0 - 29 * DAY) },
  ];
  const discord = historyDiscord({
    channels: [
      { id: '700000000000000001', name: 'historia-dołączeń', type: 0 },
      { id: '700000000000000002', name: 'logi', type: 0 },
      { id: '700000000000000003', name: 'logi-wiadomości', type: 0 },
      { id: 'sys', name: 'witamy', type: 0 },
      { id: 'tajny', name: 'join-log-stary', type: 0 },
      { id: 'chat', name: 'ogólny', type: 0 },
    ],
    messages: { '700000000000000001': jl, sys, '700000000000000002': [] },
    members: [
      { user: { id: A, username: 'kostka' }, joined_at: iso(t0 - 300 * DAY) },
      { user: { id: C, username: 'ce' }, joined_at: iso(t0 + 50 * H + 1_000) },
      { user: { id: BOT, username: 'bot', bot: true }, joined_at: iso(t0 - 200 * DAY) },
    ],
    failOnce: 'sys',
  });
  const bot = makeBot({ store, discord, env: { guildId: 'g1' } });

  let result = await backfillTick(bot, { maxPages: 1 });
  assert.equal(result.done, false);
  const state = await store.getState('stats_backfill');
  // Logi wejść, domyślny kanał logów, kanał systemowy i kanał o nazwie od wejść; bez logów wiadomości i czatu.
  assert.deepEqual(state.channels.map((c) => c.id), ['700000000000000001', '700000000000000002', 'sys', 'tajny']);
  assert.equal(state.members.count, 3);
  for (let i = 0; i < 10 && !result.done; i += 1) result = await backfillTick(bot, { maxPages: 2 });
  assert.equal(result.done, true);
  const done = await store.getState('stats_backfill');
  const jlState = done.channels.find((c) => c.id === '700000000000000001');
  assert.deepEqual([jlState.pages, jlState.scanned, jlState.done], [2, 151, true]);
  assert.equal(done.channels.find((c) => c.id === 'tajny').error, 'bot nie ma dostępu do historii kanału');
  // Druga strona pytała o starsze wiadomości.
  assert.ok(discord.calls.some((c) => c.path === '/channels/700000000000000001/messages' && c.query.before));
  const count = async (where) => Number((await store.query(`select count(*)::int as n from bot.member_events where ${where}`))[0].n);
  assert.equal(await count(`source = 'log'`), 150);
  assert.equal(await count(`source = 'system' and user_id = '${D}'`), 1);
  // Wejście C: log + lista członków + zaproszenie = jeden wpis, z zapraszającym z bot.invite_joins.
  const cRows = await store.query(`select source, inviter_id, invite_code from bot.member_events where user_id = $1`, [C]);
  assert.equal(cRows.length, 1);
  assert.deepEqual([cRows[0].inviter_id, cRows[0].invite_code], [B, 'kod9']);
  assert.equal(await count(`user_id = '${A}'`), 1);
  // Gotowe: kolejne crony nic nie robią.
  assert.equal(await backfillTick(bot), null);

  // Panel: statystyki widzi pełny dostęp i rola z częścią „Statystyki”.
  const limited = { kind: 'session', full: false, sections: ['ustawienia'], user: { id: '1', tag: 'kasia' } };
  assert.equal((await handlePanel(bot, { method: 'GET', path: '/stats', auth: limited })).status, 403);
  const allowed = { ...limited, sections: ['statystyki'] };
  const res = await handlePanel(bot, { method: 'GET', path: '/stats', query: { range: '7' }, auth: allowed });
  assert.equal(res.status, 200);
  assert.equal(res.body.series.length, 7);
  assert.equal(res.body.backfill.state, 'done');
  assert.equal((await handlePanel(bot, { method: 'GET', path: '/stats/events', query: { kind: 'leave', limit: '5' }, auth: allowed })).body.events.length, 5);
  assert.equal((await handlePanel(bot, { method: 'POST', path: '/stats/backfill', auth: allowed })).status, 403);
  assert.equal((await handlePanel(bot, { method: 'POST', path: '/stats/backfill' })).status, 200);
  assert.equal(await store.getState('stats_backfill'), null);
});

test('statystyki dla panelu: obecna liczba osób z Discorda i aktywność z poziomów', async () => {
  const { store } = await createTestStore();
  const now = Date.now();
  await store.addMemberEvents([
    { userId: A, kind: 'join', at: now - 3 * DAY, source: 'live' },
    { userId: B, kind: 'join', at: now - 2 * DAY, source: 'live' },
    { userId: B, kind: 'leave', at: now - DAY, source: 'live' },
  ]);
  await store.query(`insert into bot.level_daily (user_id, day, xp, messages, voice_minutes) values ($1, $2::date, 10, 4, 30), ($3, $2::date, 5, 2, 0)`, [A, dayKey(now - DAY), C]);
  const discord = historyDiscord({ channels: [], messages: {}, members: [] });
  const bot = makeBot({ store, discord, env: { guildId: 'g1' } });
  const stats = await memberStats(bot, { range: '7', now });
  assert.equal(stats.totals.membersNow, 3);
  assert.equal(stats.series.at(-1).members, 3);
  const yesterday = stats.series.find((p) => p.key === dayKey(now - DAY));
  assert.deepEqual([yesterday.messages, yesterday.voice, yesterday.active, yesterday.leaves], [6, 30, 2, 1]);
  assert.equal(stats.levelsSince, dayKey(now - DAY));
  assert.deepEqual([stats.totals.joins, stats.totals.leaves], [2, 1]);
});
