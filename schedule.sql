create extension if not exists pg_cron;
select cron.schedule('tfc-release','* * * * *','select public.release_due()');
