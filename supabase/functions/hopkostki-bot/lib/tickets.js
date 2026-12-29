// Tickety: wiadomość-panel z przyciskami (wysyłana z panelu) → formularz (okienko Discorda) → prywatny
// kanał dla osoby i obsługi. Każdy przycisk to rodzaj ticketu z własnym formularzem (np. Zgłoszenie,
// Partnerstwo: link do serwera, liczba członków, powód).
// W tickecie: Zamknij (z wymaganym powodem w okienku, zapis rozmowy i powód do logów i w DM), Przejmij, Dodaj osobę.

import { P } from './permissions.js';
import { DiscordError } from './rest.js';
import { ActionError, describeError, getGuildContext, resolveGuildId } from './moderation.js';
import { BRAND, COLORS, colorInt, errorEmbed, escapeMarkdown, fillTemplate, successEmbed } from './embeds.js';
import { discordTimestamp } from './duration.js';
import { ticketFields } from './configSchema.js';
import { emojiObject } from './messages.js';

const EPHEMERAL = 64;
const STYLES = { niebieski: 1, szary: 2, zielony: 3, czerwony: 4 };
const MEMBER_ALLOW = P.VIEW_CHANNEL | P.SEND_MESSAGES | P.READ_MESSAGE_HISTORY | P.ATTACH_FILES | P.EMBED_LINKS;
const HISTORY_PAGES = 10;

// Ustawienia konkretnego rodzaju ticketu (Zgłoszenie, Partnerstwo, …): własna kategoria, archiwum, kanał logów
// i role obsługi - puste pole = ustawienie ogólne z zakładki Tickety. Zgłoszenia i partnerstwa mogą więc
// trafiać do innych kategorii i być widoczne dla innych ról. Ticket zapamiętuje tylko nazwę rodzaju.
export function typeSettings(tickets, typeLabel) {
  const type = tickets.types.find((t) => t.label === typeLabel) ?? null;
  const own = type?.supportRoleIds?.length ? type.supportRoleIds : null;
  return {
    type,
    categoryId: type?.categoryId || tickets.categoryId,
    archiveCategoryId: type?.archiveCategoryId || tickets.archiveCategoryId,
    logChannelId: type?.logChannelId || tickets.logChannelId,
    supportRoleIds: own ?? tickets.supportRoleIds,
    authorCanClose: type?.authorCanClose !== false,
    authorCanAdd: type?.authorCanAdd !== false,
    authorCanAttach: type?.authorCanAttach !== false,
  };
}
// Autor i dodane osoby: bez „Załączanie plików” i „Osadzanie linków”, gdy rodzaj ticketu tego zabrania.
const memberAllow = (eff) => (eff.authorCanAttach ? MEMBER_ALLOW : MEMBER_ALLOW & ~(P.ATTACH_FILES | P.EMBED_LINKS));

const isGone = (error) => error instanceof DiscordError && (error.status === 404 || error.code === 10003);
export const ticketNumber = (id) => String(id).padStart(4, '0');
// Jak ticket się przedstawia: nazwa z kanału (np. tkt-poz-0001 przy eventach z klipami) albo numer #0074.
export const ticketName = (ticket) => ticket.label || `#${ticketNumber(ticket.id)}`;

// ---------- Panel ticketów (wiadomość z przyciskami) ----------

export function ticketPanelMessage(tickets) {
  const buttons = tickets.types.map((t, i) => {
    const emoji = emojiObject(t.emoji);
    return { type: 2, style: STYLES[t.style] ?? 1, label: t.label, custom_id: `tk|open|${i}`, ...(emoji ? { emoji } : {}) };
  });
  const rows = [];
  for (let i = 0; i < buttons.length; i += 5) rows.push({ type: 1, components: buttons.slice(i, i + 5) });
  // Eventy z klipami - osobne rzędy pod rodzajami ticketów (Discord: do 5 rzędów po 5 przycisków).
  const events = (tickets.clipEvents ?? []).map((e, i) => ({ type: 2, style: STYLES[e.style] ?? 1, label: clipLabel(e).slice(0, 80), custom_id: `tk|ev|${i}` }));
  for (let i = 0; i < events.length && rows.length < 5; i += 5) rows.push({ type: 1, components: events.slice(i, i + 5) });
  return {
    embeds: [
      {
        color: colorInt(tickets.panel.color),
        title: tickets.panel.title || 'Tickety',
        ...(tickets.panel.description ? { description: tickets.panel.description } : {}),
        footer: { text: BRAND },
      },
    ],
    components: rows,
  };
}

// Skrót treści wiadomości (FNV-1a) - po nim bot poznaje, że wysłana wiadomość nie pasuje już do ustawień.
function payloadHash(payload) {
  const text = JSON.stringify(payload);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16);
}

// Wysyła panel na kanał albo aktualizuje poprzedni, jeśli to ten sam kanał.
export async function sendTicketPanel(bot, channelId) {
  const { tickets } = await bot.store.getConfig();
  if (!tickets.enabled) throw new ActionError('Najpierw włącz tickety i zapisz ustawienia.');
  if (!/^\d{15,25}$/.test(String(channelId ?? ''))) throw new ActionError('Wybierz kanał.');
  const payload = ticketPanelMessage(tickets);
  const hash = payloadHash(payload);
  const saved = await bot.store.getState('ticket_panel');
  if (saved?.channelId === channelId) {
    try {
      await bot.discord.patch(`/channels/${channelId}/messages/${saved.messageId}`, payload);
      const state = { channelId, messageId: saved.messageId, at: saved.at, hash };
      await bot.store.setState('ticket_panel', state);
      return { ...state, updated: true };
    } catch (error) {
      if (!isGone(error)) throw error;
    }
  }
  const message = await bot.discord.post(`/channels/${channelId}/messages`, payload);
  const state = { channelId, messageId: message.id, at: Date.now(), hash };
  await bot.store.setState('ticket_panel', state);
  return { ...state, updated: false };
}

// Wysłana wiadomość z przyciskami nadąża za ustawieniami: po zapisie w panelu i w cronie (co minutę) bot porównuje
// skrót treści i, gdy się różni, poprawia wiadomość (np. nowy przycisk „Event - nazwa”). Wiadomość usunięta ręcznie
// zostaje oznaczona (gone) - bez ponownych prób, aż ktoś wyśle panel jeszcze raz. Zwraca true, gdy poprawiła.
export async function syncTicketPanel(bot) {
  const saved = await bot.store.getState('ticket_panel');
  if (!saved?.messageId || saved.gone || !bot.discord) return false;
  const { tickets } = await bot.store.getConfig();
  if (!tickets.enabled) return false;
  const payload = ticketPanelMessage(tickets);
  const hash = payloadHash(payload);
  if (saved.hash === hash) return false;
  try {
    await bot.discord.patch(`/channels/${saved.channelId}/messages/${saved.messageId}`, payload);
  } catch (error) {
    if (!isGone(error)) throw error;
    await bot.store.setState('ticket_panel', { ...saved, gone: true });
    return false;
  }
  await bot.store.setState('ticket_panel', { ...saved, hash, syncedAt: Date.now() });
  return true;
}

// ---------- Eventy z klipami (przycisk „Event - nazwa” → regulamin klipów → okienko → ticket) ----------

export const clipLabel = (e) => `Event - ${e.name}`;
// Kanał zgłoszenia: ticket-poz-0001 albo tkt-poz-0001 (początek i skrót z panelu); numery liczone osobno dla
// każdego eventu, od 1. Event bez id (zapisany przed tą zmianą) liczy się po nazwie.
export async function clipChannelName(bot, e) {
  const n = await bot.store.nextCounter('clip_ticket_numbers', e.id || `name:${String(e.name).toLowerCase()}`);
  return [e.prefix === 'tkt' ? 'tkt' : 'ticket', e.short, String(n).padStart(4, '0')].filter(Boolean).join('-');
}
const CLIP_WELCOME = 'Dzięki za zgłoszenie, {uzytkownik}! Obsługa obejrzy klip i odpisze w tym kanale.';
// Run w jednym polu: „30-100”, „30 - 100”, „30%-100%”, „30 do 100” (znak % niepotrzebny).
const RUN = /^\s*(\d{1,3})\s*%?\s*(?:-|–|—|do|to|\/)\s*(\d{1,3})\s*%?\s*$/i;
// Pola tekstowe okienka: etykieta → id w okienku (te same etykiety są w wiadomości z błędem, skąd wracają do pól).
// Link do klipu nie jest wymagany, bo zamiast niego można wgrać plik (pole „Plik z klipem”) - jedno z dwóch trzeba.
// TikTok jest nieobowiązkowy i stoi pod polem pliku (late).
const CLIP_INPUTS = [
  { id: 'run', label: 'Run (od - do)', placeholder: 'np. 30-100', max: 20, run: true, required: true },
  { id: 'clip', label: 'Link do klipu', placeholder: 'np. https://youtu.be/… albo https://drive.google.com/…', max: 400, required: false, description: 'Albo wgraj plik z klipem niżej.' },
  { id: 'tiktok', label: 'TikTok (@)', placeholder: 'np. @twojanazwa', max: 80, required: false, late: true, description: 'Nieobowiązkowe. Twoja nazwa na TikToku albo link do profilu.' },
];
const clipInputs = (e) => CLIP_INPUTS.filter((f) => !f.run || e.run);
const CLIP_FILE_LABEL = 'Plik z klipem';
const megabytes = (bytes) => `${(Number(bytes) / 1048576).toFixed(1).replace('.', ',')} MB`;
// Wgrany plik do 20 MB bot pobiera i wysyła do ticketu jako stały załącznik: 20 MiB to domyślny limit wysyłki
// Discorda dla botów (boosty serwera dają więcej, ale bot trzyma plik w pamięci funkcji, więc zostaje przy 20 MB).
// Interakcja podaje też attachment_size_limit - gdyby był niższy, liczy się on. Gdy Discord mimo to odrzuci plik,
// plik trafia do ticketu jako link; większy plik od razu jest linkiem. Link Discorda jest podpisany czasowo (parametr
// ex w adresie to chwila wygaśnięcia, sekundy zapisane szesnastkowo) - bot odnawia go przed wygaśnięciem, dopóki
// ticket jest otwarty.
const CLIP_ATTACH_MAX = 20 * 1048576;
const CLIP_LINK = 'clip_link:';
const REFRESH_BEFORE_MS = 2 * 60 * 60_000;
const REFRESH_RETRY_MS = 10 * 60_000;
export function linkExpiry(url) {
  try {
    const ex = new URL(url).searchParams.get('ex');
    const seconds = ex ? parseInt(ex, 16) : NaN;
    return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : null;
  } catch {
    return null;
  }
}

// Okienko z polami w etykietach (Label): tekst (run, link), wgranie pliku (File Upload) i TikTok.
function clipForm(e, index, prefill = {}) {
  const text = (f) => ({
    type: 18,
    label: f.label,
    ...(f.description ? { description: f.description } : {}),
    component: {
      type: 4,
      custom_id: f.id,
      style: 1,
      placeholder: f.placeholder,
      ...(f.required ? { min_length: 1 } : {}),
      max_length: f.max,
      required: f.required,
      ...(prefill[f.id] ? { value: prefill[f.id].slice(0, f.max) } : {}),
    },
  });
  return {
    custom_id: `tkm|ev|${index}`,
    title: clipLabel(e).slice(0, 45),
    components: [
      ...clipInputs(e).filter((f) => !f.late).map(text),
      {
        type: 18,
        label: CLIP_FILE_LABEL,
        description: 'Do 20 MB plik trafi do ticketu na stałe, większy jako link, który bot odnawia.',
        component: { type: 19, custom_id: 'file', min_values: 0, max_values: 1, required: false },
      },
      ...clipInputs(e).filter((f) => f.late).map(text),
    ],
  };
}

// Nazwa na TikToku: „@nazwa”, „nazwa” albo link do profilu (tiktok.com/@nazwa). Zasady TikToka: 2-24 znaki - litery,
// cyfry, _ i kropki, bez kropki na końcu. Zwraca nazwę bez @, '' przy pustym polu albo false przy złej nazwie.
export function tiktokHandle(value) {
  let text = String(value ?? '').trim();
  if (!text) return '';
  const fromUrl = /^(?:https?:\/\/)?(?:(?:www|m)\.)?tiktok\.com\/@([^/?#\s]+)/i.exec(text);
  if (fromUrl) text = fromUrl[1];
  text = text.replace(/^@/, '');
  return /^[a-z0-9._]{2,24}$/i.test(text) && !text.endsWith('.') ? text : false;
}

// Sprawdza zgłoszenie: run „od - do” w jednym polu (liczby 0-100, początek mniejszy niż koniec, % niepotrzebny)
// i link do klipu (http/https; bez „https://” bot go dopisze). Zwraca { problem } albo { answers } do ticketu.
// Okienka sprzed zmiany miały osobne pola „od” i „do” - też przechodzą.
export function checkClipAnswers(e, values, attachments = {}) {
  const answers = [];
  if (e.run) {
    const text = values.run ?? (values.from || values.to ? `${values.from ?? ''}-${values.to ?? ''}` : '');
    const m = RUN.exec(text);
    const a = m ? Number(m[1]) : NaN;
    const b = m ? Number(m[2]) : NaN;
    if (!(a <= 100 && b <= 100)) return { problem: 'Run wpisz jako dwie liczby od 0 do 100, np. 30-100.' };
    if (a >= b) return { problem: 'Początek runu musi być mniejszy niż koniec, np. 30-100.' };
    answers.push({ label: 'Run', value: `${a}-${b}` });
  }
  // Wgrany plik (File Upload): dane z data.resolved.attachments - tylko wideo albo obrazek (np. GIF).
  const fileId = Array.isArray(values.file) ? values.file[0] : null;
  const file = fileId ? attachments?.[fileId] ?? null : null;
  if (fileId && !file) return { problem: 'Nie udało się odczytać wgranego pliku - wgraj go jeszcze raz.' };
  if (file && !(/^(video|image)\//.test(file.content_type ?? '') || /\.(mp4|mov|webm|mkv|avi|gif)$/i.test(file.filename ?? ''))) {
    return { problem: 'Wgraj plik wideo (np. MP4) albo wklej link do klipu.' };
  }
  let text = String(values.clip ?? '').trim();
  if (text) {
    if (/^[\w-]+(\.[\w-]+)+\//.test(text)) text = `https://${text}`;
    let url = null;
    try {
      url = new URL(text);
    } catch {
      url = null;
    }
    if (!url || !['http:', 'https:'].includes(url.protocol) || !url.hostname.includes('.') || /\s/.test(text)) {
      return { problem: 'Wklej pełny link do klipu, np. https://youtu.be/abc123.' };
    }
    // Linków z Medala serwer nie przyjmuje - klip na YouTube albo Dysku Google, albo wgrany plik.
    if (/(^|\.)medal\.tv$/i.test(url.hostname)) {
      return { problem: 'Linków z Medala nie przyjmujemy - wrzuć klip na YouTube albo Dysk Google i wklej ten link albo wgraj plik.' };
    }
    answers.push({ label: 'Link do klipu', value: url.href });
  } else if (!file) {
    return { problem: 'Wklej link do klipu albo wgraj plik z klipem.' };
  }
  if (file) answers.push({ label: CLIP_FILE_LABEL, value: `${file.filename} (${megabytes(file.size)}) - w wiadomości niżej` });
  const tiktok = tiktokHandle(values.tiktok);
  if (tiktok === false) return { problem: 'Nazwę na TikToku wpisz z @, np. @twojanazwa (2-24 znaki: litery, cyfry, _ i kropki), albo zostaw to pole puste.' };
  if (tiktok) answers.push({ label: 'TikTok', value: `@${tiktok}`, link: `https://www.tiktok.com/@${tiktok}` });
  return { answers, file };
}

const clipHead = (item) => `🎬 Klip od <@${item.userId}>: **${escapeMarkdown(item.filename)}** (${megabytes(item.size)})`;
// Link z odliczaniem (znacznik czasu Discorda - „za 23 godziny” - odświeża się sam).
const clipLinkText = (item, url, expiresAt) =>
  `${clipHead(item)}\n${
    expiresAt
      ? `Link ważny ${discordTimestamp(expiresAt, 'R')} (do ${discordTimestamp(expiresAt, 'f')}), bot odnawia go, dopóki ticket jest otwarty:`
      : 'Link jest tymczasowy - pobierz plik od razu:'
  } ${url}`;

// Plik w tickecie: stały załącznik, gdy się da, inaczej link (zapamiętany do odnawiania). Zwraca 'attached' albo 'link'.
async function postClipFile(bot, ticket, user, file, limit = CLIP_ATTACH_MAX) {
  const item = { ticketId: ticket.id, channelId: ticket.channelId, userId: user.id, filename: file.filename, size: Number(file.size) };
  if (item.size <= limit) {
    try {
      const res = await (bot.fetch ?? fetch)(file.url, { signal: AbortSignal.timeout(60_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const content = await res.arrayBuffer();
      await bot.discord.post(`/channels/${ticket.channelId}/messages`, { content: clipHead(item), allowed_mentions: { parse: [] } }, { files: [{ name: file.filename, content, type: file.content_type || 'application/octet-stream' }] });
      return 'attached';
    } catch (error) {
      // Np. Discord: plik za duży dla bota (413) - zostaje link.
      console.warn(`[tickety] Plik klipu jako załącznik: ${error.message}`);
    }
  }
  const expiresAt = linkExpiry(file.url);
  const message = await bot.discord.post(`/channels/${ticket.channelId}/messages`, { content: clipLinkText(item, file.url, expiresAt), allowed_mentions: { parse: [] } });
  if (message?.id && expiresAt) await bot.store.setState(`${CLIP_LINK}${message.id}`, { ...item, messageId: message.id, url: file.url, expiresAt });
  return 'link';
}

// Cron: linki do plików w otwartych ticketach odnawiane na 2 h przed wygaśnięciem (Discord daje nowy link na kolejną
// dobę). Zamknięty ticket - koniec odnawiania. Gdy Discord nie odnowi linku, a ten już wygasł, bot pisze w tickecie,
// że pliku już nie ma. Zwraca liczbę odnowionych linków.
export async function refreshClipLinks(bot, { now = Date.now() } = {}) {
  if (!bot.discord) return 0;
  let refreshed = 0;
  for (const { key, value: item } of await bot.store.statesWithPrefix(CLIP_LINK)) {
    const ticket = await bot.store.getTicket(item.ticketId);
    if (!ticket || ticket.status !== 'open') {
      await bot.store.deleteState(key);
      continue;
    }
    if (item.expiresAt - now > REFRESH_BEFORE_MS || (item.triedAt && now - item.triedAt < REFRESH_RETRY_MS)) continue;
    const res = await bot.discord.post('/attachments/refresh-urls', { attachment_urls: [item.url] }).catch((error) => {
      console.warn(`[tickety] Odnowienie linku: ${error.message}`);
      return null;
    });
    const fresh = res?.refreshed_urls?.find((r) => r.original === item.url)?.refreshed ?? res?.refreshed_urls?.[0]?.refreshed ?? null;
    const freshExpiry = fresh ? linkExpiry(fresh) : null;
    if (fresh && freshExpiry && freshExpiry > item.expiresAt) {
      const gone = await bot.discord.patch(`/channels/${item.channelId}/messages/${item.messageId}`, { content: clipLinkText(item, fresh, freshExpiry), allowed_mentions: { parse: [] } }).then(
        () => false,
        (error) => {
          console.warn(`[tickety] Odnowiony link w wiadomości: ${error.message}`);
          return error?.status === 404;
        },
      );
      // Wiadomość z linkiem usunięta (np. przez obsługę) - nie ma czego odnawiać.
      if (gone) {
        await bot.store.deleteState(key);
        continue;
      }
      await bot.store.setState(key, { ...item, url: fresh, expiresAt: freshExpiry, triedAt: null });
      refreshed += 1;
      continue;
    }
    if (item.expiresAt > now) {
      await bot.store.setState(key, { ...item, triedAt: now });
      continue;
    }
    await bot.discord
      .patch(`/channels/${item.channelId}/messages/${item.messageId}`, { content: `${clipHead(item)}\nDiscord usunął już ten plik - poproś autora o stały link (np. YouTube, Dysk Google) albo ponowne wgranie.`, allowed_mentions: { parse: [] } })
      .catch(() => {});
    await bot.store.deleteState(key);
  }
  return refreshed;
}

// Wpisane odpowiedzi do wiadomości z błędem (pola „etykieta: wartość”; puste = „-”) i z powrotem do okienka.
const clipFields = (e, values) => clipInputs(e).map((f) => ({ name: f.label, value: (values[f.id] || '-').slice(0, 1024) }));
function clipPrefill(ix) {
  const fields = ix.raw.message?.embeds?.[0]?.fields ?? [];
  const out = {};
  for (const f of CLIP_INPUTS) {
    const value = fields.find((x) => x.name === f.label)?.value;
    if (value && value !== '-') out[f.id] = String(value);
  }
  return out;
}

function modalValues(ix) {
  const values = {};
  for (const row of ix.raw.data?.components ?? []) {
    for (const input of row.components ?? (row.component ? [row.component] : [])) {
      values[input.custom_id] = Array.isArray(input.values) ? input.values : String(input.value ?? '').trim();
    }
  }
  return values;
}

async function clipEventInteraction(ix, bot, tickets, { kind, action, arg, work }) {
  if (!tickets.enabled) return fail('Tickety są teraz wyłączone.');
  const e = (tickets.clipEvents ?? [])[Number(arg)];
  if (!e) return fail('Ten przycisk jest już nieaktualny.');
  if (action === 'evno') {
    return { response: { type: 7, data: { content: '', embeds: [errorEmbed('Bez akceptacji regulaminu klipów nie przyjmiemy zgłoszenia. Gdy zmienisz zdanie, kliknij przycisk eventu jeszcze raz.')], components: [] } } };
  }
  // Najpierw regulamin klipów (wspólny dla eventów, z zakładki Tickety w panelu); okienko dopiero po akceptacji.
  if (kind === 'tk' && action === 'ev' && tickets.clipRules) {
    return {
      response: {
        type: 4,
        data: {
          flags: EPHEMERAL,
          embeds: [{ color: colorInt(tickets.panel.color), title: `Regulamin klipów - ${clipLabel(e)}`.slice(0, 256), description: tickets.clipRules.slice(0, 4000), footer: { text: 'Przeczytaj regulamin i zaakceptuj go, żeby wysłać klip.' } }],
          components: [
            {
              type: 1,
              components: [
                { type: 2, style: 3, label: 'Akceptuję regulamin', custom_id: `tk|evok|${arg}` },
                { type: 2, style: 2, label: 'Nie akceptuję', custom_id: `tk|evno|${arg}` },
              ],
            },
          ],
        },
      },
    };
  }
  if (kind === 'tk') return { response: { type: 9, data: clipForm(e, arg, action === 'evfix' ? clipPrefill(ix) : {}) } };
  // Wysłane okienko. Otwarte z wiadomości widocznej tylko dla tej osoby (regulamin, błąd) - aktualizujemy ją.
  const values = modalValues(ix);
  const fromEphemeral = (Number(ix.raw.message?.flags ?? 0) & EPHEMERAL) !== 0;
  return work(fromEphemeral ? 6 : 5, async () => {
    const { problem, answers, file } = checkClipAnswers(e, values, ix.raw.data?.resolved?.attachments ?? {});
    if (problem) {
      const again = Array.isArray(values.file) && values.file.length ? ' Plik trzeba wgrać jeszcze raz.' : '';
      await ix.edit({
        content: '',
        embeds: [{ ...errorEmbed(`${problem}\nKliknij **Popraw formularz** - wpisane odpowiedzi wrócą do pól.${again}`), fields: clipFields(e, values) }],
        components: [{ type: 1, components: [{ type: 2, style: 1, label: 'Popraw formularz', custom_id: `tk|evfix|${arg}` }] }],
      });
      return null;
    }
    const { channel } = await createTicket(bot, {
      guildId: ix.guildId,
      user: ix.user,
      type: { label: clipLabel(e), welcome: CLIP_WELCOME },
      answers,
      rulesAccepted: Boolean(tickets.clipRules),
      channelName: () => clipChannelName(bot, e),
      eventId: e.id ?? null,
    });
    const ticket = await bot.store.openTicketByChannel(channel.id);
    const limit = Math.min(CLIP_ATTACH_MAX, Number(ix.raw.attachment_size_limit) || CLIP_ATTACH_MAX);
    const posted = file && ticket ? await postClipFile(bot, ticket, ix.user, file, limit).catch((error) => console.warn(`[tickety] Plik klipu: ${error.message}`)) : null;
    // Plik tylko jako link: osoba wie, że warto wkleić w tickecie stały link do klipu.
    const note = posted === 'link' ? '\nPlik jest w tickecie jako link, który bot odnawia, dopóki ticket jest otwarty. Jeśli możesz, wklej tam też stały link do klipu (np. YouTube, Dysk Google).' : '';
    return `Zgłoszenie wysłane - ticket: <#${channel.id}>${note}`;
  });
}

// ---------- Formularz (okienko Discorda przed otwarciem ticketu) ----------

const INVITE = /(?:https?:\/\/)?(?:www\.)?(?:discord(?:app)?\.com\/invite|discord\.gg)\/([\w-]{2,32})/i;
// Liczba z separatorami tysięcy („1 200”, „1.200”) albo bez; „1,5k”, „250-300” czy „5 tys.” są odrzucane.
const NUMBER_PART = /\d{1,3}(?:[ .,']\d{3})+(?!\d)|\d+/g;
const NUMBER_SHORTHAND = /\d\s*(?:k|tys|mln)(?![a-ząćęłńóśźż])/i;
const FIELD_MAX = { short: 200, long: 1000, number: 15, invite: 200 };

// prefill: etykieta pola → wartość - przy poprawianiu formularza wpisane wcześniej odpowiedzi wracają do pól.
function ticketForm(type, index, prefill = new Map()) {
  return {
    custom_id: `tkm|open|${index}`,
    title: `Nowy ticket - ${type.label}`.slice(0, 45),
    components: ticketFields(type).map((field, i) => {
      const required = field.required !== false;
      const max = FIELD_MAX[field.kind] ?? FIELD_MAX.short;
      const value = prefill.get(field.label);
      return {
        type: 1,
        components: [
          {
            type: 4,
            custom_id: `f${i}`,
            style: field.kind === 'long' ? 2 : 1,
            label: field.label.slice(0, 45),
            ...(field.placeholder ? { placeholder: field.placeholder.slice(0, 100) } : {}),
            ...(required ? { min_length: field.kind === 'long' ? 3 : 1 } : {}),
            max_length: max,
            required,
            ...(value ? { value: value.slice(0, max) } : {}),
          },
        ],
      };
    }),
  };
}

// Odpowiedzi z okienka w kolejności pól. Okienka sprzed formularzy miały jedno pole o ID `value`.
function formAnswers(ix, fields) {
  const values = new Map();
  for (const row of ix.raw.data?.components ?? []) {
    for (const input of row.components ?? []) values.set(input.custom_id === 'value' ? 'f0' : input.custom_id, String(input.value ?? '').trim());
  }
  return fields.map((field, i) => ({ label: field.label, kind: field.kind, required: field.required !== false, value: values.get(`f${i}`) ?? '' }));
}

// Sprawdza i ujednolica odpowiedzi (liczba, link zaproszenia). Zwraca opis problemu albo null. Do odpowiedzi
// z linkiem dopisuje dane serwera z Discorda - obsługa od razu widzi nazwę i prawdziwą liczbę członków.
async function checkAnswers(bot, answers, guildId) {
  for (const answer of answers) {
    if (!answer.value) {
      if (answer.required) return `Uzupełnij pole „${answer.label}”.`;
      continue;
    }
    if (answer.kind === 'number') {
      const parts = answer.value.match(NUMBER_PART) ?? [];
      if (parts.length !== 1 || NUMBER_SHORTHAND.test(answer.value) || parts[0].replace(/\D/g, '').length > 9) {
        return `W polu „${answer.label}” wpisz jedną liczbę, np. 250 (albo 1500 zamiast 1,5k).`;
      }
      answer.value = String(Number(parts[0].replace(/\D/g, '')));
    }
    if (answer.kind === 'invite') {
      const code = INVITE.exec(answer.value)?.[1];
      if (!code) return `W polu „${answer.label}” wklej link zaproszenia na serwer Discord, np. https://discord.gg/abc123.`;
      answer.value = `https://discord.gg/${code}`;
      let invite = null;
      try {
        invite = await bot.discord.get(`/invites/${code}`, { query: { with_counts: true } });
      } catch (error) {
        // Nieznane zaproszenie = wygasło albo jest błędne. Inny błąd (np. limit zapytań) nie blokuje ticketu.
        if (isGone(error)) {
          return `Link ${answer.value} nie działa - zaproszenie wygasło albo jest błędne. Wklej aktualny link (najlepiej bez limitu czasu).`;
        }
      }
      if (invite?.guild?.id === guildId) return 'To link do naszego serwera - wklej link do swojego.';
      if (invite?.guild) {
        answer.server = {
          name: invite.guild.name,
          members: invite.approximate_member_count ?? null,
          online: invite.approximate_presence_count ?? null,
          expiresAt: invite.expires_at ?? null,
        };
      }
    }
  }
  return null;
}

function serverSummary(server) {
  const parts = [`**${escapeMarkdown(server.name)}**`];
  if (Number.isFinite(server.members)) parts.push(`${server.members} członków`);
  if (Number.isFinite(server.online)) parts.push(`${server.online} online`);
  const expires = Date.parse(server.expiresAt ?? '');
  return `${parts.join(' • ')}${Number.isFinite(expires) ? `\n⚠️ Zaproszenie wygasa ${discordTimestamp(expires, 'R')}` : ''}`;
}

// Odpowiedzi jako pola embeda (powitanie w tickecie, log otwarcia, wiadomość z błędem do poprawienia).
function answerFields(answers, { withServer = true } = {}) {
  return answers
    .filter((a) => a.value)
    .flatMap((a) => [
      // link: odpowiedź jako klikalny link (np. profil na TikToku); w bazie zostaje sama treść.
      { name: a.label.slice(0, 256), value: (a.link ? `[${escapeMarkdown(a.value)}](${a.link})` : a.value).slice(0, 1024) },
      ...(withServer && a.server ? [{ name: 'Serwer z zaproszenia', value: serverSummary(a.server) }] : []),
    ]);
}

// Tekst do bazy (lista ticketów w panelu, nagłówek zapisu rozmowy): jedna odpowiedź = sama treść.
function answersText(answers) {
  const filled = answers.filter((a) => a.value);
  if (filled.length === 1 && !filled[0].server) return filled[0].value;
  return filled
    .flatMap((a) => [
      `${a.label}: ${a.value}`,
      ...(a.server ? [`Serwer z zaproszenia: ${a.server.name}${Number.isFinite(a.server.members) ? ` (${a.server.members} członków)` : ''}`] : []),
    ])
    .join('\n');
}

// ---------- Tworzenie ----------

// Ocena zgłoszenia eventu z klipami (tylko obsługa): znaczek przed nazwą kanału (✅-tkt-poz-0001) i wiadomość dla
// autora. Kolejne kliknięcie podmienia znaczek.
const REVIEW = {
  rvok: { emoji: '✅', label: 'Zaakceptowano', style: 3, message: 'Zgłoszenie zaakceptowane.' },
  rvno: { emoji: '❌', label: 'Odrzucono', style: 4, message: 'Zgłoszenie odrzucone.' },
  rvfix: { emoji: '❗', label: 'Coś nie pasuje', style: 2, message: 'Coś nie pasuje w zgłoszeniu.' },
};

// Event zgłoszenia: po id zapisanym w tickecie, a w ticketach sprzed tej zmiany - po nazwie („Event - Poziomy”).
const clipEventOf = (tickets, ticket) => (tickets.clipEvents ?? []).find((e) => (ticket.eventId ? e.id === ticket.eventId : clipLabel(e) === ticket.type)) ?? null;

function roleProblem(error) {
  if (error instanceof DiscordError && error.code === 10007) return 'tej osoby nie ma już na serwerze.';
  if (error instanceof DiscordError && error.code === 10011) return 'tej roli już nie ma - wybierz inną przy evencie w panelu.';
  if (error instanceof DiscordError && (error.status === 403 || error.code === 50013)) return 'bot potrzebuje uprawnienia „Zarządzanie rolami” i swojej roli wyżej niż ta rola.';
  return error.message;
}

// Rola za zaakceptowane zgłoszenie (ustawiana przy evencie w panelu): ✅ daje ją autorowi. Gdy obsługa zmieni ocenę
// na ❌ albo ❗, bot zabiera rolę, którą dał przy akceptacji; jeśli autor miał ją już wcześniej, rola zostaje.
// Zwraca dopiski do wiadomości dla autora i do odpowiedzi dla obsługi.
async function reviewRole(bot, ticket, action, moderator) {
  const none = { author: '', staff: '' };
  const reason = `Ocena zgłoszenia ${ticketName(ticket)} (${moderator.username})`;
  const member = `/guilds/${ticket.guildId}/members/${ticket.userId}`;
  if (action !== 'rvok') {
    const roleId = ticket.grantedRoleId;
    if (!roleId) return none;
    try {
      await bot.discord.delete(`${member}/roles/${roleId}`, { reason });
    } catch (error) {
      if (!isGone(error)) return { author: '', staff: ` Nie udało się zabrać roli <@&${roleId}>: ${roleProblem(error)}` };
    }
    await bot.store.updateTicket(ticket.id, { grantedRoleId: null });
    return { author: '', staff: ` Zabrano rolę <@&${roleId}> daną przy akceptacji.` };
  }
  const roleId = clipEventOf((await bot.store.getConfig()).tickets, ticket)?.role;
  if (!roleId || ticket.grantedRoleId === roleId) return none;
  try {
    const { roles = [] } = (await bot.discord.get(member)) ?? {};
    if (roles.includes(roleId)) return { author: '', staff: ` <@${ticket.userId}> ma już rolę <@&${roleId}>.` };
    await bot.discord.put(`${member}/roles/${roleId}`, undefined, { reason });
  } catch (error) {
    return { author: '', staff: ` Nie udało się dać roli <@&${roleId}>: ${roleProblem(error)}` };
  }
  await bot.store.updateTicket(ticket.id, { grantedRoleId: roleId });
  return { author: ` Dostajesz rolę <@&${roleId}>.`, staff: ` Autor dostał rolę <@&${roleId}>.` };
}

// Przyciski w powitaniu ticketu; zgłoszenia eventów (ticket z nazwą z kanału) mają na górze rząd oceny.
function ticketButtons(ticket) {
  const review = ticket.label
    ? [{ type: 1, components: Object.entries(REVIEW).map(([action, r]) => ({ type: 2, style: r.style, label: r.label, emoji: { name: r.emoji }, custom_id: `tk|${action}|${ticket.id}` })) }]
    : [];
  return [
    ...review,
    {
      type: 1,
      components: [
        { type: 2, style: 4, label: 'Zamknij', custom_id: `tk|close|${ticket.id}` },
        { type: 2, style: 3, label: ticket.claimedBy ? 'Przejęty' : 'Przejmij', custom_id: `tk|claim|${ticket.id}`, disabled: Boolean(ticket.claimedBy) },
        { type: 2, style: 2, label: 'Dodaj osobę', custom_id: `tk|add|${ticket.id}` },
      ],
    },
  ];
}

async function ticketLog(bot, channelId, payload, files) {
  if (!channelId) return;
  await bot.discord
    .post(`/channels/${channelId}/messages`, { allowed_mentions: { parse: [] }, ...payload }, files ? { files } : undefined)
    .catch((error) => console.warn(`[tickety] Log: ${error.message}`));
}

// answers: odpowiedzi z formularza [{ label, value, server? }] (sprawdzone przez checkAnswers).
// channelName: async () => nazwa kanału (np. tkt-poz-0001 dla eventu z klipami) - wołana dopiero po sprawdzeniu
// limitu otwartych ticketów, żeby odrzucone zgłoszenie nie zabierało numeru; bez niej - szablon z ustawień.
export async function createTicket(bot, { guildId, user, type, answers = [], rulesAccepted = false, channelName = null, eventId = null }) {
  const { tickets } = await bot.store.getConfig();
  const eff = typeSettings(tickets, type.label);

  // Ticket, którego kanał ktoś usunął ręcznie, nie powinien blokować nowego.
  const open = [];
  for (const ticket of await bot.store.openTicketsForUser(user.id)) {
    const channel = ticket.channelId ? await bot.discord.get(`/channels/${ticket.channelId}`).catch((e) => (isGone(e) ? null : ticket)) : null;
    if (channel) open.push(ticket);
    else await bot.store.updateTicket(ticket.id, { status: 'closed' });
  }
  if (open.length >= tickets.maxOpen) throw new ActionError(`Masz już otwarty ticket: <#${open[0].channelId}>`);

  const subject = answersText(answers);
  let ticket = await bot.store.addTicket({ guildId, userId: user.id, userTag: user.username, type: type.label, subject });
  const number = ticketNumber(ticket.id);
  // Własna nazwa kanału (eventy z klipami: tkt-poz-0001) jest też nazwą ticketu w powitaniu, logach i zamknięciu.
  const label = channelName ? String(await channelName()).slice(0, 100) : null;
  const shown = label ?? `Ticket #${number}`;
  const vars = { numer: number, nick: user.username, uzytkownik: `<@${user.id}>`, typ: type.label };
  const fields = [...answerFields(answers), ...(rulesAccepted ? [{ name: 'Regulamin', value: '✅ Zaakceptowany przed otwarciem ticketu' }] : [])];
  const { botUser } = await getGuildContext(bot);
  const overwrites = [
    { id: guildId, type: 0, allow: '0', deny: String(P.VIEW_CHANNEL) },
    { id: user.id, type: 1, allow: String(memberAllow(eff)), deny: '0' },
    { id: botUser.id, type: 1, allow: String(MEMBER_ALLOW), deny: '0' },
    ...eff.supportRoleIds.map((id) => ({ id, type: 0, allow: String(MEMBER_ALLOW | P.MANAGE_MESSAGES), deny: '0' })),
  ];

  let channel;
  try {
    channel = await bot.discord.post(
      `/guilds/${guildId}/channels`,
      {
        name: (label ?? fillTemplate(tickets.nameTemplate || 'ticket-{numer}', vars)).slice(0, 100),
        type: 0,
        topic: `${shown} • ${user.username} • ${type.label}`.slice(0, 1024),
        permission_overwrites: overwrites,
        ...(eff.categoryId ? { parent_id: eff.categoryId } : {}),
      },
      { reason: `Ticket #${number} (${user.username})` },
    );
  } catch (error) {
    await bot.store.deleteTicket(ticket.id);
    throw error;
  }
  ticket = await bot.store.updateTicket(ticket.id, { channelId: channel.id, ...(label ? { label } : {}), ...(eventId ? { eventId } : {}) });

  // Tylko oznaczenie autora - obsługa i tak widzi kanał (ma do niego dostęp od razu po utworzeniu),
  // więc pingowanie całej roli przy każdym nowym tickecie byłoby tylko spamem powiadomień.
  await bot.discord.post(`/channels/${channel.id}/messages`, {
    content: `<@${user.id}>`,
    allowed_mentions: { users: [user.id] },
    embeds: [
      {
        color: colorInt(tickets.panel.color),
        title: `${shown} • ${type.label}`.slice(0, 256),
        description: fillTemplate(type.welcome || tickets.welcome, vars),
        ...(fields.length ? { fields } : {}),
        footer: { text: BRAND },
      },
    ],
    components: ticketButtons(ticket),
  });
  await ticketLog(bot, eff.logChannelId, {
    embeds: [
      {
        color: COLORS.info,
        title: `Otwarto ticket ${ticketName(ticket)}`,
        description: `**Autor:** <@${user.id}> \`${user.username}\`\n**Typ:** ${type.label}\n**Kanał:** <#${channel.id}>`,
        ...(fields.length ? { fields } : {}),
      },
    ],
  });
  return { ticket, channel };
}

// ---------- Zamykanie ----------

async function fetchHistory(bot, channelId) {
  const all = [];
  let before;
  for (let page = 0; page < HISTORY_PAGES; page += 1) {
    const batch = await bot.discord.get(`/channels/${channelId}/messages`, { query: { limit: 100, ...(before ? { before } : {}) } });
    if (!batch?.length) break;
    all.push(...batch);
    before = batch.at(-1).id;
    if (batch.length < 100) break;
  }
  return all.reverse();
}

const snowflakeMs = (id) => Number((BigInt(id) >> 22n) + 1420070400000n);
const plTime = (ms) => new Date(ms).toLocaleString('pl-PL', { timeZone: 'Europe/Warsaw' });

export function buildTranscript(ticket, messages, closer, reason = '') {
  const header = [
    `Zapis ticketu ${ticketName(ticket)} - ${BRAND}`,
    `Autor: ${ticket.userTag ?? ticket.userId} (${ticket.userId})`,
    `Typ: ${ticket.type ?? '-'}`,
    // Kilka odpowiedzi z formularza („Pole: odpowiedź” w liniach) albo jedna - sama treść sprawy.
    ticket.subject ? (ticket.subject.includes('\n') ? `Formularz:\n${ticket.subject.replace(/^/gm, '  ')}` : `Sprawa: ${ticket.subject}`) : null,
    `Otwarty: ${plTime(ticket.createdAt)}`,
    `Zamknął: ${closer.username} (${closer.id}), ${plTime(Date.now())}`,
    reason ? `Powód zamknięcia: ${reason}` : null,
    '',
  ].filter((line) => line !== null);
  const lines = messages.map((m) => {
    const when = m.timestamp ? new Date(m.timestamp).getTime() : snowflakeMs(m.id);
    const author = m.author?.global_name ?? m.author?.username ?? 'nieznany';
    const extras = [
      ...(m.embeds ?? []).map((e) => `[embed: ${e.title ?? e.description ?? ''}]`.slice(0, 200)),
      ...(m.attachments ?? []).map((a) => `[załącznik: ${a.url}]`),
    ];
    return `[${plTime(when)}] ${author}: ${m.content ?? ''}${extras.length ? ` ${extras.join(' ')}` : ''}`;
  });
  return [...header, ...lines].join('\n');
}

function closedSummary(ticket, closer, messageCount, reason = '') {
  return {
    color: COLORS.muted,
    title: `Ticket ${ticketName(ticket)} zamknięty`,
    fields: [
      { name: 'Autor', value: `<@${ticket.userId}>`, inline: true },
      { name: 'Zamknął', value: closer ? `<@${closer.id}>` : '-', inline: true },
      { name: 'Typ', value: ticket.type ?? '-', inline: true },
      ...(ticket.claimedBy ? [{ name: 'Przejął', value: `<@${ticket.claimedBy}>`, inline: true }] : []),
      { name: 'Otwarty', value: discordTimestamp(ticket.createdAt, 'f'), inline: true },
      { name: 'Wiadomości', value: String(messageCount), inline: true },
      ...(reason ? [{ name: 'Powód zamknięcia', value: reason.slice(0, 1024) }] : []),
    ],
    footer: { text: BRAND },
  };
}

// reason: powód zamknięcia (wymagany w Discordzie i w panelu) - trafia do podsumowania, logów, DM i zapisu rozmowy.
export async function closeTicket(bot, ticket, closer, reason = '') {
  const { tickets } = await bot.store.getConfig();
  const eff = typeSettings(tickets, ticket.type);
  const number = ticketNumber(ticket.id);
  const messages = await fetchHistory(bot, ticket.channelId).catch(() => []);
  const transcript = buildTranscript(ticket, messages, closer, reason);
  const file = { name: `ticket-${number}.txt`, content: transcript };
  const summary = closedSummary(ticket, closer, messages.length, reason);
  await ticketLog(bot, eff.logChannelId, { embeds: [summary] }, [file]);
  if (tickets.dmTranscript) {
    try {
      const dm = await bot.discord.post('/users/@me/channels', { recipient_id: ticket.userId });
      await bot.discord.post(`/channels/${dm.id}/messages`, { embeds: [{ ...summary, title: `Twój ticket ${ticketName(ticket)} został zamknięty` }] }, { files: [file] });
    } catch {
      // Zamknięte DM - trudno.
    }
  }
  await bot.store.updateTicket(ticket.id, { status: 'closed', closedBy: closer.id });
  const channel = await archiveTicketChannel(bot, ticket, eff).catch((error) => {
    console.warn(`[tickety] Archiwizacja #${number}: ${error.message}`);
    return null;
  });
  // Zapis rozmowy i informacja o zamknięciu - od razu, na kanał, który już widzi tylko obsługa.
  // Przycisk pozwala usunąć kanał z archiwum, gdy sprawa przestanie być potrzebna.
  if (channel) {
    await bot.discord
      .post(
        `/channels/${ticket.channelId}/messages`,
        {
          embeds: [summary],
          allowed_mentions: { parse: [] },
          components: [{ type: 1, components: [{ type: 2, style: 4, label: 'Usuń kanał z archiwum', custom_id: `tk|delete|${ticket.id}` }] }],
        },
        { files: [file] },
      )
      .catch((error) => {
        if (!isGone(error)) console.warn(`[tickety] Zapis na kanał #${number}: ${error.message}`);
      });
  }
}

// ---------- Czyszczenie archiwum ticketów (zadanie na żądanie) ----------
// Wpis stanu ticket_archive_purge = { requestedAt, categoryId } zleca usunięcie wszystkich kanałów tekstowych
// z kategorii archiwum ticketów. Cron usuwa je partiami (po `batch` na przebieg - limity Discorda), aż kategoria
// będzie pusta; sama kategoria zostaje. Dla pewności kategoria musi być ustawiona jako archiwum ticketów i mieć
// w nazwie „archiw”, a kanały otwartych ticketów są pomijane. Postęp i wynik zostają w tym samym wpisie.
const ARCHIVE_PURGE = 'ticket_archive_purge';
export async function purgeTicketArchive(bot, { now = Date.now(), batch = 15 } = {}) {
  const job = await bot.store.getState(ARCHIVE_PURGE);
  if (!job?.requestedAt || job.finishedAt || !bot.discord) return null;
  const save = async (patch, done = false) => {
    const out = { ...job, ...patch, lastRunAt: now, ...(done ? { finishedAt: now } : {}) };
    await bot.store.setState(ARCHIVE_PURGE, out);
    return out;
  };
  const { tickets } = await bot.store.getConfig();
  const archives = new Set([tickets.archiveCategoryId, ...(tickets.types ?? []).map((t) => t.archiveCategoryId)].filter(Boolean));
  if (!archives.has(job.categoryId)) return save({ error: 'Ta kategoria nie jest ustawiona jako archiwum ticketów - nic nie usunięto.' }, true);
  const channels = await bot.discord.get(`/guilds/${await resolveGuildId(bot)}/channels`);
  const category = channels.find((c) => c.id === job.categoryId && c.type === 4);
  if (!category) return save({ error: 'Nie ma już takiej kategorii na serwerze - nic nie usunięto.' }, true);
  if (!/archiw/i.test(category.name)) return save({ categoryName: category.name, error: `Kategoria „${category.name}” nie wygląda na archiwum - nic nie usunięto.` }, true);
  const open = new Set((await bot.store.listTickets({ limit: 10_000 })).filter((t) => t.status === 'open').map((t) => t.channelId));
  const inside = channels.filter((c) => c.parent_id === category.id && c.type === 0);
  const todo = inside.filter((c) => !open.has(c.id));
  let deleted = job.deleted ?? 0;
  const names = [...(job.names ?? [])];
  let stopped = null;
  for (const channel of todo.slice(0, batch)) {
    try {
      await bot.discord.delete(`/channels/${channel.id}`, { reason: 'Czyszczenie archiwum ticketów' });
    } catch (error) {
      if (!isGone(error)) {
        stopped = error;
        break;
      }
    }
    deleted += 1;
    names.push(channel.name);
  }
  const remaining = todo.length - (deleted - (job.deleted ?? 0));
  const progress = { categoryName: category.name, deleted, names: names.slice(-300), remaining, skippedOpen: inside.length - todo.length };
  // Limit Discorda - reszta w następnym przebiegu; inny błąd (np. brak uprawnień) kończy zadanie z opisem.
  if (stopped && !(stopped instanceof DiscordError && stopped.status === 429)) {
    const forbidden = stopped instanceof DiscordError && (stopped.status === 403 || stopped.code === 50013);
    return save({ ...progress, error: forbidden ? 'Bot nie ma uprawnienia „Zarządzanie kanałami” w kategorii archiwum.' : stopped.message }, true);
  }
  return save(progress, remaining <= 0);
}

// Kanał NIE jest usuwany - zostaje jako archiwum. Przenosi się do kategorii zamkniętych ticketów (jeśli
// ustawiona) i znika dla wszystkich poza obsługą (nawet dla autora) - usuwamy nadpisania uprawnień
// każdego poza @everyone (już ma zakaz VIEW_CHANNEL z chwili utworzenia), botem i rolami obsługi.
// Zwraca pobrany kanał (albo null, gdy ktoś go już ręcznie usunął).
async function archiveTicketChannel(bot, ticket, eff) {
  let channel;
  try {
    channel = await bot.discord.get(`/channels/${ticket.channelId}`);
  } catch (error) {
    if (isGone(error)) return null;
    throw error;
  }
  const { botUser } = await getGuildContext(bot);
  const keep = new Set([ticket.guildId, botUser.id, ...eff.supportRoleIds]);
  const number = ticketNumber(ticket.id);
  for (const overwrite of channel.permission_overwrites ?? []) {
    if (keep.has(overwrite.id)) continue;
    await bot.discord.delete(`/channels/${ticket.channelId}/permissions/${overwrite.id}`, { reason: `Archiwizacja ticketu #${number}` }).catch(() => {});
  }
  if (eff.archiveCategoryId && eff.archiveCategoryId !== channel.parent_id) {
    await bot.discord.patch(`/channels/${ticket.channelId}`, { parent_id: eff.archiveCategoryId }, { reason: `Archiwizacja ticketu #${number}` });
  }
  return channel;
}

// ---------- Przejęcie pierwszą odpowiedzią ----------
// Pierwsza wiadomość kogoś z obsługi (te same role co przy przycisku „Przejmij” albo właściciel serwera)
// w otwartym, nieprzejętym tickecie przejmuje go - bez klikania (można wyłączyć w panelu: tickets.autoClaim).
// Autor ticketu, boty i webhooki się nie liczą. Kanały, które nie są wolnymi ticketami, bot pamięta przez
// chwilę, żeby nie pytać bazy przy każdej wiadomości na serwerze.
const CLAIM_SKIP_MS = 30 * 60_000;
export async function onMessageTicketClaim(bot, message) {
  if (!message?.guild_id || !message.author || message.author.bot || message.webhook_id) return null;
  if (![0, 19].includes(message.type ?? 0)) return null;
  const key = `ticketClaim:${message.channel_id}`;
  const hit = bot.cache.get(key);
  if (hit && Date.now() - hit.at < CLAIM_SKIP_MS) return null;
  const { tickets } = await bot.store.getConfig();
  if (!tickets.enabled || tickets.autoClaim === false) return null;
  const ticket = await bot.store.openTicketByChannel(message.channel_id);
  if (!ticket || ticket.claimedBy) {
    bot.cache.set(key, { at: Date.now() });
    return null;
  }
  if (ticket.userId === message.author.id) return null;
  const eff = typeSettings(tickets, ticket.type);
  if (!(await isSupport(bot, { ...message.member, id: message.author.id }, eff))) return null;
  const claimed = await bot.store.claimTicketIfFree(ticket.id, message.author.id);
  if (!claimed) return null;
  bot.cache.set(key, { at: Date.now() });
  // Przycisk „Przejmij” w wiadomości powitalnej ticketu → „Przejęty” (jak po kliknięciu).
  try {
    const recent = await bot.discord.get(`/channels/${ticket.channelId}/messages`, { query: { limit: 50 } });
    const welcome = (recent ?? []).find((m) => JSON.stringify(m.components ?? []).includes(`"tk|claim|${ticket.id}"`));
    if (welcome) await bot.discord.patch(`/channels/${ticket.channelId}/messages/${welcome.id}`, { components: ticketButtons(claimed) });
  } catch (error) {
    console.warn(`[tickety] Przycisk po przejęciu: ${error.message}`);
  }
  await bot.discord.post(`/channels/${ticket.channelId}/messages`, {
    embeds: [{ color: COLORS.success, description: `Ticket przejęty przez <@${message.author.id}> - pierwsza odpowiedź obsługi.` }],
    allowed_mentions: { parse: [] },
  });
  return claimed;
}

// ---------- Przyciski, listy i okna ----------

export const isTicketCustomId = (customId) => /^tk[ms]?\|/.test(String(customId ?? ''));

// Obsługa ticketu (Przejmij, Zamknij i Dodaj osobę za autora, usuwanie z archiwum) = role z listy „Obsługa”
// w panelu (z rodzaju ticketu albo ogólna z zakładki Tickety) plus właściciel serwera. Tickety nie należą do
// żadnej komendy, więc ich listą ról jest właśnie „Obsługa” - tak jak przy komendach (zakładka Uprawnienia)
// decyduje lista z panelu, a samo uprawnienie Administrator czy „Zarządzanie kanałami” obsługi nie daje.
async function isSupport(bot, member, eff) {
  if (!member) return false;
  if (eff.supportRoleIds.some((id) => member.roles?.includes(id))) return true;
  // Właściciela rozpoznajemy po ID serwera (jego uprawnienia z Discorda wyglądają jak administratora).
  const ownerId = await getGuildContext(bot).then((gctx) => gctx.guild.ownerId, () => null);
  return Boolean(ownerId) && member.id === ownerId;
}

function modalReason(ix) {
  for (const row of ix.raw.data?.components ?? []) {
    for (const input of row.components ?? []) if (input.custom_id === 'reason') return String(input.value ?? '').trim();
  }
  return '';
}

const fail = (text) => ({ response: { type: 4, data: { flags: EPHEMERAL, embeds: [errorEmbed(text)] } } });

export async function handleTicketInteraction(ix, bot) {
  const [kind, action, arg] = String(ix.customId).split('|');
  const { tickets } = await bot.store.getConfig();

  const work = (deferType, fn) => ({
    response: deferType === 5 ? { type: 5, data: { flags: EPHEMERAL } } : { type: 6 },
    task: async () => {
      try {
        const text = await fn();
        if (text) await ix.edit({ content: '', embeds: [successEmbed(text)], components: [] });
      } catch (error) {
        await ix.edit({ content: '', embeds: [errorEmbed(describeError(error))], components: [] }).catch(() => {});
      }
    },
  });

  // Eventy z klipami: ev (przycisk i wysłane okienko), evok - „Akceptuję regulamin”, evno - odmowa, evfix - poprawa.
  if (['ev', 'evok', 'evno', 'evfix'].includes(action)) return clipEventInteraction(ix, bot, tickets, { kind, action, arg, work });

  // open: przycisk w panelu ticketów (i wysłany formularz), accept: „Akceptuję regulamin”, decline: odmowa,
  // retry: „Popraw formularz” pod błędem w odpowiedziach.
  if (['open', 'retry', 'accept', 'decline'].includes(action)) {
    if (!tickets.enabled) return fail('Tickety są teraz wyłączone.');
    const type = tickets.types[Number(arg)];
    if (!type) return fail('Ten przycisk jest już nieaktualny.');
    if (action === 'decline') {
      return { response: { type: 7, data: { content: '', embeds: [errorEmbed('Bez akceptacji regulaminu nie otworzymy tego ticketu. Gdy zmienisz zdanie, kliknij przycisk w panelu jeszcze raz.')], components: [] } } };
    }
    // Ekran z regulaminem przed formularzem (np. regulamin partnerstw - tekst z zakładki Tickety w panelu).
    if (kind === 'tk' && action === 'open' && type.rules) {
      return {
        response: {
          type: 4,
          data: {
            flags: EPHEMERAL,
            embeds: [{ color: colorInt(tickets.panel.color), title: `Regulamin - ${type.label}`.slice(0, 256), description: type.rules.slice(0, 4000), footer: { text: 'Aby przejść dalej, zaakceptuj regulamin.' } }],
            components: [
              {
                type: 1,
                components: [
                  { type: 2, style: 3, label: 'Akceptuję regulamin', custom_id: `tk|accept|${arg}` },
                  { type: 2, style: 2, label: 'Nie akceptuję', custom_id: `tk|decline|${arg}` },
                ],
              },
            ],
          },
        },
      };
    }
    const fields = ticketFields(type);
    if (kind === 'tk' && fields.length) {
      // Odpowiedzi do poprawienia wracają z wiadomości z błędem (jej pola to „etykieta: odpowiedź”).
      const prefill = new Map(action === 'retry' ? (ix.raw.message?.embeds?.[0]?.fields ?? []).map((f) => [f.name, String(f.value ?? '')]) : []);
      return { response: { type: 9, data: ticketForm(type, arg, prefill) } };
    }
    const answers = kind === 'tkm' ? formAnswers(ix, fields) : [];
    // Formularz otwarty z wiadomości z błędem (widocznej tylko dla tej osoby) aktualizuje ją zamiast dodawać nową;
    // ekran z regulaminem (bez formularza) też jest wiadomością tej osoby - aktualizujemy ją.
    const fromRetry = (kind === 'tkm' && (Number(ix.raw.message?.flags ?? 0) & EPHEMERAL) !== 0) || (kind === 'tk' && action === 'accept');
    return work(fromRetry ? 6 : 5, async () => {
      const problem = await checkAnswers(bot, answers, ix.guildId);
      if (problem) {
        await ix.edit({
          content: '',
          embeds: [{ ...errorEmbed(`${problem}\nKliknij **Popraw formularz** - wpisane odpowiedzi wrócą do pól.`), fields: answerFields(answers, { withServer: false }) }],
          components: [{ type: 1, components: [{ type: 2, style: 1, label: 'Popraw formularz', custom_id: `tk|retry|${arg}` }] }],
        });
        return null;
      }
      const { channel } = await createTicket(bot, { guildId: ix.guildId, user: ix.user, type, answers, rulesAccepted: Boolean(type.rules) });
      return `Ticket utworzony: <#${channel.id}>`;
    });
  }

  const ticket = await bot.store.getTicket(Number(arg));
  if (!ticket) return fail('Ten ticket już nie istnieje.');
  const eff = typeSettings(tickets, ticket.type);

  // Przycisk pod zapisem rozmowy w archiwum - działa tylko na już zamkniętym tickecie, więc sprawdzany
  // jest przed ogólnym „musi być otwarty” niżej.
  if (kind === 'tk' && (action === 'delete' || action === 'deleteconfirm')) {
    if (ticket.status !== 'closed') return fail('Ten ticket nie jest jeszcze zamknięty.');
    if (!(await isSupport(bot, ix.member, eff))) return fail('Usunąć kanał z archiwum może tylko obsługa.');
    if (action === 'delete') {
      return {
        response: {
          type: 4,
          data: {
            flags: EPHEMERAL,
            content: 'Na pewno usunąć ten kanał z archiwum? Tej operacji nie można cofnąć.',
            components: [{ type: 1, components: [{ type: 2, style: 4, label: 'Tak, usuń', custom_id: `tk|deleteconfirm|${ticket.id}` }] }],
          },
        },
      };
    }
    return work(6, async () => {
      await bot.discord.delete(`/channels/${ticket.channelId}`, { reason: `Usunięcie archiwum ticketu #${ticketNumber(ticket.id)}` }).catch((error) => {
        if (!isGone(error)) throw error;
      });
      return 'Kanał usunięty z archiwum.';
    });
  }

  if (ticket.status !== 'open') return fail('Ten ticket jest już zamknięty.');
  const owner = ix.user.id === ticket.userId;

  // Ocena zgłoszenia: znaczek przed nazwą kanału i wiadomość dla autora. Discord pozwala zmienić nazwę kanału tylko
  // 2 razy na 10 minut - przy limicie obsługa dostaje informację, za ile spróbować.
  if (kind === 'tk' && REVIEW[action]) {
    if (!(await isSupport(bot, ix.member, eff))) return fail('Zgłoszenie ocenia tylko obsługa.');
    const r = REVIEW[action];
    return work(5, async () => {
      const name = `${r.emoji}-${ticket.label ?? `ticket-${ticketNumber(ticket.id)}`}`.slice(0, 100);
      try {
        await bot.discord.patch(`/channels/${ticket.channelId}`, { name }, { reason: `${r.label} (${ix.user.username})` });
      } catch (error) {
        if (error instanceof DiscordError && error.status === 429) {
          const minutes = Math.max(1, Math.ceil(Number(error.body?.retry_after ?? 600) / 60));
          throw new ActionError(`Discord pozwala zmienić nazwę kanału tylko 2 razy na 10 minut - spróbuj za ${minutes} min.`);
        }
        throw error;
      }
      const role = await reviewRole(bot, ticket, action, ix.user);
      await bot.discord.post(`/channels/${ticket.channelId}/messages`, {
        content: `<@${ticket.userId}> ${r.emoji} ${r.message}${role.author} Oznaczył(a): <@${ix.user.id}>.`,
        allowed_mentions: { users: [ticket.userId] },
      });
      return `Oznaczono: ${r.emoji} ${r.label}. Kanał nazywa się teraz ${name}.${role.staff}`;
    });
  }
  // Autor, któremu rodzaj ticketu na to pozwala, albo obsługa (sprawdzana dopiero wtedy, gdy trzeba).
  const allowed = async (authorMay) => (owner && authorMay) || isSupport(bot, ix.member, eff);

  if (kind === 'tks' && action === 'add') {
    if (!(await allowed(eff.authorCanAdd))) return fail('W tym rodzaju ticketu osoby dodaje tylko obsługa.');
    return work(6, async () => {
      const added = ix.values.filter((id) => id !== ticket.userId);
      for (const id of added) {
        await bot.discord.put(`/channels/${ticket.channelId}/permissions/${id}`, { type: 1, allow: String(memberAllow(eff)), deny: '0' });
      }
      if (added.length) {
        await bot.discord.post(`/channels/${ticket.channelId}/messages`, {
          content: `${added.map((id) => `<@${id}>`).join(' ')} - <@${ix.user.id}> dodał(a) Cię do tego ticketu.`,
          allowed_mentions: { users: added },
        });
      }
      return added.length ? `Dodano: ${added.map((id) => `<@${id}>`).join(', ')}` : 'Nikogo nie dodano.';
    });
  }

  switch (action) {
    case 'close':
      if (!(await allowed(eff.authorCanClose))) return fail(owner ? 'Ten rodzaj ticketu zamyka tylko obsługa.' : 'Ticket może zamknąć jego autor albo obsługa.');
      if (kind === 'tkm') {
        // Wysłane okienko z powodem - dopiero teraz ticket się zamyka (kanał trafia do archiwum, a zapis rozmowy do logów, DM i na kanał).
        const reason = modalReason(ix);
        if (reason.length < 3) return fail('Podaj powód zamknięcia (co najmniej 3 znaki).');
        return work(5, async () => {
          await closeTicket(bot, ticket, ix.user, reason);
          return 'Ticket zamknięty i zarchiwizowany.';
        });
      }
      return {
        response: {
          type: 9,
          data: {
            custom_id: `tkm|close|${ticket.id}`,
            title: `Zamknięcie ticketu ${ticketName(ticket)}`.slice(0, 45),
            components: [{ type: 1, components: [{ type: 4, custom_id: 'reason', style: 2, label: 'Powód zamknięcia', placeholder: 'Np. sprawa rozwiązana, brak odpowiedzi autora…', min_length: 3, max_length: 500, required: true }] }],
          },
        },
      };
    case 'claim':
      if (!(await isSupport(bot, ix.member, eff))) return fail('Przejąć ticket może tylko obsługa.');
      return work(5, async () => {
        const claimed = await bot.store.updateTicket(ticket.id, { claimedBy: ix.user.id });
        if (ix.raw.message?.id) {
          await bot.discord.patch(`/channels/${ticket.channelId}/messages/${ix.raw.message.id}`, { components: ticketButtons(claimed) }).catch(() => {});
        }
        await bot.discord.post(`/channels/${ticket.channelId}/messages`, {
          embeds: [{ color: COLORS.success, description: `Ticket przejęty przez <@${ix.user.id}>.` }],
          allowed_mentions: { parse: [] },
        });
        return 'Przejęto ticket.';
      });
    case 'add':
      if (!(await allowed(eff.authorCanAdd))) return fail(owner ? 'W tym rodzaju ticketu osoby dodaje tylko obsługa.' : 'Osoby do ticketu może dodać jego autor albo obsługa.');
      return {
        response: {
          type: 4,
          data: {
            flags: EPHEMERAL,
            content: 'Kogo dodać do ticketu?',
            components: [{ type: 1, components: [{ type: 5, custom_id: `tks|add|${ticket.id}`, placeholder: 'Wybierz osoby', min_values: 1, max_values: 10 }] }],
          },
        },
      };
    default:
      return fail('Nieznana akcja.');
  }
}
