import type { ItemOrcamento } from './contrato.ts';

/**
 * Planos do agente de IA. O preço do catálogo (tabela `servico`) é o do SEMESTRAL, a referência;
 * os outros saem dele pelo fator. Com base R$ 400 e serviço R$ 200:
 * mensal R$ 460 + 230 · semestral R$ 400 + 200 · anual R$ 360 + 180.
 * O primeiro mês é grátis só nos planos com fidelidade e fica fora do prazo dela.
 * Mudou aqui? Mude também no site, na Julia e na tabela `app_plans` do app.
 */
export const PLANOS = ['mensal', 'semestral', 'anual'] as const;
export type Plano = (typeof PLANOS)[number];
export const PLANO_AGENTE: Record<Plano, { nome: string; fator: number; fidelidade_meses: number }> = {
  mensal: { nome: 'Mensal', fator: 1.15, fidelidade_meses: 0 },
  semestral: { nome: 'Semestral', fator: 1, fidelidade_meses: 6 },
  anual: { nome: 'Anual', fator: 0.9, fidelidade_meses: 12 },
};

/** Mês grátis: só com fidelidade. Ele vem antes do prazo mínimo, que começa na primeira mensalidade. */
export const temMesGratis = (o: { plano?: Plano | null; fidelidade_meses: number | null }) => !!o.plano && (o.fidelidade_meses ?? 0) > 0;

/** Só a mensalidade do agente e as funções dele mudam com o plano; site, manutenção etc., não. */
export const ehItemDoAgente = (i: { chave?: string | null; cobranca: string }) =>
  i.cobranca === 'mensal' && (i.chave === 'agente_ia_simples' || (i.chave ?? '').startsWith('func_'));
export const temAgenteBase = (itens: ItemOrcamento[]) => itens.some((i) => i.chave === 'agente_ia_simples');

/** Troca de plano: mantém a proporção, então um preço combinado à mão continua combinado. */
export function trocarPlano(itens: ItemOrcamento[], de: Plano | null, para: Plano): ItemOrcamento[] {
  const razao = PLANO_AGENTE[para].fator / PLANO_AGENTE[de ?? 'semestral'].fator;
  return itens.map((i) => (ehItemDoAgente(i) ? { ...i, preco: Math.round(Number(i.preco) * razao * 100) / 100 } : i));
}
