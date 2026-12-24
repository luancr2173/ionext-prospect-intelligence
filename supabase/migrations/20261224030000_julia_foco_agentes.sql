-- 24/12/2026: a Julia prospecta SEMPRE com agente de IA, qualquer que seja a presença digital da empresa.
-- Site e landing page continuam à venda, mas só entram na conversa quando o cliente pedir ou perguntar.
-- Quem já recebeu a oferta de site antes desta mudança continua com ela (a oferta não muda no meio da conversa).
-- As duas funções partem da definição que estava no banco vivo.

create or replace function public.oferta_da_oportunidade(p_oportunidade_id uuid)
 returns jsonb
 language sql
 stable security definer
 set search_path to ''
as $function$
  with base as (
    select o.id, coalesce(e.segmento, '') as seg, p.classificacao as cls,
           public.modelo_do_ramo(e.id) is not null as tem_modelo
      from public.oportunidade o join public.empresa e on e.id = o.empresa_id
      left join public.presenca_digital p on p.empresa_id = e.id
     where o.id = p_oportunidade_id
  ), g as (
    select *, case
      when seg in ('clinica_odontologica', 'clinica_medica', 'beleza', 'pet_shop', 'otica', 'academia', 'oficina_mecanica') then 'agenda'
      when seg in ('imobiliaria', 'construcao_civil', 'contabilidade') then 'consultivo'
      when seg like 'aut\_%' then 'autonomo'
      else 'varejo' end as grupo,
      -- só fica no site quem já ouviu a oferta de site antes de 24/12/2026
      case when (cls = 'SEM_SITE' or cls is null) and (
             exists (select 1 from neo.envio x
                      where x.oportunidade_id = base.id and x.status = 'enviado' and not x.teste
                        and x.enviado_em < '2026-12-24 03:00:00+00'
                        and (x.tipo = 'followup' or x.mensagem ~* '\msites?\M|https?://'))
             or exists (select 1 from public.interacao i
                         where i.oportunidade_id = base.id and i.direcao = 'saida'
                           and i.registrado_em < '2026-12-24 03:00:00+00'
                           and i.resumo ~* '\msites?\M|https?://'))
           then 'site' else 'agente' end as principal
      from base
  ), x as (
    select *, case when grupo = 'agenda' then 'agendamento' else 'atendimento' end as agente_produto,
           case when grupo = 'agenda' then 'agente de IA no WhatsApp que atende e agenda'
                when grupo = 'consultivo' then 'agente de IA no WhatsApp que atende e qualifica os interessados'
                when grupo = 'autonomo' then 'agente de IA no WhatsApp que atende e organiza os pedidos de orçamento'
                else 'agente de IA no WhatsApp que atende os clientes' end as agente_nome
      from g
  )
  select jsonb_build_object(
    'produto', case when principal = 'site' then 'site' else agente_produto end,
    'nome', case when principal = 'site' then 'site profissional' else agente_nome end,
    'porque', case
      when principal = 'site' then 'A conversa com esta empresa já começou com a oferta de site: a Julia continua nela.'
      when cls = 'SOMENTE_REDES' then 'A empresa já vende pelas redes e pelo WhatsApp: responder rápido e a qualquer hora pesa mais que um site agora.'
      when cls in ('SITE_EXISTENTE', 'PRESENCA_FRACA') then 'A empresa já tem site e os clientes chegam pelo WhatsApp: o próximo passo é atender e converter quem chama. Não comente o site.'
      else 'A empresa atende pelo WhatsApp: responder na hora e a qualquer hora é o ganho mais direto.' end,
    'ganhos', case
      when principal = 'site' then null
      when seg in ('clinica_odontologica', 'clinica_medica') then jsonb_build_array(
        'responde o paciente na hora, inclusive à noite e no fim de semana',
        'marca a consulta direto na agenda e manda lembrete antes, para reduzir faltas',
        'passa para a recepção só o que precisa de uma pessoa')
      when seg in ('beleza', 'pet_shop') then jsonb_build_array(
        'responde na hora, inclusive fora do horário',
        'marca o horário direto na agenda e lembra o cliente na véspera',
        'deixa a equipe livre para atender quem está no balcão')
      when seg in ('otica', 'academia', 'oficina_mecanica') then jsonb_build_array(
        'responde na hora as dúvidas mais comuns (preço, horário, serviços)',
        'marca o horário (exame, aula experimental ou avaliação) direto na agenda',
        'avisa a equipe quando o cliente está pronto para fechar')
      when seg = 'restaurante' then jsonb_build_array(
        'responde na hora cardápio, horário e entrega',
        'anota pedidos e reservas pelo WhatsApp',
        'deixa a equipe livre na hora do movimento')
      when grupo = 'consultivo' then jsonb_build_array(
        'responde o interessado na hora, a qualquer hora',
        'faz as perguntas certas e separa quem está pronto para conversar',
        'passa para a equipe só os contatos quentes, com o resumo da conversa')
      when grupo = 'autonomo' then jsonb_build_array(
        'responde na hora quem pede orçamento, mesmo quando vocês estão no meio de um serviço',
        'pergunta o que o cliente precisa e o bairro, e entrega o pedido já organizado',
        'tira as dúvidas mais comuns à noite e no fim de semana')
      else jsonb_build_array(
        'responde na hora preço, disponibilidade e horário, até fora do expediente',
        'tira as dúvidas mais comuns com as informações da loja',
        'avisa o vendedor quando o cliente está pronto para comprar') end,
    'demonstracao', case when principal = 'agente' then
      'Esta conversa já é feita por uma IA (a Julia). Quando o cliente mostrar interesse, ofereça mostrar ali mesmo: ele manda uma pergunta como se fosse um cliente da empresa e você responde como o assistente da empresa responderia.' end,
    'complementar', case
      when principal = 'site' then jsonb_build_object('produto', agente_produto, 'nome', agente_nome)
      when cls in ('SITE_EXISTENTE', 'PRESENCA_FRACA') then jsonb_build_object('produto', 'acompanhamento', 'nome', 'acompanhamento automático (follow-up e reativação de clientes que sumiram)')
      else jsonb_build_object('produto', 'site', 'nome', 'site profissional ou landing page') end)
  from x
$function$;

create or replace function neo.montar_contexto(p_oportunidade_id uuid)
 returns jsonb
 language sql
 stable security definer
 set search_path to ''
as $function$
  select jsonb_build_object(
    'empresa', jsonb_build_object(
      'nome', nullif(btrim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(coalesce(e.nome_fantasia, ''), '^\s*[0-9][0-9.\-/]*\s+', ''), '\s+[0-9][0-9.\-/]{10,}\s*$', ''), '[\s,\-–]+ME\.?\s*$', ''), '[\s,\-–]+(ltda|eireli|epp|s/a|s/s|s\.a\.?)\.?\s*$', '', 'i'), '[\s,\-–]+(ltda|eireli|epp|s/a|s/s|s\.a\.?)\.?\s*$', '', 'i')), ''),
      -- nome sem sufixo jurídico (Ltda, ME, EIRELI, EPP, S/A): soa menos robótico na mensagem
      -- MEI: nome fantasia = "CNPJ + nome da pessoa"; a Julia não deve usar esse nome na mensagem
      'nome_e_de_pessoa', coalesce(e.nome_fantasia, '') ~ '^\s*[0-9]{2}\.?[0-9]{3}\.?[0-9]{3}' or coalesce(e.nome_fantasia, '') ~ '\s[0-9]{3}\.?[0-9]{3}\.?[0-9]{3}-?[0-9]{2}\s*$',
      'segmento', public.rotulo_segmento(e.segmento),
      'bairro', e.bairro, 'cidade', e.cidade,
      'anos_de_operacao', case when e.data_abertura is not null
        then extract(year from age(now(), e.data_abertura))::int end),
    'diagnostico', jsonb_build_object(
      'presenca', p.classificacao,
      'resumo', case p.classificacao
        when 'SEM_SITE' then 'Não encontramos site próprio da empresa.'
        when 'SOMENTE_REDES' then 'A empresa atende pelas redes sociais e não encontramos site próprio.'
        when 'PRESENCA_FRACA' then 'A empresa tem domínio/site, mas ele não está funcionando bem.'
        when 'SITE_EXISTENTE' then case when o.tipo in ('B', 'C')
          then 'A empresa tem site próprio, e a análise encontrou pontos que podem melhorar.'
          else 'A empresa tem site próprio, que está funcionando bem.' end
        else 'Presença digital a confirmar.' end,
      'site', p.url_site,
      'redes', coalesce((select jsonb_agg(c.valor order by c.tipo) from public.contato c
                          where c.empresa_id = e.id and c.tipo in ('instagram', 'facebook', 'linkedin')), '[]'::jsonb),
      'avaliacoes', (select jsonb_build_object('quantidade', ev.payload->'quantidade', 'nota', ev.payload->'nota')
                       from public.evidencia ev where ev.empresa_id = e.id and ev.fonte = 'manual'
                        and ev.payload->>'tipo' = 'avaliacoes' order by ev.coletado_em desc limit 1),
      -- empresa com site (B/C/D): o que a auditoria achou
      'auditoria', (select jsonb_build_object(
                      'ponto_positivo', (select pp->>'detalhe' from jsonb_array_elements(a.pontos_positivos) pp limit 1),
                      'melhorias', coalesce((select jsonb_agg(ac->>'titulo') from (
                                     select ac from jsonb_array_elements(a.achados) ac
                                      where ac->>'gravidade' in ('grave', 'moderado')
                                      order by (ac->>'gravidade' = 'grave') desc limit 2) x), '[]'::jsonb),
                      'sem_atendimento_automatico', exists (select 1 from jsonb_array_elements(a.achados) ac
                                                             where ac->>'codigo' = 'sem_atendimento_automatico'))
                      from public.auditoria a where a.empresa_id = e.id order by a.executada_em desc limit 1)),
    'oportunidade', jsonb_build_object(
      'tipo', o.tipo,
      'objetivo', 'apresentar ' || (public.oferta_da_oportunidade(o.id)->>'nome'),
      'lead_score', o.lead_score),
    -- Foco: UMA oferta principal; a complementar só se o cliente mostrar interesse.
    'oferta', public.oferta_da_oportunidade(o.id),
    'servicos_depois_do_diagnostico', jsonb_build_array('acompanhamento automático (follow-up e reativação)', 'dashboards'),
    -- O que a IONEXT faz (texto fixo, aprovado pela IONEXT) e ganhos típicos do segmento.
    -- São descrições do serviço, não números nem resultados: a Julia não pode transformá-los em promessa.
    -- modelo do ramo: só quando a oferta é o site (quem já estava nela)
    'modelo', case when public.oferta_da_oportunidade(o.id)->>'produto' = 'site' then public.modelo_do_ramo(e.id) end,
    -- portfólio: só entra no contexto quando o link estiver no ar (neo.config.portfolio_url)
    'portfolio', case when coalesce(neo._cfg('portfolio_url'), '') <> '' then jsonb_build_object(
      'url', neo._cfg('portfolio_url'),
      'o_que_e', 'Sites-modelo de demonstração criados pela IONEXT para vários ramos (clínicas odontológicas, restaurantes, hamburgueria, pizzaria, barbearias, salão de beleza, lojas e assistência de celular, agropecuárias), sem marca real.',
      'quando_enviar', 'Só quando o cliente pedir para ver exemplos de site ou landing page.',
      'como_apresentar', 'Diga que são modelos de demonstração. Nunca diga ou dê a entender que são clientes da IONEXT.') end,
    'sobre_ionext', 'A IONEXT cria agentes de IA que atendem os clientes da empresa pelo WhatsApp: respondem dúvidas, marcam horários e passam para a equipe o que precisa de uma pessoa. Também cria sites profissionais e landing pages.',
    'beneficios_segmento', case e.segmento
      when 'clinica_odontologica' then jsonb_build_array(
        'ser encontrada no Google por quem procura dentista na região',
        'mostrar tratamentos, equipe, convênios e localização em um só lugar',
        'botão para o paciente chamar a clínica no WhatsApp direto do site',
        'passar mais confiança para quem ainda não conhece a clínica')
      when 'clinica_medica' then jsonb_build_array(
        'ser encontrada no Google por quem procura a especialidade na região',
        'mostrar especialidades, médicos, convênios e localização',
        'botão para o paciente chamar a clínica no WhatsApp direto do site')
      when 'academia' then jsonb_build_array(
        'mostrar planos, modalidades e horários',
        'receber pedidos de aula experimental pelo site e pelo WhatsApp')
      when 'restaurante' then jsonb_build_array(
        'cardápio e horários sempre atualizados num site próprio',
        'botão para pedidos e reservas pelo WhatsApp')
      when 'beleza' then jsonb_build_array(
        'mostrar serviços e trabalhos realizados',
        'botão para agendar pelo WhatsApp direto do site')
      when 'loja_celular' then jsonb_build_array(
        'ser encontrada no Google por quem procura celular, acessórios ou conserto na região',
        'mostrar aparelhos, acessórios e serviços de assistência técnica num só lugar',
        'botão para o cliente pedir orçamento de conserto ou perguntar por um aparelho no WhatsApp')
      when 'loja_informatica' then jsonb_build_array(
        'ser encontrada no Google por quem procura informática ou conserto de computador na região',
        'mostrar produtos e serviços num só lugar',
        'botão para o cliente pedir orçamento pelo WhatsApp direto do site')
      when 'loja_roupas' then jsonb_build_array(
        'vitrine das peças e novidades num site próprio, além do Instagram',
        'botão para o cliente perguntar tamanho e disponibilidade pelo WhatsApp',
        'ser encontrada no Google por quem procura a loja na região')
      when 'otica' then jsonb_build_array(
        'ser encontrada no Google por quem procura ótica na região',
        'mostrar armações, lentes, marcas e se faz exame de vista',
        'botão para o cliente pedir orçamento da receita pelo WhatsApp')
      when 'pet_shop' then jsonb_build_array(
        'ser encontrado no Google por quem procura pet shop na região',
        'mostrar serviços (banho e tosa, por exemplo) e produtos',
        'botão para agendar ou pedir pelo WhatsApp direto do site')
      when 'loja_moveis' then jsonb_build_array(
        'mostrar os móveis e ambientes num catálogo bonito no site',
        'botão para o cliente pedir orçamento pelo WhatsApp',
        'ser encontrada no Google por quem procura móveis na região')
      when 'loja_cosmeticos' then jsonb_build_array(
        'mostrar marcas e produtos num catálogo no site',
        'botão para o cliente consultar um produto pelo WhatsApp',
        'ser encontrada no Google por quem procura a loja na região')
      else jsonb_build_array(
        'ser encontrada no Google por quem procura o serviço na região',
        'mostrar serviços e formas de contato num site próprio',
        'botão para chamar no WhatsApp direto do site') end,
    'regras', jsonb_build_array(
      'Você é a Julia, da IONEXT, e é uma IA: nunca diga ou dê a entender que é uma pessoa; se perguntarem, confirme com naturalidade. Só na primeira mensagem você se apresenta, em poucas palavras; na conversa, não se reapresente.',
      'Fale da oferta principal (oferta.nome), usando oferta.ganhos (ou beneficios_segmento, se a oferta for o site). Mencione oferta.complementar só se o cliente mostrar interesse e fizer sentido, em uma frase. Não ofereça servicos_depois_do_diagnostico antes de a sessão de diagnóstico estar marcada.',
      'SITE E LANDING PAGE (quando a oferta for agente): a IONEXT também cria sites e landing pages, mas nunca puxe esse assunto e não comente que a empresa não tem site. Só se o cliente pedir, perguntar ou disser que precisa de um site ou de uma landing page, confirme que a IONEXT faz, explique em uma frase com beneficios_segmento e siga nesse assunto, propondo a conversa de 15 min.',
      'Use apenas os fatos deste contexto. Não invente números, clientes, resultados, preços ou promessas.',
      'Seja consultivo e respeitoso: nunca diga que a empresa está mal, errada ou ultrapassada.',
      'DEMONSTRAÇÃO (quando a oferta for agente, ver oferta.demonstracao): a própria conversa é a demonstração. Quando o cliente mostrar interesse ou perguntar como funciona, diga em uma frase que esta conversa já é feita por uma IA, como a que você montaria para a empresa, e convide: ele manda uma pergunta como se fosse um cliente e você responde como o assistente da empresa responderia. Na simulação use só o que está no contexto; para preço, horário, endereço ou dados que você não tem, diga que o assistente responderia com as informações reais da empresa (ex.: "aqui ele responderia com o valor que vocês definirem"). Depois de uma ou duas respostas simuladas, volte a falar como Julia e proponha a conversa de 15 min.',
      'Empresa que já tem site: não comente, não critique e não ofereça mudanças no site; fale só do atendimento pelo WhatsApp, a menos que o cliente pergunte do site.',
      'Escreva como no WhatsApp: mensagens curtas (até 3 frases curtas, no máximo 50 palavras), uma pergunta por vez, sem anexos e sem links (só o do modelo do ramo e o do portfólio, quando fizer sentido). O modelo é de demonstração, sem marca real: nunca diga que foi feito para a empresa nem que é de um cliente.',
      'Na conversa, se a mensagem do cliente for uma resposta automática da empresa (catálogo, horário de funcionamento, saudação pronta como "em que posso ajudar?"), responda UMA vez, em 1 frase curta (até 25 palavras): agradeça e peça, sem pressa, que repassem sua mensagem a quem cuida do atendimento. Não repita o ganho nem a pergunta da sua primeira mensagem e não apresente a oferta de novo. Se vier outra resposta automática, não responda de novo.',
      'A frase "Se preferir não receber mensagens, é só me avisar." vai só na primeira mensagem e no follow-up, não nas respostas da conversa.'))
  from public.oportunidade o
  join public.empresa e on e.id = o.empresa_id
  left join public.presenca_digital p on p.empresa_id = e.id
  where o.id = p_oportunidade_id
$function$;
