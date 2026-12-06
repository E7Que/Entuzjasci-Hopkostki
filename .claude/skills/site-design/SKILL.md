---
name: site-design
description: House rules for the enho.pl website (landing page, ranking, events page, admin panel). Use whenever you build, restyle or write copy for anything in panel/public, so new work keeps the same look and never drifts into generic AI-made design.
---

# enho.pl design rules

The site belongs to the Discord server "Entuzjaści Hopkostki". All pages live in `panel/public`
(`index.html` landing, `ranking.html`, `event.html`, `panel.html` + `app.js` + `style.css`, `404.html`).
Copy is Polish. Read `.claude/skills/frontend-design/SKILL.md` for general craft and
`.claude/skills/humanizer/SKILL.md` before writing copy. These rules win where they disagree.

## Never do this (AI slop tells)

1. Tags and pills (rounded capsules around labels or statuses)
2. Excessive italics
3. Instrument Serif (or any trendy display serif)
4. Negative letter spacing on headings
5. Over-the-top detailed UI (badges on badges, chrome nobody needs)
6. Dividers everywhere (hairlines between every row or stat)
7. Many shades and opacities of one colour (accent at 10%, 20%, 30%...)
8. Containers drawn with borders (use surface colour and shadow instead)
9. Overly detailed diagrams
10. Verbose, redundant text
11. Code-style breadcrumbs (`home / ranking / ...`)
12. Section numbering (01, 02, 03) unless the content really is a sequence
13. Eyebrows (small label above a heading)
14. Dithering
15. ASCII images
16. Squircles (rounded-square icon tiles); avatars and the server icon are circles
17. Mono fonts outside real code (slash commands like `/rank` are code, numbers are not)
18. ALL CAPS subtitles and labels
19. Gradient backgrounds (also glows and colour washes behind sections)
20. Periods at the end of titles and buttons

Also banned here: emoji in the interface (use Phosphor icons from `icons.svg`, see the `icons` skill),
em dashes and en dashes (write a normal hyphen `-`), an arrow glued to link or button text,
meta strings joined with middle dots.

User content is the exception: event descriptions, nicknames and Discord messages are shown as written.

## Laws to design by

Aesthetic-usability effect, law of proximity, Von Restorff effect (one thing stands out per screen),
Zeigarnik effect (show unfinished progress), Tesler's law, law of Prägnanz, serial position effect,
progressive disclosure, law of common region, goal-gradient effect (progress bars that show how close
someone is), law of similarity, recognition over recall, Pareto principle, Occam's razor,
Parkinson's law, uniform connectedness, paradox of the active user, cognitive load,
default effect (sensible defaults), peak-end rule (end pages on a strong call to action).

## Practical tips

1. Left-align long text
2. Button text fills about half the button width (generous horizontal padding)
3. Body text stays regular weight (400)
4. Tint grays blue
5. Keep Delete far from Save
6. Tight line height on headlines (1.1 to 1.2)
7. Layer shadows (two or three stacked shadows, not one big blur)
8. Sentence case everywhere
9. Text on a coloured surface is a dark or light tint of that colour, not pure black or white
10. Align on the baseline
11. Labels above inputs, never placeholder-only fields
12. One hue per colour role
13. More padding on the sides than on top and bottom
14. Buttons say what they do ("Dołącz do serwera", not "Kliknij tutaj")
15. More space above a heading than below it
16. Mute colours in dark mode
17. Right-align numbers in tables and use tabular figures
18. Gap between small text lines equals the small text's height
19. Every empty state has a call to action
20. Landing page CTAs are bigger than normal buttons

## Tokens (keep every page on these)

Colours come from the banner's pixels (owner: "kolory z baneru", not navy, not purple): near-black with a
teal-green cast, the banner's neon cyan and sea green. Source of truth: `:root` in `panel/public/site.css`.

```css
--bg: #050b0b; --surface: #0b1716; --raised: #11221f; --raised-hover: #163029;
--text: #e4f4f2; --muted: #93b3ae; --faint: #7fa19b; --field-border: #56807a;
--accent: #28e9ea; --accent-hover: #6ff1f2; --on-accent: #032a2a; --accent-2: #2ccf98;
--gold / --silver / --bronze (podium), --ok / --warn / --danger (states)
```

Cards and sections are plain: solid `--surface` and the layered `--shadow` (owner rejected tinted gradient
panels as AI slop). Only the events page (`/event`) recolours itself with the selected event's colours
(`Motion.paint`). Type: Manrope (700 sections, 800 main heading) and Inter (400 text, 600 buttons), `latin-ext`.

## Backgrounds (one per page, all from React Bits, ported in `rb.js` + `rb-*.js` / `particles.js`)

- Landing: Particles (owner's "tło 1"), stronger than the file (more points and links, calm cursor, no field
  rotation so it does not drift sideways), with drifting glows.
- Ranking: the landing's Particles ("space", same colours) plus two dimmed LightPillars (owner's pick), one on
  each side of the content: left in `--accent` / `--glow-3` (cyan), right in `--accent-2` / `--glow-2`
  (greener), mirrored (`pillarRotation`, `twist`) and at a different `rotationSpeed` so they never move in step.
  Pillars move sideways through their `offset` prop (-0.7 / 0.7), never by moving the element (a shifted canvas
  left a green strip at the edge), and have no edge fade (`fade: 0`, owner found it ugly). They start under the
  banner, blend in `screen` mode and drift up slightly on scroll (`data-drift`) without leaving the screen.
  LightRays, Galaxy and GridScan were rejected.
- Events: the landing's Particles and glows in the selected event's colours (they read `--accent`, `--accent-2`
  and `--glow-*`, which `Motion.paint` sets, and refresh on `rb:theme`), plus an Aurora in shades of the event's
  main colour, at half opacity so text stays readable. The aurora fades in inside the banner's fading bottom
  (`--flow-in` mask, no hard top edge) and scrolls with the page. It sits in `.flow-clip` (clipped to the page height): the band is 130vh tall, and on a short page (no events) it used to stick out below the footer and add an empty strip without the Scanner. The whole page (background, cards, fields,
  accents) takes the event's hue. Owner may still swap the aurora.
- 404: LiquidChrome (owner's pick, "tło 2") in the banner's cyan, darker on the left behind the text. No Scanner
  band at the bottom (owner removed it there). The page fits one screen and does not scroll (owner's request):
  body is a full-height flex column, and a script locks scrolling (`html.no-scroll`, also no rubber-band bounce)
  whenever everything fits, at most minus the footer's bottom padding. On phones the footer keeps only Kontakt
  and the bottom row (the pages are buttons above). Short phones get a tighter layout (smaller secondary buttons,
  no column headings), the smallest (320 x 568) keep only the e-mail and the panel link (Discord is "Dołącz" in the
  top bar), landscape phones get tighter spacing, and only a screen still too low for the content falls back to
  scrolling. Any unknown address (e.g. `/oo`) is replaced with `.../404` (owner's
  request, `location.replace` in the head script, page hidden until it moves); `/event`, `/ranking`, `/panel`
  (any letter case, with `?`/`#` kept) still go to their `.html` pages.
- Bottom of the landing, ranking and events pages: Scanner waves (owner's "tło 4") in `var(--accent)` /
  `var(--accent-2)`, from above the last section down to the end of the page (`.page-scan`, `data-from`).
Do not stack full-page backgrounds beyond the combinations above (all were the owner's requests).
Backgrounds pinned to the screen (`.page-bg`, `.particles-bg`, `.glow`) use `top: 0; height: 100lvh`, never
`inset: 0`: on phones the hiding address bar otherwise uncovers a black strip at the bottom and the background
jumps when it resizes. Scroll-linked drift ignores height-only resizes for the same reason.

## Page frame

- Same top bar on every page (brand, Ranking, Eventy, Informacje, "Dołącz" button): floats 12 px from the top over
  the banner as dark blurred glass, no coloured fills or lines; the current page is brighter text with a filled
  accent icon (`*-fill` symbol in icons.svg). On phones "Informacje" reads "Info" (`.nav-long` / `.nav-short`),
  links get tighter padding under 375 px and drop their icons under 341 px so all three fit.
- Informacje (`informacje.html`, `/informacje`, `/info`): landing-style banner, then three tabs (O nas, Nasz GDPS,
  Regulamin) in the ranking's segmented-control style with a sliding `.ink`; each tab has its own hash (#o-nas,
  #gdps, #regulamin), the hash of an element inside a tab opens that tab and scrolls to it (the old #media lands
  on the films section), in-page links to a tab (`href="#gdps"`) switch it and scroll to the tabs, arrow keys and
  Home/End work, and without JS all panels show. O nas (default): intro (Hop Kostka is Geometry Dash, first steps
  on Discord, live member and online count), the landing tagline word light-up with a GD-style progress bar under
  it (scrubs to 98%, stays there, reaches 100% in `--ok` at "przejdziesz"; hidden without motion), channel
  categories as cards (channel names as `.ch`: brighter semibold text, no pill or tint). Each category has its
  own colour `--c` (icon; on hover the card lifts 4 px, its edge and channel names take the colour, the icon
  hops); set it as `.chan-grid > .chan-x`, a plain `.chan-x` loses to `.chan-grid > li`. The Geometry Dash card
  shows the owner's GD logo (`.gd-logo`, their line-art app icon redrawn as SVG with the cube as `.gd-cube`;
  hovering makes the cube jump and land turned 180°, like in the game; `.gd-logo.tiny` keeps 1.2 px lines at
  icon size, e.g. "Geometry Dash 2.2" in the GDPS server facts). Then films and socials centred: 3 vertical
  9:16 cards with the newest videos from our TikTok (@entuzjaci.hopkost), filled automatically from the
  `hopkostki-media` Edge Function (supabase/functions/hopkostki-media: reads the TikTok profile widget, newest
  by video number, checks each with oEmbed, returns link, cover URL, views and date; nothing is downloaded or
  played on our side). A card is the TikTok cover (loaded straight from TikTok, no-referrer) with a play
  circle, views and date, and the click opens TikTok; no player iframes (the owner wants links only). Empty
  slots and covers that fail to load show the GD logo (cube hopping in a loop in empty slots; TikTok cyan, GD
  lime, TikTok red) and link to the profile. A sideways snap row on phones. Discord, TikTok and
  YouTube ("Wkrótce", no button until the channel exists) cards are tinted in the brand colour, and on hover
  their logo moves (Discord nods, TikTok's cyan and red layers jitter, YouTube pulses). Both rows deal in from
  the centre like cards from a deck (GSAP, once). A Scanner background sits at the bottom like on the other
  pages. GDPS: a server card (address in one line on every width, copy button, server page button, short facts
  with icons), 4 steps with text next to a looping recording (the Discord GIFs as WebM and MP4 with a WebP
  poster, `img/gdps-krok-*`; plays and loads only on screen; the owner's layout: a ring in the top right corner
  counting down the seconds left (the ring empties), a round pause/play button in the bottom right; clicking the
  recording also pauses, and pressing on it and dragging sideways scrubs with mouse or finger (full width = the
  whole clip, a thin progress line shows while dragging, vertical finger moves still scroll the page via
  `touch-action: pan-y`, arrow keys on the button seek a second); reduced motion starts paused),
  the Geode button in Geode purple `#7560c4` with the white Geode logo
  (`img/geode-logo-white.png`), a help card with the Discord instructions button (nobody can write in that
  channel: questions go to #chat-gdps or a ticket). Rules: every rule is a card with its own Phosphor icon, then
  the penalty ladder and severity cards. Copy on this page follows the humanizer skill: no dash connectors or
  "=" inside sentences. Brand logos sit on the card itself, never in a tile.
- Landing FAQ "Co dają kolejne poziomy?": level roles as a coloured dot plus the name in the role colour from
  Discord (no pill, no tinted background); text kept at OKLCH lightness 0.72 or more so dark colours stay readable.
- Spacing tokens are 1, 2, 3, 4, 6, 8, 10, 12, 16, 20, 24 only: there is no `--sp-5` (use a fallback or 4/6).
- Ranking side panel (`.side`, from 980 px): sticky, but never cut off. Shorter than the window it sits 88 px
  from the top; taller (all six cards are) it scrolls with the ranking until its bottom shows, then stays 16 px
  above the bottom edge (`top: var(--side-top)`, the small script under the panel sets it to
  `min(88, window height - panel height - 16)` and updates on resize). A fixed `top: 88px` left up to ~900 px
  of the panel unreachable while scrolling the list.
  It moves with the scroll (motion.js, transform only): scrolling down hides it slower than the page (40% of the
  scrolled distance), a small scroll down does not hide it, 12 px of scrolling up glides it fully back (0.3 s), and
  a half-hidden bar finishes to the nearer end when scrolling stops. Only the top bar moves on every page
  (`data-nav-hidden-top` can still make a sticky part follow it, nothing uses it now). Keyboard focus inside it
  keeps it shown. The owner rejected the earlier narrowing capsule (layout transition, not smooth).
- Inner scroll areas (person panel, winners archive) must take the mouse wheel themselves: Lenis runs with
  `allowNestedScroll`, and the person panel also has `data-lenis-prevent` so the page under it never moves
  (its CSS has `overscroll-behavior: contain`). Without these Lenis scrolled the page and the panel stood still.
- Ranking person panel (profile): a plain site card. Top: the person's Discord banner, or their blurred avatar,
  fading into the card like page banners. Avatar without the Discord cut-out border; the Discord avatar frame is
  120% of the image, centred (same as in the list). No Nitro tag. Section headings with Phosphor icons like the side
  cards, numbers in the display font. On open: the card rises, sections come in one by one, numbers count up, the
  level ring fills and chart bars grow; the full profile load only adds new sections and continues a running count.
  Screen-reader tables go inside a `.sr-only` wrapper (a table with `.sr-only` keeps its height and stretches cards).
- Ranking filter bar: part of the page (scrolls with it, never sticky or floating; the owner disliked two floating
  bars). One layer: controls sit straight on the page, no panel behind them; all 44 px high, `--surface` with a
  1 px inner edge, 14 px radius; the selected period has a raised highlight that slides between tabs.
- Full-width banner (`img/banner.webp` 3840×2160 from the owner, `srcset` 960/1600/2400/3840). The owner can set
  the icon and a separate banner for the landing, ranking and events pages in the panel (Ustawienia → Wygląd
  strony, best 3840×2160 / icon 512×512); pages read them from `/public/site` in `motion.js`. On scroll the image
  moves slower than the page (parallax), zooms out slightly and darkens, on every page with a banner. It never shrinks into a box.
  Every banner fades into the page at the bottom (mask), without getting taller. Ranking and events banners are a
  flat strip (best 3840 × 1200) with the same scroll motion as the landing (owner asked for it back). Every banner then
  "breathes" (slow zoom, `.breathe`), added only after the banner is revealed: a CSS animation that starts under a
  GSAP curtain stays on Chrome's main thread and stutters (`Motion.recomposite` restarts such animations).
- The landing ends with a big centred invite (no banner behind it): avatars of the people who joined most recently
  (`/public/guild`; no names, no bots, no one hidden from the ranking; top members only as a fallback), a big
  title, the member and online count, the main button and "Zobacz ranking", over the bottom waves. The counts
  (under the hero button and in the invite) refresh every 30 s and count from the old number to the new one; a new
  face pops in on the right. Faces run oldest (left, underneath) to newest (right, on top).
- FAQ answers open and close with a height animation (`Motion.accordion`), native behaviour under reduced motion.
- Home and Informacje style (panel: Ustawienia → Wygląd strony → „Styl strony głównej i Informacji”,
  `site.homeStyle`): `default` or `winter`. Only these two pages take it (ranking, events and 404 keep theirs):
  motion.js sets `html[data-style="winter"]` from `/public/site`, and a head script in index.html and
  informacje.html applies the remembered style before the first paint. Winter = tokens from the
  winter banner and icon (navy `#060b1a` page, ice blue `#7cc8ff` accent, periwinkle `#a3b5ff`, snow-white text;
  contrast checked: text 17.5:1, faint 7.2:1, button label 10.2:1) in site.css, falling snow (snow.js, canvas
  over content and under the nav, no snow with reduced motion), snow caps on primary buttons (like the snow on
  the logo letters), a light ice glow on the hero and end titles. Particles, glows and Scanner follow the tokens
  through `var(--…)`; after a live switch motion.js re-fires `rb:theme` once the color transition ends.
- `motion.js` gives every public page the same motion: title words rise on load, section headings rise and
  sections slide up once, numbers count up (whole numbers, fixed width), the card under the cursor gets a light
  and tilts slightly, main buttons have a moving star border, a glare and a slight magnet pull, clicks spark.
  Call `Motion.init({...})` on a new page. Everything is visible without JS and static under reduced motion.
- Footer (same markup on every public page): brand with a one-line description of the server; "Strony" with all
  four main pages (Strona główna, Ranking poziomów, Eventy serwera, Informacje), the current one marked
  `aria-current="page"`; "Kontakt" with support@enho.pl and the Discord invite. The address itself copies on
  click, with no separate "Kopiuj" button (owner's request): hover or keyboard focus shows a tooltip "Kliknij, aby
  skopiować" above it, a click or tap copies (`data-copy-text`, motion.js: clipboard, fallback copy, else selects
  the address) and the tooltip says "Skopiowano" for 2 s, announced via `[data-copy-status]`. Copying on hover
  alone is impossible (browsers allow clipboard writes only after a click); bottom row "© <year> Entuzjaści Hopkostki" (year filled in by
  motion.js) and "Panel moderacji". Three columns, two at 760 px (description full width), one at 420 px with
  the pages in two columns. No background of its own: the page's Scanner shows through, and a dark text halo
  keeps the text legible over its bright lines. `data-copy` (a selector) is the GDPS address button on
  Informacje, do not reuse it for plain text.
- Icons are referenced as `icons.svg?v=dev#name` everywhere (HTML and JS strings, also app.js): publishing
  swaps `dev` for the commit, so a browser never keeps an old sprite without newly added icons (that showed
  up as an empty "O nas" tab icon and an empty pause button).
- Coloured buttons that set their own hover background also set their hover text colour: the general
  `.btn:hover` turns text light, which made the white TikTok button unreadable on hover.

- Panel charts (tab Statystyki, `app.js` section „Statystyki”) are hand-written inline SVG following the
  `dataviz` skill: one axis per chart (joins up and leaves down from one baseline share a scale; member count
  and activity are separate charts), bars at most 24px wide with a 4px rounded data end, 2px lines, hairline
  solid grid, labels only on the peak values, a tooltip on hover and on arrow keys, and every value also in the
  table under the charts. Colours are validated with the dataviz palette script against the card surface
  `#0b1716`: joins `#1ba9b5`, leaves `#e76624`, members and activity `#9887ef` (`--viz-*` in `style.css`).
  Do not reuse status green/red for series; they only mark a good or bad change in the KPI tiles.

## Copy

- Plain Polish, short sentences, sentence case, no full stop in titles or buttons.
- Polish quotes „…”, hyphen `-` for dashes, numbers with a space as thousands separator.
- Say what happens: "Zaloguj się przez Discord", "Zapisz się na event", "Dołącz do serwera".
- Empty states tell people what to do next and give them the button to do it.

## Skills to run on UI work

`meng-no-ai-design-slop` (quality gate), `jakub-better-ui`, `jakub-better-typography`,
`vercel-web-design-guidelines`, `elaya-landing-page-design` (public pages), `taste-tastemaker`
(style lock in `.tastemaker/style-lock.md`, scanners in its `scripts/`), `humanizer` for copy.
The owner's rules above win wherever a skill disagrees (no negative tracking, no gradient text,
no em or en dashes).

## Before you finish

Grep your diff for `—`, `–`, emoji, `text-transform: uppercase`, `letter-spacing: -`,
`linear-gradient` / `radial-gradient` on backgrounds and `border:` on containers.
Check the page at 390 px and 1280 px wide.
