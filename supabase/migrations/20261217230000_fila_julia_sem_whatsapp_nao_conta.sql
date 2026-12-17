-- Fila da Julia (17/12): o limite diário (neo.config.fila_auto_diaria) contava também as empresas que voltaram
-- para "A revisar" porque o celular não tem WhatsApp. Em 17/12, 6 das 10 vagas do dia foram gastas assim e só
-- 4 empresas foram abordadas. Agora quem saiu da fila por "número sem WhatsApp" não conta no limite, e a fila
-- se reabastece no mesmo dia. Parte da definição viva (rodízio por ramo e preferência pela oferta de automação).

create or replace function neo.promover_para_fila()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_local timestamp := now() at time zone 'America/Sao_Paulo';
  v_limite int := coalesce(nullif(neo._cfg('fila_auto_diaria'), '')::int, 10);
  v_feitas int;
  v_n int;
begin
  if v_limite <= 0 then return 0; end if;
  if coalesce(neo._cfg('modo_teste'), 'true') = 'true' then return 0; end if;
  perform pg_advisory_xact_lock(hashtext('neo.promover_para_fila'));

  -- entradas automáticas de hoje, menos as que voltaram porque o número não tem WhatsApp
  select count(*) into v_feitas from public.oportunidade_etapa h
   where h.para = 'aprovada_para_contato' and h.por = 'neo_auto'
     and (h.em at time zone 'America/Sao_Paulo')::date = v_local::date
     and not (exists (select 1 from neo.envio x where x.oportunidade_id = h.oportunidade_id and not x.teste
                       and x.erro = 'número sem WhatsApp' and x.reservado_em >= h.em)
              and not exists (select 1 from neo.envio x where x.oportunidade_id = h.oportunidade_id and not x.teste
                               and x.status in ('reservado', 'enviado') and x.reservado_em >= h.em));
  if v_feitas >= v_limite then return 0; end if;

  with candidatas as (
    select distinct on (o.empresa_id) o.id, (public.oferta_da_oportunidade(o.id)->>'produto' <> 'site') as auto, o.lead_score, o.prioridade, o.criado_em,
           coalesce(e.segmento, 'outro') as seg
      from public.oportunidade o
      join public.empresa e on e.id = o.empresa_id
     where o.status in ('nova', 'revisada')
       and o.neo_pausado_em is null
       and public.oferta_da_oportunidade(o.id) is not null
       and exists (select 1 from neo._whatsapp(o.empresa_id))
       and not neo._bloqueada(o.empresa_id)
       and not exists (select 1 from public.oportunidade o2
                        where o2.empresa_id = o.empresa_id and o2.id <> o.id
                          and o2.status in ('aprovada_para_contato', 'abordada', 'respondeu', 'reuniao', 'proposta', 'ganha'))
       and not exists (select 1 from public.oportunidade_etapa h where h.oportunidade_id = o.id and h.de = 'aprovada_para_contato')
       and not exists (select 1 from neo.envio x join public.oportunidade o3 on o3.id = x.oportunidade_id
                        where o3.empresa_id = o.empresa_id and x.tipo = 'primeira' and not x.teste
                          and x.status in ('reservado', 'enviado'))
     order by o.empresa_id, o.lead_score desc nulls last, o.criado_em
  ),
  -- rodízio por ramo: quantas abordagens cada ramo já recebeu nos últimos 7 dias (o que recebeu menos vem primeiro)
  uso as (
    select coalesce(e.segmento, 'outro') as seg, count(*) as n
      from neo.envio x join public.oportunidade o on o.id = x.oportunidade_id
      join public.empresa e on e.id = o.empresa_id
     where x.tipo = 'primeira' and not x.teste and x.status in ('reservado', 'enviado')
       and x.reservado_em > now() - interval '7 days'
     group by 1
  ),
  ordenadas as (
    select c.*, coalesce(u.n, 0) as uso_ramo,
           row_number() over (partition by c.seg order by c.auto desc, c.lead_score desc nulls last,
                                       case c.prioridade when 'alta' then 0 when 'media' then 1 else 2 end,
                                       c.criado_em) as vez
      from candidatas c left join uso u on u.seg = c.seg
  ),
  escolhidas as (
    -- um de cada ramo por vez (o melhor lead de cada ramo), depois o segundo de cada ramo, e assim por diante
    select o.id from ordenadas o
     order by o.vez, o.uso_ramo, o.lead_score desc nulls last, o.criado_em
     limit v_limite - v_feitas
  )
  update public.oportunidade o set status = 'aprovada_para_contato', responsavel = 'neo_auto'
    from escolhidas e where o.id = e.id;
  get diagnostics v_n = row_count;
  return v_n;
end $function$;

revoke all on function neo.promover_para_fila() from public;
