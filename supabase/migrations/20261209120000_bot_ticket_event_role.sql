-- Zgłoszenia eventów z klipami: z którego eventu jest ticket (event_id - rola po akceptacji ustawiona przy evencie)
-- i jaką rolę bot dał autorowi przy akceptacji (granted_role_id - zabiera ją, gdy obsługa zmieni ocenę).
alter table bot.tickets add column if not exists event_id text;
alter table bot.tickets add column if not exists granted_role_id text;
