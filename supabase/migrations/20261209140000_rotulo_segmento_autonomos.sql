-- Nome do segmento nas mensagens da Julia (09/12): os segmentos de autônomos (aut_*) apareciam com o id interno
-- (ex.: "aut_pintor"). O mapa id → nome sai de dentro do neo.montar_contexto e vai para public.rotulo_segmento,
-- que cobre todos os segmentos de packages/dominio/src/segmentos.ts. Segmento novo sem rótulo aqui vira texto
-- legível (sem "aut_" e com espaços), nunca o id cru.

create or replace function public.rotulo_segmento(p_segmento text) returns text
language sql immutable set search_path = '' as $$
  select case p_segmento
    -- Empresas
    when 'clinica_odontologica' then 'clínica odontológica' when 'clinica_medica' then 'clínica médica'
    when 'academia' then 'academia' when 'restaurante' then 'restaurante' when 'beleza' then 'salão/barbearia'
    when 'oficina_mecanica' then 'oficina mecânica' when 'construcao_civil' then 'construtora'
    when 'imobiliaria' then 'imobiliária' when 'contabilidade' then 'escritório de contabilidade'
    -- Lojistas
    when 'loja_celular' then 'loja de celular e assistência técnica' when 'loja_roupas' then 'loja de roupas'
    when 'otica' then 'ótica' when 'pet_shop' then 'pet shop' when 'loja_informatica' then 'loja de informática'
    when 'loja_moveis' then 'loja de móveis' when 'loja_cosmeticos' then 'loja de cosméticos e perfumaria'
    -- Autônomos
    when 'aut_ar_condicionado' then 'instalação e manutenção de ar-condicionado'
    when 'aut_eletricista' then 'serviços de eletricista' when 'aut_encanador' then 'serviços de encanador'
    when 'aut_pintor' then 'serviços de pintura' when 'aut_pedreiro' then 'obras e reformas'
    when 'aut_gesseiro' then 'gesso e drywall' when 'aut_marceneiro' then 'marcenaria e montagem de móveis'
    when 'aut_serralheiro' then 'serralheria' when 'aut_diarista' then 'serviços de limpeza'
    when 'aut_jardineiro' then 'jardinagem e paisagismo' when 'aut_dedetizacao' then 'dedetização'
    when 'aut_chaveiro' then 'chaveiro' when 'aut_eletrodomesticos' then 'conserto de eletrodomésticos'
    when 'aut_informatica' then 'assistência técnica de informática' when 'aut_fotografo' then 'fotografia e filmagem'
    when 'aut_personal' then 'personal trainer' when 'aut_costureira' then 'costura e ajustes de roupa'
    when 'aut_marmitas' then 'marmitas, bolos e doces sob encomenda' when 'aut_frete' then 'fretes e mudanças'
    when 'aut_mecanico_moto' then 'mecânica de motos' when 'aut_lava_jato' then 'lava-jato e estética automotiva'
    when 'aut_cuidador' then 'cuidadores de idosos'
    else replace(regexp_replace(p_segmento, '^aut_', ''), '_', ' ') end
$$;
revoke all on function public.rotulo_segmento(text) from public;
do $$ declare r text; begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on function public.rotulo_segmento(text) from %I', r);
    end if;
  end loop;
end $$;

-- Troca só o mapa de segmento do neo.montar_contexto pela função, sem reescrever o resto da função
-- (o corpo dela muda com frequência; esta migração não pode desfazer essas mudanças).
do $$
declare
  antes text := pg_get_functiondef('neo.montar_contexto(uuid)'::regprocedure);
  depois text;
begin
  depois := regexp_replace(antes, '''segmento'', case e\.segmento.*?else e\.segmento end',
                           '''segmento'', public.rotulo_segmento(e.segmento)');
  if depois = antes then
    if position('public.rotulo_segmento(e.segmento)' in antes) > 0 then return; end if;  -- já aplicada
    raise exception 'neo.montar_contexto: mapa de segmento não encontrado';
  end if;
  execute depois;
end $$;
