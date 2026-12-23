-- Fidelidade padrão de 6 meses nos orçamentos novos que têm o agente de IA (regra de 22/12/2026,
-- a mesma do site e da Julia). Só preenche quando o campo vem vazio: 0 (sem fidelidade) ou outro
-- valor informado é respeitado, e edições posteriores não são tocadas.
create or replace function public.orcamento_fidelidade_padrao() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.fidelidade_meses is null and exists (
    select 1 from jsonb_array_elements(new.itens) i where i->>'chave' = 'agente_ia_simples'
  ) then
    new.fidelidade_meses := 6;
  end if;
  return new;
end $$;

revoke all on function public.orcamento_fidelidade_padrao() from public;

drop trigger if exists orcamento_fidelidade_padrao on public.orcamento;
create trigger orcamento_fidelidade_padrao before insert on public.orcamento
  for each row when (jsonb_typeof(new.itens) = 'array') execute function public.orcamento_fidelidade_padrao();
