-- Plano do agente de IA no orçamento: mensal, semestral ou anual (mesma tabela do site, da Julia e do app).
-- Nulo = orçamento antigo ou sem agente; nesses nada muda (nem o texto do contrato).
-- A fidelidade continua no próprio campo: mensal grava 0, então o padrão de 6 meses do gatilho não entra.
alter table public.orcamento add column if not exists plano text
  check (plano is null or plano in ('mensal', 'semestral', 'anual'));
comment on column public.orcamento.plano is 'Plano do agente de IA (mensal, semestral, anual); nulo = sem plano';
