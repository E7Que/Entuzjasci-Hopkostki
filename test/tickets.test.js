import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestStore } from './support/db.js';
import { fakeDiscord, makeBot, GUILD, snowflake } from './support/discord.js';
import { handleInteraction } from '../supabase/functions/hopkostki-bot/lib/interactions.js';
import { createHandler } from '../supabase/functions/hopkostki-bot/lib/app.js';
import { onMessageTicketClaim, purgeTicketArchive, refreshClipLinks, syncTicketPanel, ticketPanelMessage } from '../supabase/functions/hopkostki-bot/lib/tickets.js';
import { P } from '../supabase/functions/hopkostki-bot/lib/permissions.js';

const SUPPORT = '100000000000000080';
const CATEGORY = '100000000000000081';
const LOGS = '100000000000000082';
const PANEL_CHANNEL = '100000000000000083';

async function setup(tickets = {}) {
  const { store } = await createTestStore();
  const discord = fakeDiscord();
  const bot = makeBot({ store, discord });
  await store.updateConfig({ tickets: { enabled: true, categoryId: CATEGORY, supportRoleIds: [SUPPORT], logChannelId: LOGS, ...tickets } });
  return { store, discord, bot };
}

function click(customId, { user = 'target', roles = [], permissions = '0', type = 3, values, components, message, resolved } = {}) {
  return {
    type,
    id: 'i4',
    application_id: 'app',
    token: `tok-${customId.replace(/\W/g, '-')}`,
    guild_id: GUILD,
    channel_id: 'chan',
    member: { user: { id: user, username: user }, roles, permissions },
    message,
    data: { custom_id: customId, ...(values ? { values } : {}), ...(components ? { components } : {}), ...(resolved ? { resolved } : {}) },
  };
}

async function run(bot, body) {
  const result = await handleInteraction(body, bot);
  await result.task?.();
  return result;
}

const form = (value) => [{ type: 1, components: [{ type: 4, custom_id: 'value', value }] }];

test('panel ticketów: wysyłka na kanał, ponowna wysyłka aktualizuje tę samą wiadomość', async () => {
  const s = await setup({ types: [{ label: 'Pomoc', style: 'zielony', question: '' }, { label: 'Odwołanie', style: 'czerwony', question: 'Od czego się odwołujesz?' }] });
  const handle = createHandler(s.bot);
  const call = (body) =>
    handle(new Request('https://x.supabase.co/functions/v1/hopkostki-bot/panel/tickets/panel', { method: 'POST', headers: { 'x-panel-password': 'tajne' }, body: JSON.stringify(body) }));

  assert.equal((await call({ channelId: PANEL_CHANNEL })).status, 200);
  const panel = s.discord.state.channels.get(PANEL_CHANNEL)[0];
  assert.deepEqual(panel.components[0].components.map((b) => [b.label, b.style, b.custom_id]), [
    ['Pomoc', 3, 'tk|open|0'],
    ['Odwołanie', 4, 'tk|open|1'],
  ]);
  assert.equal((await call({ channelId: PANEL_CHANNEL })).status, 200);
  assert.equal(s.discord.state.channels.get(PANEL_CHANNEL).length, 1, 'bez duplikatu');
  assert.equal(s.discord.state.editedMessages.at(-1).id, panel.id);
});

test('wysłany panel ticketów sam nadąża za ustawieniami: po zapisie w panelu i w cronie, usunięta wiadomość bez ponownych prób', async () => {
  const s = await setup();
  const handle = createHandler(s.bot);
  const api = (path, method, body) => handle(new Request(`https://x.supabase.co/functions/v1/hopkostki-bot/panel${path}`, { method, headers: { 'x-panel-password': 'tajne', 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }));
  assert.equal((await api('/tickets/panel', 'POST', { channelId: PANEL_CHANNEL })).status, 200);
  const panel = s.discord.state.channels.get(PANEL_CHANNEL)[0];
  assert.equal(await syncTicketPanel(s.bot), false, 'świeżo wysłany - nic do poprawy');

  // Zapis z nowym eventem z klipami: wiadomość od razu dostaje przycisk „Event - Test” (bez „Wyślij panel”).
  const { config } = await (await api('/config', 'GET')).json();
  const before = s.discord.state.editedMessages.length;
  assert.equal((await api('/config', 'PUT', { ...config, tickets: { ...config.tickets, clipEvents: [{ name: 'Test', run: true }] } })).status, 200);
  const edited = s.discord.state.editedMessages.slice(before);
  assert.equal(edited.length, 1);
  assert.equal(edited[0].id, panel.id);
  assert.deepEqual(edited[0].body.components.at(-1).components.map((b) => b.label), ['Event - Test']);
  // Zapis bez zmian w ticketach i kolejny cron - bez edycji.
  await api('/config', 'PUT', { ...config, tickets: { ...config.tickets, clipEvents: [{ name: 'Test', run: true }] } });
  assert.equal(await syncTicketPanel(s.bot), false);
  assert.equal(s.discord.state.editedMessages.length, before + 1);

  // Zmiana, która ominęła panel (np. sprzed tej funkcji): cron ją dogania.
  await s.store.updateConfig({ tickets: { panel: { title: 'Nowy tytuł' } } });
  assert.equal(await syncTicketPanel(s.bot), true);
  assert.equal(s.discord.state.editedMessages.at(-1).body.embeds[0].title, 'Nowy tytuł');

  // Usunięta ręcznie wiadomość (Discord: 404): oznaczona, bez kolejnych prób.
  const { DiscordError } = await import('../supabase/functions/hopkostki-bot/lib/rest.js');
  let tries = 0;
  s.bot.discord.patch = async () => {
    tries += 1;
    throw new DiscordError(404, { message: 'Unknown Message', code: 10008 });
  };
  await s.store.updateConfig({ tickets: { panel: { title: 'Jeszcze inny' } } });
  assert.equal(await syncTicketPanel(s.bot), false);
  assert.equal((await s.store.getState('ticket_panel')).gone, true);
  assert.equal(await syncTicketPanel(s.bot), false);
  assert.equal(tries, 1, 'bez ponownych prób');
});

test('otwarcie ticketu: okienko z pytaniem, prywatny kanał, powitanie z przyciskami, limit otwartych', async () => {
  const s = await setup();
  const modal = await run(s.bot, click('tk|open|0'));
  assert.equal(modal.response.type, 9);
  assert.equal(modal.response.data.components[0].components[0].label, 'Opisz krótko swoją sprawę');

  await run(s.bot, click('tkm|open|0', { type: 5, components: form('Nie działa mi rola') }));
  const [channel] = s.discord.state.createdChannels;
  assert.equal(channel.name, 'ticket-0001');
  assert.equal(channel.type, 0);
  assert.equal(channel.parent_id, CATEGORY);
  const byId = Object.fromEntries(channel.permission_overwrites.map((o) => [o.id, o]));
  assert.equal(BigInt(byId[GUILD].deny) & P.VIEW_CHANNEL, P.VIEW_CHANNEL, 'inni nie widzą ticketu');
  assert.equal(BigInt(byId.target.allow) & P.SEND_MESSAGES, P.SEND_MESSAGES);
  assert.equal(BigInt(byId[SUPPORT].allow) & P.VIEW_CHANNEL, P.VIEW_CHANNEL);

  const welcome = s.discord.state.channels.get(channel.id)[0];
  assert.equal(welcome.content, '<@target>', 'bez pingowania obsługi - i tak widzi kanał');
  assert.equal(welcome.embeds[0].fields[0].value, 'Nie działa mi rola');
  assert.deepEqual(welcome.components[0].components.map((b) => b.label), ['Zamknij', 'Przejmij', 'Dodaj osobę']);
  assert.match(s.discord.state.webhook.at(-1).body.embeds[0].description, new RegExp(`<#${channel.id}>`));
  assert.equal(s.discord.state.channels.get(LOGS).length, 1, 'log otwarcia');

  await run(s.bot, click('tkm|open|0', { type: 5, components: form('drugi') }));
  assert.match(s.discord.state.webhook.at(-1).body.embeds[0].description, /Masz już otwarty ticket/);
  assert.equal(s.discord.state.createdChannels.length, 1);
});

test('wybór: Zgłoszenie albo Partnerstwo - formularz partnerstwa z linkiem, liczbą członków i powodem', async () => {
  const s = await setup();
  s.discord.state.publicInvites.fajny = {
    code: 'fajny',
    guild: { id: '200000000000000001', name: 'Fajny *Serwer*' },
    approximate_member_count: 243,
    approximate_presence_count: 57,
    expires_at: null,
  };
  s.discord.state.publicInvites.nasz = { code: 'nasz', guild: { id: GUILD, name: 'Entuzjaści Hopkostki' } };

  const { tickets } = await s.store.getConfig();
  const panel = ticketPanelMessage(tickets);
  assert.deepEqual(panel.components[0].components.map((b) => [b.label, b.emoji?.name, b.custom_id]), [
    ['Zgłoszenie', '📩', 'tk|open|0'],
    ['Partnerstwo', '🤝', 'tk|open|1'],
  ]);

  // Najpierw ekran z regulaminem partnerstw; formularz dopiero po „Akceptuję regulamin”.
  const rules = await run(s.bot, click('tk|open|1'));
  assert.equal(rules.response.type, 4);
  assert.equal(rules.response.data.flags, 64);
  assert.equal(rules.response.data.embeds[0].title, 'Regulamin - Partnerstwo');
  assert.match(rules.response.data.embeds[0].description, /prawdziwa/);
  assert.deepEqual(rules.response.data.components[0].components.map((b) => b.custom_id), ['tk|accept|1', 'tk|decline|1']);
  const declined = await run(s.bot, click('tk|decline|1'));
  assert.equal(declined.response.type, 7);
  assert.match(declined.response.data.embeds[0].description, /Bez akceptacji regulaminu/);
  assert.equal((await run(s.bot, click('tk|open|0'))).response.type, 9, 'Zgłoszenie bez regulaminu od razu pokazuje formularz');
  const modal = await run(s.bot, click('tk|accept|1'));
  assert.equal(modal.response.type, 9);
  assert.equal(modal.response.data.custom_id, 'tkm|open|1');
  const inputs = modal.response.data.components.map((row) => row.components[0]);
  assert.deepEqual(inputs.map((i) => [i.custom_id, i.label, i.style, i.required]), [
    ['f0', 'Link do serwera', 1, true],
    ['f1', 'Liczba członków', 1, true],
    ['f2', 'Powód', 2, true],
  ]);

  const answers = (link, count, why = 'Podobna tematyka, chętnie się wymienimy.') => [
    { type: 1, components: [{ type: 4, custom_id: 'f0', value: link }] },
    { type: 1, components: [{ type: 4, custom_id: 'f1', value: count }] },
    { type: 1, components: [{ type: 4, custom_id: 'f2', value: why }] },
  ];
  // Z panelu (publiczna wiadomość) - błędna liczba: nic nie powstaje, odpowiedzi zostają w wiadomości z błędem.
  const wrong = await run(s.bot, click('tkm|open|1', { type: 5, components: answers('discord.gg/fajny', 'około 1,5k'), message: { id: 'panel', flags: 0 } }));
  assert.equal(wrong.response.type, 5);
  const error = s.discord.state.webhook.at(-1).body;
  assert.match(error.embeds[0].description, /Liczba członków.*jedną liczbę/);
  assert.deepEqual(error.embeds[0].fields.map((f) => [f.name, f.value]), [
    ['Link do serwera', 'https://discord.gg/fajny'],
    ['Liczba członków', 'około 1,5k'],
    ['Powód', 'Podobna tematyka, chętnie się wymienimy.'],
  ]);
  assert.equal(error.components[0].components[0].custom_id, 'tk|retry|1');
  assert.equal(s.discord.state.createdChannels.length, 0);

  // „Popraw formularz” otwiera okienko z wpisanymi wcześniej odpowiedziami.
  const retry = await run(s.bot, click('tk|retry|1', { message: { id: 'err', flags: 64, embeds: error.embeds } }));
  assert.equal(retry.response.type, 9);
  assert.deepEqual(retry.response.data.components.map((row) => row.components[0].value), [
    'https://discord.gg/fajny',
    'około 1,5k',
    'Podobna tematyka, chętnie się wymienimy.',
  ]);

  // Wysłane z wiadomości z błędem - aktualizuje ją (typ 6) zamiast dodawać nową.
  const fromError = { type: 5, message: { id: 'err', flags: 64 } };
  const dead = await run(s.bot, click('tkm|open|1', { ...fromError, components: answers('https://discord.com/invite/martwy', '1500') }));
  assert.equal(dead.response.type, 6);
  assert.match(s.discord.state.webhook.at(-1).body.embeds[0].description, /discord\.gg\/martwy nie działa/);
  await run(s.bot, click('tkm|open|1', { ...fromError, components: answers('https://discord.gg/nasz', '1500') }));
  assert.match(s.discord.state.webhook.at(-1).body.embeds[0].description, /naszego serwera/);
  await run(s.bot, click('tkm|open|1', { ...fromError, components: answers('mój serwer', '1500') }));
  assert.match(s.discord.state.webhook.at(-1).body.embeds[0].description, /wklej link zaproszenia/);
  assert.equal(s.discord.state.createdChannels.length, 0);

  await run(s.bot, click('tkm|open|1', { ...fromError, components: answers('Zapraszam: https://discord.gg/fajny !', '1 500') }));
  assert.match(s.discord.state.webhook.at(-1).body.embeds[0].description, /Ticket utworzony/);
  const [channel] = s.discord.state.createdChannels;
  const welcome = s.discord.state.channels.get(channel.id)[0];
  assert.equal(welcome.embeds[0].title, 'Ticket #0001 • Partnerstwo');
  assert.match(welcome.embeds[0].description, /Dzięki za chęć nawiązania partnerstwa/, 'własne powitanie rodzaju ticketu');
  const fields = Object.fromEntries(welcome.embeds[0].fields.map((f) => [f.name, f.value]));
  assert.equal(fields['Link do serwera'], 'https://discord.gg/fajny');
  assert.equal(fields['Liczba członków'], '1500');
  assert.equal(fields['Powód'], 'Podobna tematyka, chętnie się wymienimy.');
  assert.equal(fields['Serwer z zaproszenia'], '**Fajny \\*Serwer\\*** • 243 członków • 57 online', 'prawdziwa liczba członków dla obsługi');
  const log = s.discord.state.channels.get(LOGS).at(-1);
  assert.equal(log.embeds[0].fields.length, 5);
  assert.equal(fields['Regulamin'], '✅ Zaakceptowany przed otwarciem ticketu');

  const ticket = (await s.store.listTickets())[0];
  assert.equal(ticket.type, 'Partnerstwo');
  assert.equal(
    ticket.subject,
    'Link do serwera: https://discord.gg/fajny\nSerwer z zaproszenia: Fajny *Serwer* (243 członków)\nLiczba członków: 1500\nPowód: Podobna tematyka, chętnie się wymienimy.',
  );
});

test('eventy z klipami: przycisk „Event - nazwa”, regulamin klipów, okienko z runem od-do i linkiem, ticket ze zgłoszeniem', async () => {
  const s = await setup({ clipEvents: [{ id: 'poz000000001', name: 'Poziomy', run: true, style: 'zielony', short: 'poz', prefix: 'tkt', role: '900000000000000077' }, { name: 'Bez runu', run: false }] });
  const { tickets } = await s.store.getConfig();
  const panel = ticketPanelMessage(tickets);
  assert.equal(panel.components.length, 2, 'eventy w osobnym rzędzie pod rodzajami ticketów');
  assert.deepEqual(panel.components[1].components.map((b) => [b.label, b.style, b.custom_id]), [
    ['Event - Poziomy', 3, 'tk|ev|0'],
    ['Event - Bez runu', 1, 'tk|ev|1'],
  ], 'własny kolor przycisku, domyślnie niebieski');

  // Najpierw regulamin klipów (z ustawień), okienko dopiero po „Akceptuję regulamin”.
  const rules = await run(s.bot, click('tk|ev|0'));
  assert.equal(rules.response.type, 4);
  assert.equal(rules.response.data.flags, 64);
  assert.equal(rules.response.data.embeds[0].title, 'Regulamin klipów - Event - Poziomy');
  assert.match(rules.response.data.embeds[0].description, /cały run/);
  assert.deepEqual(rules.response.data.components[0].components.map((b) => b.custom_id), ['tk|evok|0', 'tk|evno|0']);
  const declined = await run(s.bot, click('tk|evno|0'));
  assert.equal(declined.response.type, 7);
  assert.match(declined.response.data.embeds[0].description, /Bez akceptacji regulaminu klipów/);
  const modal = await run(s.bot, click('tk|evok|0'));
  assert.equal(modal.response.type, 9);
  assert.equal(modal.response.data.custom_id, 'tkm|ev|0');
  assert.equal(modal.response.data.title, 'Event - Poziomy');
  assert.deepEqual(modal.response.data.components.map((c) => [c.type, c.label, c.component.type, c.component.custom_id, c.component.required]), [
    [18, 'Run (od - do)', 4, 'run', true],
    [18, 'Link do klipu', 4, 'clip', false],
    [18, 'Plik z klipem', 19, 'file', false],
    [18, 'TikTok (@)', 4, 'tiktok', false],
  ], 'jeden run (od - do), bez %; link albo wgrany plik; nieobowiązkowy TikTok');
  assert.equal(modal.response.data.components[3].description, 'Nieobowiązkowe. Twoja nazwa na TikToku albo link do profilu.');
  assert.equal(modal.response.data.components[2].description, 'Do 20 MB plik trafi do ticketu na stałe, większy jako link, który bot odnawia.');
  const plain = await run(s.bot, click('tk|evok|1'));
  assert.deepEqual(plain.response.data.components.map((c) => c.component.custom_id), ['clip', 'file', 'tiktok'], 'bez runu - link albo plik');

  const values = (runText, clip, file = [], tiktok = '') => [
    { type: 18, id: 1, component: { type: 4, id: 2, custom_id: 'run', value: runText } },
    { type: 18, id: 3, component: { type: 4, id: 4, custom_id: 'clip', value: clip } },
    { type: 18, id: 5, component: { type: 19, id: 6, custom_id: 'file', values: file } },
    { type: 18, id: 7, component: { type: 4, id: 8, custom_id: 'tiktok', value: tiktok } },
  ];
  // Wysłane z ekranu regulaminu (wiadomość tylko dla tej osoby) - aktualizuje ją. Zły run: nic nie powstaje.
  const fromRules = { type: 5, message: { id: 'regulamin', flags: 64 } };
  const wrong = await run(s.bot, click('tkm|ev|0', { ...fromRules, components: values('100-30', 'https://youtu.be/abc123') }));
  assert.equal(wrong.response.type, 6);
  const error = s.discord.state.webhook.at(-1).body;
  assert.match(error.embeds[0].description, /Początek runu musi być mniejszy niż koniec/);
  assert.deepEqual(error.embeds[0].fields.map((f) => [f.name, f.value]), [
    ['Run (od - do)', '100-30'],
    ['Link do klipu', 'https://youtu.be/abc123'],
    ['TikTok (@)', '-'],
  ]);
  assert.equal(error.components[0].components[0].custom_id, 'tk|evfix|0');
  await run(s.bot, click('tkm|ev|0', { ...fromRules, components: values('0-100', 'mój klip') }));
  assert.match(s.discord.state.webhook.at(-1).body.embeds[0].description, /Wklej pełny link do klipu/);
  // Linki z Medala nie są przyjmowane (też z www i z podstronami).
  for (const medal of ['https://medal.tv/games/geometry-dash/clips/abc', 'www.medal.tv/clip/xyz']) {
    await run(s.bot, click('tkm|ev|0', { ...fromRules, components: values('0-100', medal) }));
    assert.match(s.discord.state.webhook.at(-1).body.embeds[0].description, /Linków z Medala nie przyjmujemy - wrzuć klip na YouTube albo Dysk Google/);
  }
  await run(s.bot, click('tkm|ev|0', { ...fromRules, components: values('0-120', 'https://youtu.be/abc123') }));
  assert.match(s.discord.state.webhook.at(-1).body.embeds[0].description, /dwie liczby od 0 do 100/);
  await run(s.bot, click('tkm|ev|0', { ...fromRules, components: values('0-100', '') }));
  assert.match(s.discord.state.webhook.at(-1).body.embeds[0].description, /Wklej link do klipu albo wgraj plik z klipem/);
  // TikTok: nazwa z @ albo link do profilu; krótki link (vm.tiktok.com) nie mówi, czyj to profil.
  await run(s.bot, click('tkm|ev|0', { ...fromRules, components: values('0-100', 'https://youtu.be/abc123', [], 'https://vm.tiktok.com/ZM1abc/') }));
  const badTiktok = s.discord.state.webhook.at(-1).body.embeds[0];
  assert.match(badTiktok.description, /Nazwę na TikToku wpisz z @, np\. @twojanazwa/);
  assert.equal(badTiktok.fields.at(-1).value, 'https://vm.tiktok.com/ZM1abc/', 'wpisana wartość wraca do poprawienia');
  const zip = { '900000000000000001': { id: '900000000000000001', filename: 'klip.zip', size: 2048, content_type: 'application/zip', url: 'https://cdn.discordapp.com/ephemeral-attachments/1/2/klip.zip' } };
  await run(s.bot, click('tkm|ev|0', { ...fromRules, components: values('0-100', '', ['900000000000000001']), resolved: { attachments: zip } }));
  assert.match(s.discord.state.webhook.at(-1).body.embeds[0].description, /Wgraj plik wideo[\s\S]*Plik trzeba wgrać jeszcze raz/);
  assert.equal(s.discord.state.createdChannels.length, 0);

  // „Popraw formularz” - wpisane odpowiedzi wracają do pól.
  const fix = await run(s.bot, click('tk|evfix|0', { message: { id: 'err', flags: 64, embeds: error.embeds } }));
  assert.equal(fix.response.type, 9);
  assert.deepEqual(fix.response.data.components.slice(0, 2).map((c) => c.component.value), ['100-30', 'https://youtu.be/abc123']);

  // Poprawne: ticket ze zgłoszeniem (run, link, regulamin) dla obsługi.
  await run(s.bot, click('tkm|ev|0', { type: 5, message: { id: 'err', flags: 64 }, components: values('30 - 100', 'youtu.be/abc123', [], 'https://www.tiktok.com/@kot_ek?lang=pl') }));
  assert.match(s.discord.state.webhook.at(-1).body.embeds[0].description, /Zgłoszenie wysłane - ticket: <#/);
  const [channel] = s.discord.state.createdChannels;
  assert.equal(channel.name, 'tkt-poz-0001', 'nazwa kanału: początek, skrót i numer eventu');
  assert.equal(channel.topic, 'tkt-poz-0001 • target • Event - Poziomy', 'opis kanału z tą samą nazwą');
  const welcome = s.discord.state.channels.get(channel.id)[0];
  assert.equal(welcome.embeds[0].title, 'tkt-poz-0001 • Event - Poziomy', 'w powitaniu nazwa z kanału zamiast #0001');
  assert.equal(s.discord.state.channels.get(LOGS).at(-1).embeds[0].title, 'Otwarto ticket tkt-poz-0001');
  assert.match(welcome.embeds[0].description, /Obsługa obejrzy klip/);
  const fields = Object.fromEntries(welcome.embeds[0].fields.map((f) => [f.name, f.value]));
  assert.deepEqual(fields, {
    Run: '30-100',
    'Link do klipu': 'https://youtu.be/abc123',
    TikTok: '[@kot\\_ek](https://www.tiktok.com/@kot_ek)',
    Regulamin: '✅ Zaakceptowany przed otwarciem ticketu',
  }, 'TikTok jako link do profilu');
  const ticket = (await s.store.listTickets())[0];
  assert.equal(ticket.type, 'Event - Poziomy');
  assert.equal(ticket.label, 'tkt-poz-0001', 'nazwa zapamiętana do zamknięcia i panelu');
  assert.equal(ticket.eventId, 'poz000000001', 'event zapamiętany (rola po akceptacji)');
  assert.equal(ticket.subject, 'Run: 30-100\nLink do klipu: https://youtu.be/abc123\nTikTok: @kot_ek');
  assert.deepEqual(welcome.components[0].components.map((b) => [b.emoji.name, b.label, b.style, b.custom_id]), [
    ['✅', 'Zaakceptowano', 3, `tk|rvok|${ticket.id}`],
    ['❌', 'Odrzucono', 4, `tk|rvno|${ticket.id}`],
    ['❗', 'Coś nie pasuje', 2, `tk|rvfix|${ticket.id}`],
  ], 'na górze ticketu ocena zgłoszenia');
  assert.deepEqual(welcome.components[1].components.map((b) => b.label), ['Zamknij', 'Przejmij', 'Dodaj osobę'], 'pod spodem zwykłe przyciski ticketu');

  // Ocena: tylko obsługa; znaczek przed nazwą kanału (kolejna ocena go podmienia) i wiadomość dla autora.
  assert.match((await run(s.bot, click(`tk|rvok|${ticket.id}`))).response.data.embeds[0].description, /tylko obsługa/);
  // ✅ daje autorowi rolę ustawioną przy evencie.
  const roles = () => s.discord.state.members.get('target').roles;
  const reply = () => s.discord.state.webhook.at(-1).body.embeds[0].description;
  await run(s.bot, click(`tk|rvok|${ticket.id}`, { user: 'mod1', roles: [SUPPORT] }));
  assert.deepEqual(s.discord.state.channelEdits.at(-1), { id: channel.id, body: { name: '✅-tkt-poz-0001' } });
  assert.match(reply(), /Oznaczono: ✅ Zaakceptowano\. Kanał nazywa się teraz ✅-tkt-poz-0001\. Autor dostał rolę <@&900000000000000077>\./);
  const verdict = s.discord.state.channels.get(channel.id).at(-1);
  assert.equal(verdict.content, '<@target> ✅ Zgłoszenie zaakceptowane. Dostajesz rolę <@&900000000000000077>. Oznaczył(a): <@mod1>.');
  assert.deepEqual(verdict.allowed_mentions, { users: ['target'] }, 'wzmianka roli nikogo nie pinguje');
  assert.deepEqual(roles(), ['r-member', '900000000000000077']);
  assert.equal(s.discord.state.calls.find((c) => c.method === 'PUT' && c.path === '/guilds/g1/members/target/roles/900000000000000077').reason, 'Ocena zgłoszenia tkt-poz-0001 (mod1)');
  assert.equal((await s.store.getTicket(ticket.id)).grantedRoleId, '900000000000000077');
  // Zmiana oceny: bot zabiera rolę daną przy akceptacji.
  await run(s.bot, click(`tk|rvfix|${ticket.id}`, { user: 'mod1', roles: [SUPPORT] }));
  assert.equal(s.discord.state.channelEdits.at(-1).body.name, '❗-tkt-poz-0001', 'znaczek podmieniony, nie doklejony');
  assert.match(reply(), /Zabrano rolę <@&900000000000000077> daną przy akceptacji\./);
  assert.equal(s.discord.state.channels.get(channel.id).at(-1).content, '<@target> ❗ Coś nie pasuje w zgłoszeniu. Oznaczył(a): <@mod1>.');
  assert.deepEqual(roles(), ['r-member']);
  assert.equal((await s.store.getTicket(ticket.id)).grantedRoleId, null);
  // Limit Discorda (2 zmiany nazwy na 10 minut): informacja, za ile spróbować, bez wiadomości dla autora.
  const { DiscordError } = await import('../supabase/functions/hopkostki-bot/lib/rest.js');
  const patch = s.bot.discord.patch;
  s.bot.discord.patch = async (path, body, options) => {
    if (/^\/channels\/\d+$/.test(path)) throw new DiscordError(429, { message: 'You are being rate limited.', retry_after: 412.5 });
    return patch(path, body, options);
  };
  const before = s.discord.state.channels.get(channel.id).length;
  await run(s.bot, click(`tk|rvno|${ticket.id}`, { user: 'mod1', roles: [SUPPORT] }));
  assert.match(s.discord.state.webhook.at(-1).body.embeds[0].description, /tylko 2 razy na 10 minut - spróbuj za 7 min/);
  assert.equal(s.discord.state.channels.get(channel.id).length, before);
  s.bot.discord.patch = patch;

  // Autor miał już rolę (np. z wcześniejszego zgłoszenia): ✅ jej nie daje, więc ❌ jej nie zabiera. Ticket sprzed
  // zapamiętywania eventu znajduje event po nazwie.
  await s.store.updateTicket(ticket.id, { eventId: null });
  roles().push('900000000000000077');
  await run(s.bot, click(`tk|rvok|${ticket.id}`, { user: 'mod1', roles: [SUPPORT] }));
  assert.match(reply(), /<@target> ma już rolę <@&900000000000000077>\./);
  assert.equal(s.discord.state.channels.get(channel.id).at(-1).content, '<@target> ✅ Zgłoszenie zaakceptowane. Oznaczył(a): <@mod1>.');
  await run(s.bot, click(`tk|rvno|${ticket.id}`, { user: 'mod1', roles: [SUPPORT] }));
  assert.deepEqual(roles(), ['r-member', '900000000000000077'], 'rola sprzed akceptacji zostaje');
  assert.ok(!/rol/.test(reply()));
  // Bot nie może dać roli (uprawnienia albo rola wyżej niż bot): ocena przechodzi, obsługa wie, co poprawić.
  roles().pop();
  const put = s.bot.discord.put;
  s.bot.discord.put = async (path, body, options) => {
    if (/\/roles\//.test(path)) throw new DiscordError(403, { message: 'Missing Permissions', code: 50013 });
    return put(path, body, options);
  };
  await run(s.bot, click(`tk|rvok|${ticket.id}`, { user: 'mod1', roles: [SUPPORT] }));
  s.bot.discord.put = put;
  assert.match(reply(), /Oznaczono: ✅ Zaakceptowano\..* Nie udało się dać roli <@&900000000000000077>: bot potrzebuje uprawnienia „Zarządzanie rolami” i swojej roli wyżej niż ta rola\./);
  assert.equal(s.discord.state.channels.get(channel.id).at(-1).content, '<@target> ✅ Zgłoszenie zaakceptowane. Oznaczył(a): <@mod1>.');
  assert.equal((await s.store.getTicket(ticket.id)).grantedRoleId, null);

  // Wgrany plik do 20 MB: bot pobiera go i wysyła do ticketu jako stały załącznik (bez linku, który wygasa).
  const fetched = [];
  s.bot.fetch = async (url) => {
    fetched.push(url);
    return new Response('KLIP', { status: 200 });
  };
  const ex = Math.floor(Date.now() / 1000) + 86_400;
  const fileUrl = (name) => `https://cdn.discordapp.com/ephemeral-attachments/1/2/${name}?ex=${ex.toString(16)}&is=6a000000&hm=abc`;
  const upload = (id, filename, size, url) => ({ [id]: { id, filename, size, content_type: 'video/mp4', url } });
  const sendFile = (user, attachments, extra = {}) =>
    run(s.bot, { ...click('tkm|ev|0', { user, type: 5, message: { id: 'p', flags: 0 }, components: values('30-100', '', Object.keys(attachments)), resolved: { attachments } }), ...extra });
  const replyText = () => s.discord.state.webhook.at(-1).body.embeds[0].description.replace(/<#\w+>/, '<#kanał>');
  const ticketMessages = () => s.discord.state.channels.get(s.discord.state.createdChannels.at(-1).id);
  const fileField = (message) => Object.fromEntries(message.embeds[0].fields.map((f) => [f.name, f.value]))['Plik z klipem'];
  const links = async () => (await s.store.statesWithPrefix('clip_link:')).map((r) => r.value);

  await sendFile('maly', upload('900000000000000002', 'run 30-100.mp4', 12 * 1048576, fileUrl('run.mp4')), { attachment_size_limit: 50 * 1048576 });
  assert.equal(replyText(), 'Zgłoszenie wysłane - ticket: <#kanał>', 'plik w tickecie na stałe - bez uwagi o linku');
  assert.equal(s.discord.state.createdChannels.at(-1).name, 'tkt-poz-0002', 'kolejny numer tego eventu');
  const [smallWelcome, smallClip] = ticketMessages();
  assert.equal(smallWelcome.embeds[0].title, 'tkt-poz-0002 • Event - Poziomy');
  assert.equal(fileField(smallWelcome), 'run 30-100.mp4 (12,0 MB) - w wiadomości niżej');
  assert.equal(smallClip.content, '🎬 Klip od <@maly>: **run 30-100.mp4** (12,0 MB)');
  assert.deepEqual(smallClip.allowed_mentions, { parse: [] });
  assert.deepEqual(fetched, [fileUrl('run.mp4')], 'bot pobrał plik');
  const sent = s.discord.state.calls.filter((c) => c.files?.length).at(-1);
  assert.deepEqual(sent.files.map((f) => [f.name, f.type, new TextDecoder().decode(f.content)]), [['run 30-100.mp4', 'video/mp4', 'KLIP']]);
  assert.deepEqual(await links(), [], 'załącznika nie trzeba odnawiać');

  // Discord odrzuca plik (np. za duży dla bota): ten sam plik trafia do ticketu jako link z odliczaniem.
  const post = s.bot.discord.post;
  s.bot.discord.post = async (path, body, options) => {
    if (options?.files?.length) throw new DiscordError(413, { message: 'Request entity too large', code: 40005 });
    return post(path, body, options);
  };
  await sendFile('odrzucony', upload('900000000000000003', 'run.mp4', 15 * 1048576, fileUrl('odrzucony.mp4')));
  s.bot.discord.post = post;
  const linkNote = 'Zgłoszenie wysłane - ticket: <#kanał>\nPlik jest w tickecie jako link, który bot odnawia, dopóki ticket jest otwarty. Jeśli możesz, wklej tam też stały link do klipu (np. YouTube, Dysk Google).';
  assert.equal(replyText(), linkNote);
  const rejected = ticketMessages().at(-1);
  assert.equal(rejected.content, `🎬 Klip od <@odrzucony>: **run.mp4** (15,0 MB)\nLink ważny <t:${ex}:R> (do <t:${ex}:f>), bot odnawia go, dopóki ticket jest otwarty: ${fileUrl('odrzucony.mp4')}`);

  // Większy niż 20 MB albo niż limit z interakcji: od razu link, bez pobierania.
  fetched.length = 0;
  await sendFile('duzy', upload('900000000000000004', 'cały run.mp4', 349 * 1048576, fileUrl('duzy.mp4')));
  await sendFile('limit', upload('900000000000000005', 'run.mp4', 12 * 1048576, fileUrl('limit.mp4')), { attachment_size_limit: 10 * 1048576 });
  assert.equal(replyText(), linkNote);
  assert.deepEqual(fetched, [], 'za duży plik nie jest pobierany');
  const bigWelcome = s.discord.state.channels.get(s.discord.state.createdChannels.at(-2).id)[0];
  assert.equal(fileField(bigWelcome), 'cały run.mp4 (349,0 MB) - w wiadomości niżej');
  const bigClip = s.discord.state.channels.get(s.discord.state.createdChannels.at(-2).id).at(-1);
  assert.equal(bigClip.content, `🎬 Klip od <@duzy>: **cały run.mp4** (349,0 MB)\nLink ważny <t:${ex}:R> (do <t:${ex}:f>), bot odnawia go, dopóki ticket jest otwarty: ${fileUrl('duzy.mp4')}`);
  assert.deepEqual(
    (await links()).map((l) => [l.userId, l.filename, l.url, l.expiresAt]).sort(),
    [
      ['duzy', 'cały run.mp4', fileUrl('duzy.mp4'), ex * 1000],
      ['limit', 'run.mp4', fileUrl('limit.mp4'), ex * 1000],
      ['odrzucony', 'run.mp4', fileUrl('odrzucony.mp4'), ex * 1000],
    ],
    'linki zapamiętane do odnawiania',
  );

  // Link bez czasu wygaśnięcia w adresie: bez odliczania, z prośbą o szybkie pobranie. Inny event liczy od początku.
  const plainFile = upload('900000000000000006', 'run 30-100.mp4', 80 * 1048576, 'https://cdn.discordapp.com/ephemeral-attachments/1/2/duzy.mp4');
  await run(s.bot, click('tkm|ev|1', { user: 'bezczasu', type: 5, message: { id: 'p', flags: 0 }, components: values('', '', ['900000000000000006']).slice(1), resolved: { attachments: plainFile } }));
  assert.equal(replyText(), linkNote);
  assert.equal(s.discord.state.createdChannels.at(-1).name, 'ticket-0001', 'inny event liczy od początku; bez skrótu');
  assert.equal(ticketMessages().at(-1).content, '🎬 Klip od <@bezczasu>: **run 30-100.mp4** (80,0 MB)\nLink jest tymczasowy - pobierz plik od razu: https://cdn.discordapp.com/ephemeral-attachments/1/2/duzy.mp4');
  assert.equal((await links()).length, 3, 'link bez czasu wygaśnięcia nie jest odnawiany');

  // Odnawianie (cron): link daleko od wygaśnięcia zostaje; na 2 h przed - nowy link i nowe odliczanie w tej samej wiadomości.
  const refreshCalls = () => s.discord.state.calls.filter((c) => c.path === '/attachments/refresh-urls').length;
  const big = (await links()).find((l) => l.userId === 'duzy');
  const exAt = ex * 1000;
  assert.equal(await refreshClipLinks(s.bot, { now: exAt - 3 * 3_600_000 }), 0);
  assert.equal(refreshCalls(), 0, 'jeszcze za wcześnie');
  const ex2 = ex + 86_400;
  s.discord.state.refreshUrl = (original) => original.replace(/ex=[0-9a-f]+/, `ex=${ex2.toString(16)}`);
  // Wiadomość z linkiem usunięta w międzyczasie (np. przez obsługę): link znika z odnawiania.
  const deleted = (await links()).find((l) => l.userId === 'odrzucony');
  const patchMessage = s.bot.discord.patch;
  s.bot.discord.patch = async (path, body, options) => {
    if (path === `/channels/${deleted.channelId}/messages/${deleted.messageId}`) throw new DiscordError(404, { message: 'Unknown Message', code: 10008 });
    return patchMessage(path, body, options);
  };
  assert.equal(await refreshClipLinks(s.bot, { now: exAt - 3_600_000 }), 2);
  s.bot.discord.patch = patchMessage;
  assert.deepEqual((await links()).map((l) => l.userId).sort(), ['duzy', 'limit']);
  const edits = () => s.discord.state.editedMessages.filter((e) => e.channel === big.channelId && e.id === big.messageId);
  const freshUrl = fileUrl('duzy.mp4').replace(/ex=[0-9a-f]+/, `ex=${ex2.toString(16)}`);
  assert.deepEqual(edits().map((e) => e.body), [
    { content: `🎬 Klip od <@duzy>: **cały run.mp4** (349,0 MB)\nLink ważny <t:${ex2}:R> (do <t:${ex2}:f>), bot odnawia go, dopóki ticket jest otwarty: ${freshUrl}`, allowed_mentions: { parse: [] } },
  ], 'ta sama wiadomość z nowym linkiem i odliczaniem');
  assert.deepEqual((await links()).find((l) => l.userId === 'duzy'), { ...big, url: freshUrl, expiresAt: ex2 * 1000, triedAt: null });

  // Zamknięty ticket: koniec odnawiania, bez zapytań do Discorda.
  const limited = (await links()).find((l) => l.userId === 'limit');
  await s.store.updateTicket(limited.ticketId, { status: 'closed' });
  const callsBefore = s.discord.state.calls.length;
  assert.equal(await refreshClipLinks(s.bot, { now: exAt }), 0);
  assert.equal(s.discord.state.calls.length, callsBefore);
  assert.deepEqual((await links()).map((l) => l.userId), ['duzy']);

  // Discord nie odnawia: kolejna próba najwcześniej po 10 minutach; po wygaśnięciu bot pisze, że pliku już nie ma.
  s.discord.state.refreshError = new DiscordError(400, { message: 'Invalid Form Body', code: 50035 });
  const ex2At = ex2 * 1000;
  assert.equal(await refreshClipLinks(s.bot, { now: ex2At - 30 * 60_000 }), 0);
  const tried = refreshCalls();
  assert.equal((await links()).find((l) => l.userId === 'duzy').triedAt, ex2At - 30 * 60_000);
  assert.equal(await refreshClipLinks(s.bot, { now: ex2At - 25 * 60_000 }), 0);
  assert.equal(refreshCalls(), tried, 'bez ponownej próby przed upływem 10 minut');
  assert.equal(edits().length, 1, 'wiadomość bez zmian, dopóki link działa');
  await refreshClipLinks(s.bot, { now: ex2At + 60_000 });
  assert.equal(edits().length, 2);
  assert.equal(edits().at(-1).body.content, '🎬 Klip od <@duzy>: **cały run.mp4** (349,0 MB)\nDiscord usunął już ten plik - poproś autora o stały link (np. YouTube, Dysk Google) albo ponowne wgranie.');
  assert.deepEqual(await links(), [], 'wygasłe linki bez dalszych prób');
  s.discord.state.refreshError = null;
  s.discord.state.refreshUrl = null;

  // Odrzucone zgłoszenie (już otwarty ticket) nie zabiera numeru.
  await run(s.bot, click('tkm|ev|0', { type: 5, message: { id: 'p', flags: 0 }, components: values('0-100', 'https://youtu.be/xyz') }));
  assert.match(s.discord.state.webhook.at(-1).body.embeds[0].description, /Masz już otwarty ticket/);
  await run(s.bot, click('tkm|ev|0', { user: 'nastepny', type: 5, message: { id: 'p', flags: 0 }, components: values('0-100', 'https://youtu.be/xyz') }));
  assert.equal(s.discord.state.createdChannels.at(-1).name, 'tkt-poz-0006');

  // Bez regulaminu klipów: od razu okienko; nieaktualny przycisk i wyłączone tickety - komunikat.
  await s.store.updateConfig({ tickets: { clipRules: '' } });
  assert.equal((await run(s.bot, click('tk|ev|1', { user: 'drugi' }))).response.type, 9);
  assert.match((await run(s.bot, click('tk|ev|7'))).response.data.embeds[0].description, /nieaktualny/);
  await s.store.updateConfig({ tickets: { enabled: false } });
  assert.match((await run(s.bot, click('tk|ev|0'))).response.data.embeds[0].description, /wyłączone/);
});

test('eventy z klipami w ustawieniach: nazwa do 60 znaków, bez pustych i powtórek, najwyżej 10; regulamin do 3800 znaków', async () => {
  const s = await setup();
  const { handlePanel } = await import('../supabase/functions/hopkostki-bot/lib/panel.js');
  const config = (await s.store.getConfig());
  const list = [{ name: '  Poziomy  ', run: true, style: 'czerwony', short: 'Poziomy Łatwe!', prefix: 'tkt', role: '123456789012345678' }, { name: 'poziomy', run: false }, { name: '', run: true }, { name: 'X'.repeat(90), style: 'różowy', prefix: 'zly', role: '<@&1>' }, ...Array.from({ length: 12 }, (_, i) => ({ name: `E${i}`, run: false }))];
  const res = await handlePanel(s.bot, { method: 'PUT', path: '/config', body: { ...config, tickets: { ...config.tickets, clipEvents: list, clipRules: 'R'.repeat(5000) } } });
  assert.equal(res.status, 200, JSON.stringify(res.body).slice(0, 200));
  const saved = (await s.store.getConfig()).tickets;
  assert.equal(saved.clipEvents.length, 10);
  assert.deepEqual(saved.clipEvents.slice(0, 3).map(({ id, ...rest }) => rest), [
    { name: 'Poziomy', run: true, style: 'czerwony', short: 'poziomy-latw', prefix: 'tkt', role: '123456789012345678' },
    { name: 'X'.repeat(60), run: true, style: 'niebieski', short: '', prefix: 'ticket', role: '' },
    { name: 'E0', run: false, style: 'niebieski', short: '', prefix: 'ticket', role: '' },
  ], 'rola po akceptacji: tylko id roli, inaczej bez roli');
  assert.ok(saved.clipEvents.every((e) => /^[a-z0-9]{6,24}$/.test(e.id)));
  assert.equal(new Set(saved.clipEvents.map((e) => e.id)).size, 10, 'każdy event ma własne id');
  assert.equal(saved.clipRules.length, 3800);
  // Zapis bez id (np. stara wersja panelu): event o tej samej nazwie zachowuje id, więc i swoje numery.
  const again = await handlePanel(s.bot, { method: 'PUT', path: '/config', body: { ...config, tickets: { ...saved, clipEvents: saved.clipEvents.map(({ id, ...rest }) => rest) } } });
  assert.equal(again.status, 200);
  assert.deepEqual((await s.store.getConfig()).tickets.clipEvents.map((e) => e.id), saved.clipEvents.map((e) => e.id));
});

test('rodzaje ticketów z panelu: stare pytanie zamienia się w formularz, pola są przycinane do limitów Discorda', async () => {
  const s = await setup();
  const saved = await s.store.updateConfig({
    tickets: {
      types: [
        { label: 'Stary', style: 'czerwony', question: 'Od czego się odwołujesz?' },
        {
          label: 'Nowy',
          style: 'fioletowy',
          emoji: 'nie emoji',
          fields: [
            ...Array.from({ length: 6 }, (_, i) => ({ label: `Pole ${i} ${'x'.repeat(60)}`, kind: i === 0 ? 'invite' : 'coś', required: i !== 1 })),
            { label: '   ', kind: 'long' },
          ],
        },
        { label: '', fields: [] },
      ],
    },
  });
  const [old, fresh] = saved.tickets.types;
  assert.equal(saved.tickets.types.length, 2, 'bez napisu na przycisku - pomijany');
  assert.deepEqual(old, { label: 'Stary', style: 'czerwony', emoji: '', welcome: '', rules: '', categoryId: '', archiveCategoryId: '', logChannelId: '', supportRoleIds: [], authorCanClose: true, authorCanAdd: true, authorCanAttach: true, fields: [{ label: 'Od czego się odwołujesz?', placeholder: '', kind: 'long', required: true }] });
  assert.equal(fresh.style, 'niebieski');
  assert.equal(fresh.emoji, '');
  assert.equal(fresh.fields.length, 5, 'okienko Discorda mieści maks. 5 pól');
  assert.ok(fresh.fields.every((f) => f.label.length <= 45));
  assert.deepEqual(fresh.fields.map((f) => [f.kind, f.required]), [['invite', true], ['short', false], ['short', true], ['short', true], ['short', true]]);
});

test('ticket: przejęcie tylko przez obsługę, dodanie osoby, zamknięcie z zapisem do logów i DM', async () => {
  const s = await setup({ types: [{ label: 'Pomoc', style: 'niebieski', question: '' }] });
  await run(s.bot, click('tk|open|0'));
  const channel = s.discord.state.createdChannels[0];
  const ticket = (await s.store.listTickets())[0];
  s.discord.state.channels.get(channel.id).push({ id: '1300000000000000000', content: 'Pomocy!', author: { username: 'target' }, timestamp: new Date().toISOString() });

  const denied = await run(s.bot, click(`tk|claim|${ticket.id}`));
  assert.match(denied.response.data.embeds[0].description, /tylko obsługa/);
  await run(s.bot, click(`tk|claim|${ticket.id}`, { user: 'mod', roles: [SUPPORT], message: { id: s.discord.state.channels.get(channel.id)[0].id } }));
  assert.equal((await s.store.getTicket(ticket.id)).claimedBy, 'mod');

  await run(s.bot, click(`tks|add|${ticket.id}`, { values: ['owner'] }));
  const added = s.discord.state.calls.find((c) => c.method === 'PUT' && c.path === `/channels/${channel.id}/permissions/owner`);
  assert.equal(BigInt(added.body.allow) & P.VIEW_CHANNEL, P.VIEW_CHANNEL);

  const modal = await run(s.bot, click(`tk|close|${ticket.id}`));
  assert.equal(modal.response.type, 9, 'zamknięcie otwiera okienko z powodem');
  assert.equal(modal.response.data.custom_id, `tkm|close|${ticket.id}`);
  const tooShort = await run(s.bot, click(`tkm|close|${ticket.id}`, { type: 5, components: [{ type: 1, components: [{ type: 4, custom_id: 'reason', value: ' x ' }] }] }));
  assert.match(tooShort.response.data.embeds[0].description, /Podaj powód/);
  assert.equal((await s.store.getTicket(ticket.id)).status, 'open', 'bez powodu ticket zostaje otwarty');
  await run(s.bot, click(`tkm|close|${ticket.id}`, { type: 5, components: [{ type: 1, components: [{ type: 4, custom_id: 'reason', value: 'Sprawa rozwiązana' }] }] }));

  // Kanał NIE jest usuwany - zostaje jako archiwum, ukryty dla autora i dodanej osoby.
  assert.deepEqual(s.discord.state.deletedChannels, []);
  const closed = await s.store.getTicket(ticket.id);
  assert.equal(closed.status, 'closed');
  assert.ok(closed.closedAt);
  const removed = s.discord.state.removedOverwrites.filter((o) => o.id === channel.id).map((o) => o.target);
  assert.deepEqual(removed.sort(), ['owner', 'target'], 'autor i dodana osoba tracą dostęp, obsługa zostaje');
  const liveChannel = await s.bot.discord.get(`/channels/${channel.id}`);
  const byIdAfter = Object.fromEntries(liveChannel.permission_overwrites.map((o) => [o.id, o]));
  assert.ok(byIdAfter[SUPPORT], 'obsługa nadal widzi ticket');
  assert.equal(byIdAfter.target, undefined);
  assert.equal(byIdAfter.owner, undefined);

  const logCall = s.discord.state.calls.findLast((c) => c.method === 'POST' && c.path === `/channels/${LOGS}/messages`);
  assert.equal(logCall.files[0].name, 'ticket-0001.txt');
  assert.match(logCall.files[0].content, /target: Pomocy!/);
  assert.match(logCall.files[0].content, /Powód zamknięcia: Sprawa rozwiązana/);
  assert.equal(s.discord.state.dms.at(-1).embeds[0].title, 'Twój ticket #0001 został zamknięty');
  // Zapis rozmowy trafia na sam kanał od razu przy zamknięciu, z przyciskiem do usunięcia go z archiwum.
  const posted = s.discord.state.channels.get(channel.id).at(-1);
  assert.equal(posted.embeds[0].title, 'Ticket #0001 zamknięty');
  assert.equal(posted.embeds[0].fields.find((f) => f.name === 'Powód zamknięcia').value, 'Sprawa rozwiązana');
  assert.equal(posted.embeds[0].fields.find((f) => f.name === 'Wiadomości').value, '4');
  assert.deepEqual(posted.components[0].components.map((b) => [b.label, b.custom_id]), [['Usuń kanał z archiwum', `tk|delete|${ticket.id}`]]);
  const postedCall = s.discord.state.calls.findLast((c) => c.method === 'POST' && c.path === `/channels/${channel.id}/messages`);
  assert.equal(postedCall.files[0].name, 'ticket-0001.txt');
  assert.match(postedCall.files[0].content, /target: Pomocy!/);

  const again = await run(s.bot, click(`tk|close|${ticket.id}`));
  assert.match(again.response.data.embeds[0].description, /już zamknięty/);
});

test('zamknięty ticket: przeniesienie do archiwum i przycisk „Usuń kanał z archiwum” (tylko obsługa, z potwierdzeniem)', async () => {
  const ARCHIVE = '100000000000000084';
  const s = await setup({ types: [{ label: 'Pomoc', style: 'niebieski', question: '' }], archiveCategoryId: ARCHIVE });
  await run(s.bot, click('tk|open|0'));
  const channel = s.discord.state.createdChannels[0];
  const ticket = (await s.store.listTickets())[0];

  await run(s.bot, click(`tkm|close|${ticket.id}`, { type: 5, components: [{ type: 1, components: [{ type: 4, custom_id: 'reason', value: 'Koniec sprawy' }] }] }));

  const liveChannel = await s.bot.discord.get(`/channels/${channel.id}`);
  assert.equal(liveChannel.parent_id, ARCHIVE, 'kanał przenosi się do kategorii archiwum');

  const deniedOwner = await run(s.bot, click(`tk|delete|${ticket.id}`, { user: 'target' }));
  assert.match(deniedOwner.response.data.embeds[0].description, /tylko obsługa/);
  assert.deepEqual(s.discord.state.deletedChannels, []);

  const prompt = await run(s.bot, click(`tk|delete|${ticket.id}`, { user: 'mod', roles: [SUPPORT] }));
  assert.match(prompt.response.data.content, /Na pewno usunąć/);
  assert.equal(prompt.response.data.components[0].components[0].custom_id, `tk|deleteconfirm|${ticket.id}`);
  assert.deepEqual(s.discord.state.deletedChannels, [], 'samo kliknięcie jeszcze nic nie usuwa');

  await run(s.bot, click(`tk|deleteconfirm|${ticket.id}`, { user: 'mod', roles: [SUPPORT] }));
  assert.deepEqual(s.discord.state.deletedChannels, [channel.id]);
});

test('ticket, którego kanał usunięto ręcznie, nie blokuje nowego; wyłączone tickety nic nie tworzą', async () => {
  const s = await setup({ types: [{ label: 'Pomoc', style: 'niebieski', question: '' }] });
  await run(s.bot, click('tk|open|0'));
  s.discord.state.deletedChannels.push(s.discord.state.createdChannels[0].id);
  await run(s.bot, click('tk|open|0'));
  assert.equal(s.discord.state.createdChannels.length, 2);

  await s.store.updateConfig({ tickets: { enabled: false } });
  const off = await run(s.bot, click('tk|open|0', { user: 'owner' }));
  assert.match(off.response.data.embeds[0].description, /wyłączone/);
});

test('osobne ustawienia rodzajów ticketów: własna kategoria, role obsługi, logi i uprawnienia autora', async () => {
  const PARTNER_CAT = '100000000000000091';
  const PARTNER_ROLE = '100000000000000092';
  const PARTNER_LOG = '100000000000000093';
  const s = await setup({
    types: [
      { label: 'Zgłoszenie', style: 'niebieski', fields: [] },
      { label: 'Partnerstwo', style: 'zielony', fields: [], categoryId: PARTNER_CAT, logChannelId: PARTNER_LOG, supportRoleIds: [PARTNER_ROLE], authorCanClose: false, authorCanAdd: false, authorCanAttach: false },
    ],
  });
  // Autor partnerstwa to zwykła osoba (nie właściciel serwera - ten zawsze należy do obsługi).
  await run(s.bot, click('tk|open|0', { user: 'target' }));
  await run(s.bot, click('tk|open|1', { user: 'partner' }));
  const [report, partner] = s.discord.state.createdChannels;
  assert.equal(report.parent_id, CATEGORY);
  assert.equal(partner.parent_id, PARTNER_CAT, 'partnerstwa w osobnej kategorii');
  const roles = (ch) => ch.permission_overwrites.filter((o) => o.type === 0 && o.id !== GUILD).map((o) => o.id);
  assert.deepEqual(roles(report), [SUPPORT]);
  assert.deepEqual(roles(partner), [PARTNER_ROLE], 'partnerstwa widzi tylko własna obsługa');
  const authorAllow = BigInt(partner.permission_overwrites.find((o) => o.id === 'partner').allow);
  assert.equal(authorAllow & P.ATTACH_FILES, 0n, 'autor partnerstwa bez załączników');
  assert.equal(s.discord.state.channels.get(PARTNER_LOG).length, 1, 'log otwarcia w osobnym kanale');
  assert.equal(s.discord.state.channels.get(LOGS).length, 1);

  const [t1, t2] = await s.store.listTickets();
  const tPartner = t1.type === 'Partnerstwo' ? t1 : t2;
  assert.match((await run(s.bot, click(`tk|close|${tPartner.id}`, { user: 'partner' }))).response.data.embeds[0].description, /tylko obsługa/);
  assert.match((await run(s.bot, click(`tk|add|${tPartner.id}`, { user: 'partner' }))).response.data.embeds[0].description, /tylko obsługa/);
  assert.match((await run(s.bot, click(`tk|claim|${tPartner.id}`, { user: 'mod', roles: [SUPPORT] }))).response.data.embeds[0].description, /tylko obsługa/, 'obsługa zgłoszeń nie rusza partnerstw');
  const ok = await run(s.bot, click(`tk|close|${tPartner.id}`, { user: 'mod', roles: [PARTNER_ROLE] }));
  assert.equal(ok.response.type, 9);
});

test('obsługa ticketów = lista „Obsługa” z panelu i właściciel serwera; Administrator ani „Zarządzanie kanałami” jej nie dają', async () => {
  const s = await setup({ types: [{ label: 'Pomoc', style: 'niebieski', question: '' }] });
  await run(s.bot, click('tk|open|0'));
  const ticket = (await s.store.listTickets())[0];
  const ADMIN_ROLE = '100000000000000086';
  const admin = { user: 'mod', roles: [ADMIN_ROLE], permissions: String(P.ADMINISTRATOR) };
  const channels = { user: 'mod', roles: [], permissions: String(P.MANAGE_CHANNELS) };
  const error = (result) => result.response.data.embeds[0].description;

  // Administrator spoza listy „Obsługa” nie przejmuje, nie zamyka cudzego ticketu i nie dodaje do niego osób.
  assert.match(error(await run(s.bot, click(`tk|claim|${ticket.id}`, admin))), /tylko obsługa/);
  assert.match(error(await run(s.bot, click(`tk|close|${ticket.id}`, admin))), /autor albo obsługa/);
  assert.match(error(await run(s.bot, click(`tk|add|${ticket.id}`, admin))), /autor albo obsługa/);
  assert.match(error(await run(s.bot, click(`tks|add|${ticket.id}`, { ...admin, values: ['owner'] }))), /tylko obsługa/);
  assert.match(error(await run(s.bot, click(`tk|claim|${ticket.id}`, channels))), /tylko obsługa/, '„Zarządzanie kanałami” też nie wystarcza');
  assert.equal((await s.store.getTicket(ticket.id)).claimedBy, null);

  // Właściciel serwera - zawsze, także bez żadnej roli (rozpoznawany po ID, nie po uprawnieniach).
  await run(s.bot, click(`tk|claim|${ticket.id}`, { user: 'owner' }));
  assert.equal((await s.store.getTicket(ticket.id)).claimedBy, 'owner');
  // Administrator dopisany do listy „Obsługa” obsługuje tickety jak każda inna rola z listy.
  await s.store.updateConfig({ tickets: { supportRoleIds: [SUPPORT, ADMIN_ROLE] } });
  assert.equal((await run(s.bot, click(`tk|close|${ticket.id}`, admin))).response.type, 9, 'z listy - okienko z powodem zamknięcia');
  await s.store.updateConfig({ tickets: { supportRoleIds: [SUPPORT] } });

  // Archiwum: „Usuń kanał z archiwum” też tylko dla obsługi i właściciela.
  await run(s.bot, click(`tkm|close|${ticket.id}`, { type: 5, components: [{ type: 1, components: [{ type: 4, custom_id: 'reason', value: 'Załatwione' }] }] }));
  assert.equal((await s.store.getTicket(ticket.id)).status, 'closed');
  assert.match(error(await run(s.bot, click(`tk|delete|${ticket.id}`, admin))), /tylko obsługa/);
  assert.match((await run(s.bot, click(`tk|delete|${ticket.id}`, { user: 'owner' }))).response.data.content, /Na pewno usunąć/);
  assert.match((await run(s.bot, click(`tk|delete|${ticket.id}`, { user: 'mod', roles: [SUPPORT] }))).response.data.content, /Na pewno usunąć/);
  assert.deepEqual(s.discord.state.deletedChannels, []);
});

test('ticket: pierwsza odpowiedź obsługi przejmuje go sama (bez klikania); autor, boty i inni - nie; można wyłączyć', async () => {
  const s = await setup({ types: [{ label: 'Pomoc', style: 'niebieski', question: '' }] });
  await run(s.bot, click('tk|open|0'));
  const channel = s.discord.state.createdChannels[0];
  const ticket = (await s.store.listTickets())[0];
  const msg = (channelId, author, roles = [], extra = {}) => ({
    id: snowflake(), guild_id: GUILD, channel_id: channelId, type: 0, content: 'hej',
    author: { id: author, username: author }, member: { roles }, ...extra,
  });

  // Autor ticketu (nawet z rolą obsługi), ktoś spoza obsługi, bot i webhook - bez przejęcia.
  assert.equal(await onMessageTicketClaim(s.bot, msg(channel.id, 'target', [SUPPORT])), null);
  assert.equal(await onMessageTicketClaim(s.bot, msg(channel.id, 'obcy')), null);
  assert.equal(await onMessageTicketClaim(s.bot, msg(channel.id, 'robot', [SUPPORT], { author: { id: 'robot', bot: true } })), null);
  assert.equal(await onMessageTicketClaim(s.bot, msg(channel.id, 'hook', [SUPPORT], { webhook_id: '1' })), null);
  assert.equal((await s.store.getTicket(ticket.id)).claimedBy, null);

  // Pierwsza odpowiedź obsługi: przejęty, przycisk „Przejęty” w powitaniu, informacja w kanale.
  const claimed = await onMessageTicketClaim(s.bot, msg(channel.id, 'mod', [SUPPORT]));
  assert.equal(claimed?.claimedBy, 'mod');
  assert.equal((await s.store.getTicket(ticket.id)).claimedBy, 'mod');
  const messages = s.discord.state.channels.get(channel.id);
  const welcome = messages.find((m) => JSON.stringify(m.components ?? []).includes(`tk|claim|${ticket.id}`));
  const edit = s.discord.state.editedMessages.find((e) => e.channel === channel.id && e.id === welcome.id);
  assert.deepEqual([edit?.body.components[0].components[1].label, edit?.body.components[0].components[1].disabled], ['Przejęty', true], 'przycisk w powitaniu: „Przejęty”');
  assert.match(messages.at(-1).embeds[0].description, /Ticket przejęty przez <@mod> - pierwsza odpowiedź obsługi/);
  // Kolejna osoba z obsługi już nie przejmuje (ani nie pisze drugi raz).
  const before = messages.length;
  assert.equal(await onMessageTicketClaim(s.bot, msg(channel.id, 'mod2', [SUPPORT])), null);
  assert.equal((await s.store.getTicket(ticket.id)).claimedBy, 'mod');
  assert.equal(s.discord.state.channels.get(channel.id).length, before);
  // Zwykły kanał (nie ticket) - nic.
  assert.equal(await onMessageTicketClaim(s.bot, msg('100000000000000099', 'mod', [SUPPORT])), null);

  // Wyłączone w panelu → bez przejęcia (przycisk dalej działa).
  await s.store.updateConfig({ tickets: { autoClaim: false } });
  await run(s.bot, click('tk|open|0', { user: 'drugi' }));
  const second = (await s.store.listTickets()).find((t) => t.userId === 'drugi');
  assert.equal(await onMessageTicketClaim(s.bot, msg(second.channelId, 'mod', [SUPPORT])), null);
  assert.equal((await s.store.getTicket(second.id)).claimedBy, null);
});

test('czyszczenie archiwum ticketów: kanały z kategorii archiwum usuwane partiami, otwarte tickety pominięte, kategoria zostaje', async () => {
  const ARCH = '900000000000000500';
  const s = await setup({ archiveCategoryId: ARCH });
  const { DiscordError } = await import('../supabase/functions/hopkostki-bot/lib/rest.js');
  // Otwarty ticket, którego kanał ktoś przeniósł do archiwum - zostaje.
  const open = await s.store.addTicket({ guildId: 'g1', userId: 'target', userTag: 'target', type: 'Zgłoszenie', subject: '' });
  await s.store.updateTicket(open.id, { channelId: 'otwarty' });
  const channels = [
    { id: ARCH, type: 4, name: 'Tickety archiwum' },
    { id: 'inna-kat', type: 4, name: 'Pogaduchy' },
    ...Array.from({ length: 20 }, (_, i) => ({ id: `arch-${i}`, type: 0, name: `ticket-${String(i + 1).padStart(4, '0')}`, parent_id: ARCH })),
    { id: 'otwarty', type: 0, name: 'ticket-0099', parent_id: ARCH },
    { id: 'glosowy', type: 2, name: 'Rozmowy', parent_id: ARCH },
    { id: 'poza', type: 0, name: 'ogolny', parent_id: 'inna-kat' },
  ];
  const get = s.bot.discord.get;
  s.bot.discord.get = async (path, options) =>
    path === '/guilds/g1/channels' ? channels.filter((c) => !s.discord.state.deletedChannels.includes(c.id)) : get(path, options);

  assert.equal(await purgeTicketArchive(s.bot), null, 'bez zlecenia nic się nie dzieje');
  assert.equal(s.discord.state.deletedChannels.length, 0);

  await s.store.setState('ticket_archive_purge', { requestedAt: 1, categoryId: ARCH });
  const first = await purgeTicketArchive(s.bot, { now: 1000 });
  assert.equal(first.deleted, 15, 'pierwsza partia');
  assert.equal(first.remaining, 5);
  assert.equal(first.finishedAt, undefined);
  assert.equal(first.categoryName, 'Tickety archiwum');
  assert.equal(first.skippedOpen, 1);
  const second = await purgeTicketArchive(s.bot, { now: 2000 });
  assert.equal(second.deleted, 20);
  assert.equal(second.remaining, 0);
  assert.equal(second.finishedAt, 2000, 'koniec, gdy w archiwum nie ma już kanałów do usunięcia');
  assert.deepEqual([...s.discord.state.deletedChannels].sort(), Array.from({ length: 20 }, (_, i) => `arch-${i}`).sort(), 'tylko kanały tekstowe z archiwum, bez otwartego ticketu, głosowego, innych kategorii i samej kategorii');
  assert.equal(second.names.length, 20);
  assert.equal(s.discord.state.calls.find((c) => c.method === 'DELETE' && c.path === '/channels/arch-0').reason, 'Czyszczenie archiwum ticketów');
  assert.equal(await purgeTicketArchive(s.bot, { now: 3000 }), null, 'zakończone zadanie się nie powtarza');

  // Zabezpieczenia: kategoria, która nie jest archiwum ticketów, albo nie ma „archiw” w nazwie - nic nie znika.
  s.discord.state.deletedChannels.length = 0;
  await s.store.setState('ticket_archive_purge', { requestedAt: 2, categoryId: 'inna-kat' });
  assert.match((await purgeTicketArchive(s.bot)).error, /nie jest ustawiona jako archiwum/);
  await s.store.updateConfig({ tickets: { archiveCategoryId: '900000000000000600' } });
  channels.push({ id: '900000000000000600', type: 4, name: 'Zamknięte' }, { id: 'z-1', type: 0, name: 'ticket-0100', parent_id: '900000000000000600' });
  await s.store.setState('ticket_archive_purge', { requestedAt: 3, categoryId: '900000000000000600' });
  assert.match((await purgeTicketArchive(s.bot)).error, /„Zamknięte” nie wygląda na archiwum/);
  assert.equal(s.discord.state.deletedChannels.length, 0);

  // Brak uprawnień: zadanie kończy się z opisem zamiast próbować w kółko.
  await s.store.updateConfig({ tickets: { archiveCategoryId: ARCH } });
  channels.push({ id: 'arch-x', type: 0, name: 'ticket-0200', parent_id: ARCH });
  const del = s.bot.discord.delete;
  s.bot.discord.delete = async () => {
    throw new DiscordError(403, { message: 'Missing Permissions', code: 50013 });
  };
  await s.store.setState('ticket_archive_purge', { requestedAt: 4, categoryId: ARCH });
  const denied = await purgeTicketArchive(s.bot, { now: 5000 });
  s.bot.discord.delete = del;
  assert.equal(denied.finishedAt, 5000);
  assert.match(denied.error, /uprawnienia „Zarządzanie kanałami”/);
});
