-- Statystyki serwera (zakładka „Statystyki” w panelu): wejścia i wyjścia z serwera, liczba osób w czasie
-- i historia wejść i wyjść z wyszukiwarką.
-- Nowe zdarzenia bot zapisuje na bieżąco (GUILD_MEMBER_ADD/REMOVE). Starsze uzupełnia sam, raz, po kawałku
-- w cronie (stats.js): z logów wejść i wyjść na Discordzie, z wiadomości systemowych o dołączeniu, z wejść
-- z zaproszeń (bot.invite_joins) i z dat dołączenia osób, które są na serwerze.
-- source: live (gateway) | log (embed logu) | system (wiadomość systemowa Discorda) | invite | member.
-- member_count: liczba osób po wejściu, gdy log ją podał (stopka „Członków: N”).
create table if not exists bot.member_events (
  id bigint generated always as identity primary key,
  user_id text not null,
  kind text not null check (kind in ('join', 'leave')),
  at timestamptz not null,
  source text not null,
  username text,
  display_name text,
  avatar text,
  is_bot boolean not null default false,
  inviter_id text,
  invite_code text,
  member_count int
);
create index if not exists member_events_at_idx on bot.member_events (at desc, id desc);
create index if not exists member_events_user_idx on bot.member_events (user_id, at desc);

-- Liczba osób na serwerze i najwięcej osób online danego dnia (doba według czasu polskiego). Zapisuje cron.
create table if not exists bot.guild_daily (
  day date primary key,
  members int,
  online_max int,
  updated_at timestamptz not null default now()
);

revoke all on bot.member_events, bot.guild_daily from anon, authenticated;
