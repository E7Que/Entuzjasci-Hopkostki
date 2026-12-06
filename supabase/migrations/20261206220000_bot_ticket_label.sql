-- Nazwa ticketu z kanału (np. tkt-poz-0001 dla zgłoszeń eventów z klipami): pokazywana w powitaniu, opisie kanału,
-- logach i podsumowaniu zamknięcia zamiast numeru #0074. Puste = zwykły ticket z numerem.
alter table bot.tickets add column if not exists label text;
