-- Painel lento (17/12/2026): public.telefone_suspeito compara public._tel9(valor_normalizado)
-- com o número em TODOS os contatos. Chamada para cada empresa no funil e na lista de empresas
-- (via neo._whatsapp), virava milhões de chamadas de _tel9: ~3 s por tela.
-- Com o índice de expressão a busca vira um acesso por índice (3,2 s -> 0,13 s no banco vivo).
create index if not exists contato_tel9_idx
  on public.contato (public._tel9(valor_normalizado))
  where tipo in ('telefone', 'whatsapp');

analyze public.contato;
