-- Desliga o aviso diário das 8h (prazo e atraso). Para religar, troque false por true.
select cron.alter_job(job_id := (select jobid from cron.job where jobname = 'avisos-prazo'), active := false);
