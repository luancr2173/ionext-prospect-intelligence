-- Agente de IA em módulos (15/12): o agente simples custa R$ 400/mês e cada função a mais soma ao valor.
-- Ex.: simples + agendamento + follow-up = R$ 400 + 200 + 200 = R$ 800/mês.
-- As funções adicionais (chave func_*) não têm faixa de mercado própria: são acréscimos sobre o agente simples.
-- As mensalidades separadas de Agendamento e Acompanhamento viram funções do agente (ficam inativas, dá para reativar).

-- 1) Agente de IA simples: a nova base mensal
insert into public.servico (chave, nome, categoria, cobranca, unidade, descricao, preco, faixa_min, faixa_max, nota_mercado, fontes, ordem) values
('agente_ia_simples', 'Agente de IA simples — mensalidade', 'atendimento', 'mensal', 'mes',
 'Atende no WhatsApp 24h: responde dúvidas com as informações da empresa (serviços, preços, horários, endereço) e passa para uma pessoa quando precisa. Cada função a mais soma ao valor.',
 400, 99, 1500,
 'Ferramentas prontas (o próprio cliente configura) partem de R$ 99/mês; agente montado e operado por agência R$ 500–1.500/mês. O custo de operação (servidor, API do WhatsApp, IA) fica em R$ 90–380/mês.',
 '[{"titulo":"SocialHub — agente de IA para WhatsApp por R$ 99/mês","url":"https://www.socialhub.pro/blog/agente-ia-whatsapp-pequena-empresa-99-reais-sem-programar/"},{"titulo":"Eloscope — quanto custa IA para PME","url":"https://eloscope.com/blog/quanto-custa-ia-pme"},{"titulo":"Hora de Codar — custo mensal de atendimento com IA no WhatsApp","url":"https://horadecodar.com.br/?p=40385"}]',
 10)
on conflict (chave) do nothing;

update public.servico set ativo = false, atualizado_em = now()
 where chave in ('agente_ia_mensal', 'agendamento_mensal', 'acompanhamento_mensal');

update public.servico set ordem = 11, nome = 'Agente de IA — implantação', atualizado_em = now() where chave = 'agente_ia_implantacao';
update public.servico set ordem = 22, nome = 'Agendamento — implantação da função', atualizado_em = now() where chave = 'agendamento_implantacao';
update public.servico set ordem = 32, nome = 'Acompanhamento — implantação da função', atualizado_em = now() where chave = 'acompanhamento_implantacao';

-- 2) Funções adicionais (mensais, somam ao agente simples)
insert into public.servico (chave, nome, categoria, cobranca, unidade, descricao, preco, nota_mercado, ordem) values
('func_pedidos', '+ Pedidos e orçamentos', 'atendimento', 'mensal', 'mes',
 'O agente mostra o catálogo, monta o pedido ou o orçamento e entrega pronto para a equipe.', 150,
 'Função adicional: soma à mensalidade do agente simples.', 12),
('func_qualificacao', '+ Qualificação e envio para CRM ou planilha', 'atendimento', 'mensal', 'mes',
 'Faz as perguntas certas, separa quem está pronto para comprar e registra o contato no CRM ou na planilha.', 150,
 'Função adicional: soma à mensalidade do agente simples.', 13),
('func_audio_imagem', '+ Entende áudio e imagem', 'atendimento', 'mensal', 'mes',
 'Ouve os áudios e lê as fotos que o cliente manda (receita, produto, comprovante) e responde por texto.', 100,
 'Função adicional: soma à mensalidade do agente simples.', 14),
('func_pagamento', '+ Cobrança por Pix ou link de pagamento', 'atendimento', 'mensal', 'mes',
 'Envia o Pix ou o link de pagamento e confirma quando o cliente paga.', 150,
 'Função adicional: soma à mensalidade do agente simples.', 15),
('func_canais', '+ Instagram e site, além do WhatsApp', 'atendimento', 'mensal', 'mes',
 'O mesmo agente responde também no Direct do Instagram e no chat do site.', 150,
 'Função adicional: soma à mensalidade do agente simples.', 16),
('func_agendamento', '+ Agendamento', 'agendamento', 'mensal', 'mes',
 'O agente marca direto na agenda (Google Agenda ou Outlook), confirma e manda lembrete antes para reduzir faltas.', 200,
 'Função adicional: soma à mensalidade do agente simples.', 21),
('func_followup', '+ Follow-up e reativação', 'acompanhamento', 'mensal', 'mes',
 'Retoma quem parou de responder, lembra propostas em aberto e chama de volta clientes que sumiram.', 200,
 'Função adicional: soma à mensalidade do agente simples.', 31)
on conflict (chave) do nothing;
