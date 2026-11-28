// Linki do 3 najnowszych filmów z profilu TikTok @entuzjaci.hopkost dla strony enho.pl/informacje (karty
// w zakładce O nas). Nic nie jest pobierane ani trzymane u nas: funkcja sprawdza na TikToku, które filmy są
// najnowsze, i oddaje link, adres okładki, liczbę wyświetleń i datę. Okładkę strona bierze prosto z TikToka,
// a klik w kartę prowadzi na TikToka. TikTok nie ma publicznej listy filmów bez logowania, więc funkcja
// próbuje kolejnych źródeł: widżet profilu (embed, ma też okładki i wyświetlenia), strona profilu i zapasowo
// tikwm.com. Numery filmów rosną z czasem (górne 32 bity to czas wrzucenia), więc sortowanie malejąco daje
// najnowsze, a przypięty film nie wskakuje na początek. Każdy film sprawdza oEmbed TikToka (usunięty albo
// prywatny odpada). Wynik trzymany 30 minut, pusty 5 minut. ?debug=1 pokazuje, co dało każde źródło.
// Wdrożenie: supabase functions deploy hopkostki-media --no-verify-jwt.

const USER = 'entuzjaci.hopkost';
const LIMIT = 3;
const TTL = 30 * 60_000;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const BS = String.fromCharCode(92);

type Meta = { thumb?: string; views?: string };
type Video = { url: string; id: string; thumb: string; views: string; at: string };
type Found = { videos: Video[]; via: string };
type Source = { ids: string[]; meta: Record<string, Meta>; note: string };
let cache: { at: number; found: Found } | null = null;

async function get(url: string, accept = 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8') {
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: accept, 'Accept-Language': 'pl-PL,pl;q=0.9,en;q=0.8' } });
  const body = await res.text();
  return { status: res.status, body };
}

// Numery filmów tego konta z tekstu strony: linki /@konto/video/NUMER (też z ukośnikami zapisanymi ze znakiem
// ucieczki w danych strony) i pola z numerem filmu.
function idsIn(text: string) {
  const out = new Set<string>();
  const user = USER.split('.').join('[.]');
  const slash = `(?:/|[${BS}${BS}]/|[${BS}${BS}]u002[Ff])`;
  for (const m of text.matchAll(new RegExp(`@${user}${slash}video${slash}([0-9]{15,21})`, 'gi'))) out.add(m[1]);
  for (const m of text.matchAll(/"(?:aweme_id|video_id|itemId|item_id)" *: *"?([0-9]{15,21})/g)) out.add(m[1]);
  return [...out];
}

// Widżet profilu: przy linku do każdego filmu jest <video poster="okładka"> i licznik wyświetleń.
function metaIn(html: string, ids: string[]) {
  const meta: Record<string, Meta> = {};
  for (const id of ids) {
    const at = html.indexOf(`/video/${id}?`);
    if (at < 0) continue;
    const part = html.slice(at, at + 8000);
    const poster = /poster="(https:[^"]+)"/.exec(part)?.[1]?.replaceAll('&amp;', '&');
    const views = /common-Video-Count"[^>]*>([^<]{1,12})</.exec(part)?.[1]?.trim();
    meta[id] = { thumb: poster && /^https:[/][/][a-z0-9.-]+[.]tiktokcdn/.test(poster) ? poster : '', views: views ?? '' };
  }
  return meta;
}

const newest = (ids: string[]) => [...new Set(ids)].sort((a, b) => (BigInt(b) > BigInt(a) ? 1 : BigInt(b) < BigInt(a) ? -1 : 0));
const postedAt = (id: string) => new Date(Number(BigInt(id) >> 32n) * 1000).toISOString();

const SOURCES: [string, () => Promise<Source>][] = [
  ['widżet', async () => {
    const r = await get(`https://www.tiktok.com/embed/@${USER}`);
    const ids = idsIn(r.body);
    return { ids, meta: metaIn(r.body, ids), note: `HTTP ${r.status}, ${r.body.length} B` };
  }],
  ['profil', async () => {
    const r = await get(`https://www.tiktok.com/@${USER}`);
    return { ids: idsIn(r.body), meta: {}, note: `HTTP ${r.status}, ${r.body.length} B` };
  }],
  ['tikwm', async () => {
    const r = await get(`https://www.tikwm.com/api/user/posts?unique_id=${encodeURIComponent(USER)}&count=12&cursor=0`, 'application/json');
    let ids: string[] = [];
    try {
      ids = (JSON.parse(r.body)?.data?.videos ?? []).map((v: any) => String(v.video_id ?? v.aweme_id ?? '')).filter((id: string) => /^[0-9]{15,21}$/.test(id));
    } catch { /* nie JSON */ }
    return { ids, meta: {}, note: `HTTP ${r.status}, ${r.body.length} B` };
  }],
];

// oEmbed tylko sprawdza, czy film jest publiczny (dla usuniętego albo prywatnego TikTok zwraca błąd).
async function exists(url: string) {
  try {
    const res = await fetch(`https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`, { headers: { 'User-Agent': UA } });
    await res.body?.cancel();
    return res.ok;
  } catch {
    return false;
  }
}

async function videosFrom({ ids, meta }: Source) {
  const videos: Video[] = [];
  for (const id of newest(ids)) {
    const url = `https://www.tiktok.com/@${USER}/video/${id}`;
    if (!(await exists(url))) continue;
    videos.push({ url, id, thumb: meta[id]?.thumb ?? '', views: meta[id]?.views ?? '', at: postedAt(id) });
    if (videos.length === LIMIT) break;
  }
  return videos;
}

async function latest(): Promise<Found> {
  for (const [name, run] of SOURCES) {
    try {
      const source = await run();
      if (!source.ids.length) continue;
      const videos = await videosFrom(source);
      if (videos.length) return { videos, via: name };
    } catch (error) {
      console.warn(`[media] ${name}: ${(error as Error).message}`);
    }
  }
  return { videos: [], via: '' };
}

async function debug() {
  const out: Record<string, unknown> = {};
  for (const [name, run] of SOURCES) {
    try {
      const { ids, meta, note } = await run();
      out[name] = { note, ids: newest(ids).slice(0, 8), covers: Object.values(meta).filter((m) => m.thumb).length };
    } catch (error) {
      out[name] = { error: (error as Error).message };
    }
  }
  return out;
}

const headers = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Cache-Control': 'public, max-age=600',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: { ...headers, 'Access-Control-Allow-Methods': 'GET', 'Access-Control-Allow-Headers': '*' } });
  }
  if (new URL(req.url).searchParams.get('debug') === '1') return new Response(JSON.stringify(await debug()), { headers });
  const ttl = cache?.found.videos.length ? TTL : 5 * 60_000;
  if (!cache || Date.now() - cache.at > ttl) {
    try {
      cache = { at: Date.now(), found: await latest() };
    } catch (error) {
      console.error(`[media] ${(error as Error).message}`);
      if (!cache) return new Response(JSON.stringify({ videos: [], via: '' }), { headers });
    }
  }
  return new Response(JSON.stringify(cache.found), { headers });
});
