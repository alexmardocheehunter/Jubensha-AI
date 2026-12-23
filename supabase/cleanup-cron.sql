-- Suppression quotidienne des comptes invités de plus de 30 jours (spec 14.2).
-- À exécuter une fois dans Supabase → SQL Editor. Les pseudos des parties sont conservés.
create extension if not exists pg_cron;
select cron.schedule(
  'cleanup-anonymous-users',
  '0 3 * * *',
  $$delete from auth.users where is_anonymous is true and created_at < now() - interval '30 days'$$
);
