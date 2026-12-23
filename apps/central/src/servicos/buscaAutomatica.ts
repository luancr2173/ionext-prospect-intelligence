import { SEGMENTOS, TODOS_CNAES_ALVO, normalizarNome, segmentoPorCnae } from '@ionext/dominio';
import type { Sql } from '../db.ts';
import { canalLateral } from '../rotas/empresas.ts';
import { FiltrosBusca } from '../rotas/buscas.ts';
import { nomeBairro } from '../rotas/painel.ts';

/**
 * Busca automática: o funil nunca fica parado.
 * Quando "A revisar" não tem nenhuma empresa com WhatsApp (as únicas que a Julia aborda) e nenhuma busca
 * está na fila ou rodando, cria uma busca nova com um nicho sorteado e alguns bairros sorteados que ainda
 * não foram pesquisados para esse nicho (e que ainda têm empresas que o motor nunca verificou).
 *
 * Ajustes em neo.config (sem a chave, vale o padrão):
 *   busca_auto_diaria     teto opcional de buscas automáticas por dia (padrão: sem teto, toda vez que "A revisar" zerar
 *                         sai uma busca nova). Para desligar a busca automática: BUSCA_AUTOMATICA=0 no .env do motor.
 *   busca_auto_bairros    no máximo quantos bairros por busca (padrão 12): sorteia bairros até somar busca_auto_quantidade empresas
 *   busca_auto_quantidade quantas empresas por busca, no máximo (padrão 100)
 */
export const CRIADO_POR_AUTO = 'auto';

export interface ResultadoBuscaAuto {
  criada: { id: string; segmento: string; cidade: string; bairros: string[]; quantidade: number } | null;
  motivo: string;
}

async function cfgNum(sql: Sql, chave: string, padrao: number): Promise<number> {
  const [r] = await sql<{ valor: string | null }[]>`select valor from neo.config where chave = ${chave}`;
  const n = Number(r?.valor);
  return r?.valor != null && r.valor !== '' && Number.isFinite(n) ? n : padrao;
}

const normCidade = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** Ordem aleatória em que itens de peso maior tendem a vir antes (Efraimidis–Spirakis). */
function sortearPorPeso<T>(lista: T[], peso: (x: T) => number, aleatorio: () => number): T[] {
  return lista.map((x) => ({ x, k: Math.pow(Math.max(aleatorio(), 1e-12), 1 / Math.max(peso(x), 1)) }))
    .sort((a, b) => b.k - a.k).map((y) => y.x);
}

/**
 * Nova busca sem bairro marcado: sorteia um bairro da cidade que ainda não foi pesquisado para o segmento
 * (bairro com mais empresas novas tem mais chance). Quando todos já foram, volta a um pesquisado que ainda
 * tenha empresas novas, menos os que estão em andamento. Devolve null se não sobrou nenhum.
 * "Nova" segue a regra do motor e do seletor: nunca verificada ou verificada há mais de 30 dias.
 */
export async function sortearBairro(
  sql: Sql, f: { uf: string; cidade: string; segmento: string; cnaes: string[] }, aleatorio: () => number = Math.random,
): Promise<string | null> {
  const cnaes = f.cnaes.length ? f.cnaes : SEGMENTOS.find((s) => s.id === f.segmento)?.cnaes ?? [];
  const uf = f.uf.toUpperCase();
  const cidade = normCidade(f.cidade);
  const bairros = await sql<{ chave: string; nome: string; novas: number }[]>`
    select e.bairro_normalizado as chave, initcap(lower(mode() within group (order by e.bairro))) as nome, count(*)::int as novas
      from receita.estabelecimento e
      left join motor.empresa_processada p on p.cnpj = e.cnpj
     where e.uf = ${uf}
       and lower(extensions.unaccent(e.municipio_nome)) = ${cidade}
       and e.situacao = 'ATIVA'
       and coalesce(e.bairro_normalizado, '') <> ''
       and e.cnae_principal = any(${cnaes}::text[])
       and (p.processado_em is null or p.processado_em < now() - interval '30 days')
     group by e.bairro_normalizado`;

  const feitas = await sql<{ status: string; filtros: { uf?: string; cidade?: string; segmento?: string; bairros?: string[] } }[]>`
    select status, filtros from busca where filtros->>'segmento' = ${f.segmento}`;
  const termos = feitas
    .filter((b) => (b.filtros.uf ?? '').toUpperCase() === uf && normCidade(b.filtros.cidade ?? '') === cidade)
    .flatMap((b) => (b.filtros.bairros ?? []).map((x) => ({ termo: normalizarNome(x), ativa: ['planejada', 'executando', 'reprocessar'].includes(b.status) })))
    .filter((t) => t.termo);
  // a busca casa o bairro por "contém": quem pesquisou "Taguatinga" já pesquisou "Taguatinga Norte"
  const ineditos = bairros.filter((b) => !termos.some((t) => b.chave.includes(t.termo)));
  const candidatos = ineditos.length ? ineditos : bairros.filter((b) => !termos.some((t) => t.ativa && b.chave.includes(t.termo)));
  const [sorteado] = sortearPorPeso(candidatos, (b) => b.novas, aleatorio);
  return sorteado ? nomeBairro(sorteado.nome) : null;
}

export async function buscaAutomatica(sql: Sql, aleatorio: () => number = Math.random): Promise<ResultadoBuscaAuto> {
  const maxDia = await cfgNum(sql, 'busca_auto_diaria', 0);
  const nBairros = Math.max(1, Math.floor(await cfgNum(sql, 'busca_auto_bairros', 12)));
  const quantidade = Math.min(5000, Math.max(1, Math.floor(await cfgNum(sql, 'busca_auto_quantidade', 100))));

  return sql.begin(async (tx) => {
    // duas chamadas ao mesmo tempo não criam duas buscas
    await tx`select pg_advisory_xact_lock(hashtext('busca_automatica'))`;

    const [ativa] = await tx`select id from busca where status in ('planejada', 'executando', 'reprocessar') limit 1`;
    if (ativa) return { criada: null, motivo: 'já tem busca na fila ou rodando' };

    const [rev] = await tx<{ n: number }[]>`
      select count(*)::int as n from oportunidade o join empresa e on e.id = o.empresa_id
        ${canalLateral(tx as unknown as Sql)}
       where o.status in ('nova', 'revisada') and ch.canal = 'whatsapp'`;
    if (rev!.n > 0) return { criada: null, motivo: `"A revisar" ainda tem ${rev!.n} empresa(s) com WhatsApp` };

    const [hoje] = await tx<{ n: number }[]>`
      select count(*)::int as n from busca
       where criado_por = ${CRIADO_POR_AUTO}
         and (criado_em at time zone 'America/Sao_Paulo')::date = (now() at time zone 'America/Sao_Paulo')::date`;
    if (maxDia > 0 && hoje!.n >= maxDia) return { criada: null, motivo: `limite de ${maxDia} buscas automáticas por dia atingido` };

    // Bairros × CNAE com empresas ativas que o motor nunca verificou
    const linhas = await tx<{ uf: string; cidade: string; cnae: string; chave: string; bairro: string; pendentes: number }[]>`
      select e.uf, e.municipio_nome as cidade, e.cnae_principal as cnae, e.bairro_normalizado as chave,
             initcap(lower(mode() within group (order by e.bairro))) as bairro, count(*)::int as pendentes
        from receita.estabelecimento e
        left join motor.empresa_processada p on p.cnpj = e.cnpj
       where e.situacao = 'ATIVA'
         and coalesce(e.bairro_normalizado, '') <> ''
         and e.cnae_principal = any(${TODOS_CNAES_ALVO}::text[])
         and p.cnpj is null
       group by e.uf, e.municipio_nome, e.cnae_principal, e.bairro_normalizado`;

    // O que já foi pesquisado: nicho + cidade + termo de bairro (a busca casa o bairro por "contém")
    const feitas = await tx<{ filtros: { uf?: string; cidade?: string; segmento?: string; bairros?: string[] } }[]>`select filtros from busca`;
    const termos = new Map<string, string[]>();
    for (const { filtros: f } of feitas) {
      if (!f.segmento || !f.bairros?.length) continue;
      const k = `${(f.uf ?? '').toUpperCase()}#${normCidade(f.cidade ?? '')}#${f.segmento}`;
      termos.set(k, [...(termos.get(k) ?? []), ...f.bairros.map((b) => normalizarNome(b)).filter(Boolean)]);
    }

    // Candidatos por nicho (uf + cidade + segmento) → bairros ainda não pesquisados. Quando todos já foram pesquisados,
    // volta aos bairros pesquisados que ainda têm empresas nunca verificadas (a busca tem limite de quantidade).
    const montar = (soNovos: boolean) => {
      const grupos = new Map<string, { uf: string; cidade: string; segmento: string; bairros: Map<string, { nome: string; pendentes: number }> }>();
      for (const l of linhas) {
        const seg = segmentoPorCnae(l.cnae);
        if (!seg) continue;
        const k = `${l.uf.toUpperCase()}#${normCidade(l.cidade)}#${seg.id}`;
        if (soNovos && (termos.get(k) ?? []).some((t) => l.chave.includes(t))) continue;
        const g = grupos.get(k) ?? { uf: l.uf.toUpperCase(), cidade: l.cidade, segmento: seg.id, bairros: new Map() };
        const b = g.bairros.get(l.chave) ?? { nome: nomeBairro(l.bairro), pendentes: 0 };
        b.pendentes += l.pendentes;
        g.bairros.set(l.chave, b);
        grupos.set(k, g);
      }
      return grupos;
    };
    let grupos = montar(true);
    if (grupos.size === 0) grupos = montar(false);
    if (grupos.size === 0) return { criada: null, motivo: 'todas as empresas da base já foram verificadas' };

    // Busca pequena quase não traz WhatsApp (ex.: 4 empresas → 1 contato): o sorteio favorece nichos e bairros com mais
    // empresas ainda não verificadas e junta bairros até chegar em `quantidade` empresas.
    const lista = [...grupos.values()].map((x) => ({ ...x, total: [...x.bairros.values()].reduce((s, b) => s + b.pendentes, 0) }));
    const grandes = lista.filter((x) => x.total >= Math.min(quantidade, 30));
    const [g] = sortearPorPeso(grandes.length ? grandes : lista, (x) => x.total, aleatorio);
    const escolhidos: { nome: string; pendentes: number }[] = [];
    let soma = 0;
    for (const b of sortearPorPeso([...g!.bairros.values()], (x) => x.pendentes, aleatorio)) {
      if (soma >= quantidade || escolhidos.length >= nBairros) break;
      escolhidos.push(b);
      soma += b.pendentes;
    }
    const filtros = FiltrosBusca.parse({
      uf: g!.uf, cidade: nomeBairro(g!.cidade.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase())),
      segmento: g!.segmento, bairros: escolhidos.map((b) => b.nome),
      quantidade_desejada: Math.min(quantidade, escolhidos.reduce((s, b) => s + b.pendentes, 0)),
    });
    const [b] = await tx<{ id: string }[]>`
      insert into busca (filtros, criado_por) values (${tx.json(filtros as never)}, ${CRIADO_POR_AUTO}) returning id`;
    return {
      criada: { id: b!.id, segmento: filtros.segmento, cidade: filtros.cidade, bairros: filtros.bairros, quantidade: filtros.quantidade_desejada },
      motivo: '"A revisar" sem empresas com WhatsApp',
    };
  }) as Promise<ResultadoBuscaAuto>;
}
