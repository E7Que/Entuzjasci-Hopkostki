// Tickety: wiadomość-panel z przyciskami (wysyłana z panelu) → formularz (okienko Discorda) → prywatny
// kanał dla osoby i obsługi. Każdy przycisk to rodzaj ticketu z własnym formularzem (np. Zgłoszenie,
// Partnerstwo: link do serwera, liczba członków, powód).
// W tickecie: Zamknij (z wymaganym powodem w okienku, zapis rozmowy i powód do logów i w DM), Przejmij, Dodaj osobę.

import { P } from './permissions.js';
import { DiscordError } from './rest.js';
import { ActionError, describeError, getGuildContext } from './moderation.js';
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
const CLIP_INPUTS = [
  { id: 'run', label: 'Run (od - do)', placeholder: 'np. 30-100', max: 20, run: true, required: true },
  { id: 'clip', label: 'Link do klipu', placeholder: 'np. https://youtu.be/… albo https://medal.tv/…', max: 400, required: false, description: 'Albo wgraj plik z klipem niżej.' },
];
const clipInputs = (e) => CLIP_INPUTS.filter((f) => !f.run || e.run);
const CLIP_FILE_LABEL = 'Plik z klipem';
const megabytes = (bytes) => `${(Number(bytes) / 1048576).toFixed(1).replace('.', ',')} MB`;
// Wgrany plik trafia do ticketu jako link Discorda (bot go nie pobiera, więc rozmiar nie gra roli). Link jest podpisany
// czasowo: parametr ex w adresie to chwila wygaśnięcia (sekundy, zapis szesnastkowy) - z niego jest odliczanie.
export function linkExpiry(url) {
  try {
    const ex = new URL(url).searchParams.get('ex');
    const seconds = ex ? parseInt(ex, 16) : NaN;
    return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : null;
  } catch {
    return null;
  }
}

// Okienko z polami w etykietach (Label): tekst (run, link) i wgranie pliku (File Upload).
function clipForm(e, index, prefill = {}) {
  return {
    custom_id: `tkm|ev|${index}`,
    title: clipLabel(e).slice(0, 45),
    components: [
      ...clipInputs(e).map((f) => ({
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
      })),
      {
        type: 18,
        label: CLIP_FILE_LABEL,
        description: 'Obsługa dostanie link do pliku, który po czasie wygasa. Stały link (np. YouTube) jest pewniejszy.',
        component: { type: 19, custom_id: 'file', min_values: 0, max_values: 1, required: false },
      },
    ],
  };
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
    answers.push({ label: 'Link do klipu', value: url.href });
  } else if (!file) {
    return { problem: 'Wklej link do klipu albo wgraj plik z klipem.' };
  }
  if (file) {
    const expires = linkExpiry(file.url);
    answers.push({ label: CLIP_FILE_LABEL, value: `${file.filename} (${megabytes(file.size)}) - link w wiadomości niżej${expires ? `, wygasa ${discordTimestamp(expires, 'R')}` : ''}` });
  }
  return { answers, file };
}

// Wgrany plik w tickecie: link z odliczaniem do wygaśnięcia (Discord pokazuje „za 23 godziny” i sam je odświeża).
async function postClipLink(bot, channelId, user, file) {
  const expires = linkExpiry(file.url);
  const when = expires
    ? `Link wygasa ${discordTimestamp(expires, 'R')} (${discordTimestamp(expires, 'f')}) - pobierz plik wcześniej:`
    : 'Link jest tymczasowy - pobierz plik od razu:';
  await bot.discord.post(`/channels/${channelId}/messages`, {
    content: `🎬 Klip od <@${user.id}>: **${escapeMarkdown(file.filename)}** (${megabytes(file.size)})\n${when} ${file.url}`,
    allowed_mentions: { parse: [] },
  });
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
    });
    if (file) await postClipLink(bot, channel.id, ix.user, file).catch((error) => console.warn(`[tickety] Link do pliku: ${error.message}`));
    // Plik jest tylko linkiem, który wygasa: osoba wie, że warto wkleić w tickecie stały link do klipu.
    const expires = file ? linkExpiry(file.url) : null;
    const note = file ? `\nPlik jest w tickecie jako link, który wygasa${expires ? ` ${discordTimestamp(expires, 'R')}` : ''} - jeśli możesz, wklej tam też stały link do klipu (np. YouTube, Medal).` : '';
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
      { name: a.label.slice(0, 256), value: a.value.slice(0, 1024) },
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
export async function createTicket(bot, { guildId, user, type, answers = [], rulesAccepted = false, channelName = null }) {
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
  ticket = await bot.store.updateTicket(ticket.id, { channelId: channel.id, ...(label ? { label } : {}) });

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
      await bot.discord.post(`/channels/${ticket.channelId}/messages`, {
        content: `<@${ticket.userId}> ${r.emoji} ${r.message} Oznaczył(a): <@${ix.user.id}>.`,
        allowed_mentions: { users: [ticket.userId] },
      });
      return `Oznaczono: ${r.emoji} ${r.label}. Kanał nazywa się teraz ${name}.`;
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
