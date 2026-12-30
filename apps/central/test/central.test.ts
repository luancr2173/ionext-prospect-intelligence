/**
 * Testes de integração contra um Postgres real com o schema de supabase/migrations.
 * Rode com TEST_DATABASE_URL apontando para um banco DESCARTÁVEL (as tabelas são truncadas).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { criarApp } from '../src/app.ts';
import { conectar, type Sql } from '../src/db.ts';

const URL = process.env.TEST_DATABASE_URL;
const SEGREDO = 'a'.repeat(40);
const AUTH = { authorization: `Bearer ${SEGREDO}` };
const AGORA = new Date().toISOString();

const verificacoesSemSite = {
  V1: { status: 'nao_executado' }, V2: { status: 'nada_encontrado' }, V3: { status: 'nao_aplicavel' },
  V4: { status: 'nada_encontrado' }, V5: { status: 'nao_executado' },
  V6: { status: 'executado', redes: ['instagram'] },
};

function candidata(extra: Record<string, unknown> = {}) {
  return {
    nome_fantasia: 'Clínica Sorriso Feliz',
    razao_social: 'Sorriso Feliz Odontologia LTDA',
    segmento: 'clinica_odontologica',
    situacao_receita: 'ATIVA',
    endereco: { uf: 'DF', cidade: 'Brasília', bairro: 'Asa Norte', cep: '70750-000', lat: -15.7601, lng: -47.8802 },
    identificadores: [{ fonte: 'osm', valor: 'node/123' }],
    contatos: [
      { tipo: 'telefone', valor: '(61) 3322-1100', publico_comercial: true, evidencia_ref: 'osm1' },
      { tipo: 'instagram', valor: 'https://instagram.com/sorrisofeliz', publico_comercial: true, evidencia_ref: 'osm1' },
    ],
    verificacoes: verificacoesSemSite,
    verificado_em: AGORA,
    evidencias: [
      { ref: 'osm1', fonte: 'osm', url: 'https://www.openstreetmap.org/node/123', coletado_em: AGORA, payload: {} },
      { ref: 'rf1', fonte: 'receita', url: null, coletado_em: AGORA, payload: { arquivo: 'Estabelecimentos0' } },
    ],
    ...extra,
  };
}

describe.skipIf(!URL)('Central de Oportunidades (integração)', () => {
  let sql: Sql;
  let app: ReturnType<typeof criarApp>;

  const ingest = (candidatas: unknown[], busca_id?: string) =>
    app.inject({ method: 'POST', url: '/v1/ingest/candidatas', headers: AUTH,
                 payload: { motor: 'prospecting@0.1.0', busca_id, candidatas } });

  beforeAll(async () => {
    sql = conectar(URL!);
    app = criarApp(sql, new Map([[SEGREDO, 'teste']]), { logger: false, painelSenha: 'senha-do-painel' });
    await app.ready();
  });
  afterAll(async () => { await app.close(); await sql.end(); });
  beforeEach(async () => {
    await sql`truncate empresa, evidencia, busca, opt_out, segmento_prioritario, motor_status cascade`;
  });

  it('exige chave de API', async () => {
    const r = await app.inject({ method: 'GET', url: '/v1/empresas' });
    expect(r.statusCode).toBe(401);
  });

  it('rejeita contrato com contato sem evidência', async () => {
    const c = candidata({ contatos: [{ tipo: 'telefone', valor: '61 3322-1100', publico_comercial: true, evidencia_ref: 'xx' }] });
    const r = await ingest([c]);
    expect(r.statusCode).toBe(400);
  });

  it('cria empresa SOMENTE_REDES com oportunidade A e score explicado', async () => {
    await sql`insert into segmento_prioritario values ('clinica_odontologica', 8)`;
    const r = await ingest([candidata()]);
    expect(r.statusCode).toBe(200);
    const [res] = r.json().resultados;
    expect(res.acao).toBe('criada');
    expect(res.classificacao).toBe('SOMENTE_REDES');
    // 30 presença + 10 Receita ATIVA + 5 OSM + 10 telefone + 8 segmento
    expect(res.lead_score).toBe(63);

    const [op] = await sql`select tipo, prioridade, status, score_detalhe from oportunidade`;
    expect(op).toMatchObject({ tipo: 'A', prioridade: 'media', status: 'nova' });
    expect((op!.score_detalhe as { criterio: string }[]).map((l) => l.criterio))
      .toEqual(['presenca_digital', 'empresa_ativa', 'contato', 'tracao', 'segmento']);
  });

  it('reenvio na mesma busca é idempotente', async () => {
    const [b] = await sql`insert into busca (filtros) values ('{}') returning id`;
    await ingest([candidata()], b!.id);
    const r2 = await ingest([candidata()], b!.id);
    expect(r2.json().resultados[0].avisos).toContain('já ingerida nesta busca');
    const [{ n }] = await sql`select count(*)::int as n from empresa` as unknown as [{ n: number }];
    expect(n).toBe(1);
    const [{ e }] = await sql`select count(*)::int as e from evidencia` as unknown as [{ e: number }];
    expect(e).toBe(2);
  });

  it('mescla pelo telefone no mesmo local e só preenche lacunas', async () => {
    await ingest([candidata({ razao_social: null })]);
    const outra = candidata({
      nome_fantasia: 'Sorriso Feliz Odonto',
      cnpj: '11.222.333/0001-81',
      razao_social: 'Razão Nova',
      identificadores: [{ fonte: 'fsq_os', valor: 'fsq-9' }],
      contatos: [{ tipo: 'telefone', valor: '+55 61 3322-1100', publico_comercial: true, evidencia_ref: 'osm1' }],
    });
    const r = await ingest([outra]);
    expect(r.json().resultados[0].acao).toBe('mesclada');
    const [emp] = await sql`select nome_fantasia, cnpj, razao_social from empresa`;
    expect(emp).toEqual({ nome_fantasia: 'Clínica Sorriso Feliz', cnpj: '11222333000181', razao_social: 'Razão Nova' });
    const ids = await sql`select fonte from identificador_externo order by fonte`;
    expect(ids.map((i) => i.fonte)).toEqual(['fsq_os', 'osm']);
  });

  it('nome parecido no mesmo CEP vai para revisão, sem merge automático', async () => {
    await ingest([candidata()]);
    const r = await ingest([candidata({
      nome_fantasia: 'Clinica Sorriso Feliz ME',
      identificadores: [{ fonte: 'osm', valor: 'node/999' }],
      contatos: [],
      endereco: { uf: 'DF', cidade: 'Brasília', bairro: 'Asa Norte', cep: '70750000' },
    })]);
    expect(r.json().resultados[0].acao).toBe('revisao_merge');
    const [{ n }] = await sql`select count(*)::int as n from revisao_merge` as unknown as [{ n: number }];
    expect(n).toBe(1);
  });

  it('CNPJ inválido é ignorado com aviso', async () => {
    const r = await ingest([candidata({ cnpj: '11.222.333/0001-82' })]);
    const [res] = r.json().resultados;
    expect(res.acao).toBe('criada');
    expect(res.avisos.join()).toMatch(/CNPJ .* inválido/);
  });

  it('verificação incompleta fica PENDENTE e não gera oportunidade', async () => {
    const r = await ingest([candidata({ verificacoes: { ...verificacoesSemSite, V4: { status: 'erro', detalhe: 'timeout' } } })]);
    expect(r.json().resultados[0].classificacao).toBe('PENDENTE');
    const ops = await sql`select 1 from oportunidade`;
    expect(ops.length).toBe(0);
  });

  it('opt-out descarta oportunidade aberta e bloqueia nova ingestão', async () => {
    await ingest([candidata()]);
    const o = await app.inject({ method: 'POST', url: '/v1/opt-out', headers: AUTH,
                                 payload: { chave: 'telefone', valor: '61 3322-1100', motivo: 'pediu no WhatsApp' } });
    expect(o.statusCode).toBe(201);
    expect(o.json().empresas_afetadas).toHaveLength(1);
    const [op] = await sql`select status from oportunidade`;
    expect(op!.status).toBe('descartada');

    await sql`delete from empresa`;
    const r = await ingest([candidata()]);
    expect(r.json().resultados[0].acao).toBe('bloqueada_opt_out');
    const [{ n }] = await sql`select count(*)::int as n from empresa` as unknown as [{ n: number }];
    expect(n).toBe(0);
  });

  it('ficha lista fontes e informações não encontradas; verificação manual sobe o score', async () => {
    const r = await ingest([candidata()]);
    const id = r.json().resultados[0].empresa_id as string;

    const f = (await app.inject({ method: 'GET', url: `/v1/empresas/${id}`, headers: AUTH })).json();
    expect(f.validacao.fontes.sort()).toEqual(['osm', 'receita']);
    expect(f.validacao.nao_encontrado).toEqual(expect.arrayContaining(['cnpj', 'contato.whatsapp', 'contato.email']));
    expect(f.empresa.geo).toBeUndefined();
    expect(f.neo.envios).toEqual([]);
    expect(f.neo).toHaveProperty('whatsapp');

    const m = await app.inject({ method: 'POST', url: `/v1/empresas/${id}/evidencias-manuais`, headers: AUTH,
                                 payload: { tipo: 'avaliacoes', quantidade: 84, nota: 4.8, url: 'https://maps.app.goo.gl/x' } });
    expect(m.statusCode).toBe(201);
    expect(m.json().lead_score).toBe(55 + 15);

    const site = await app.inject({ method: 'POST', url: `/v1/empresas/${id}/evidencias-manuais`, headers: AUTH,
                                    payload: { tipo: 'site_encontrado', url: 'https://sorrisofeliz.com.br' } });
    expect(site.json().classificacao).toBe('SITE_EXISTENTE');

    const lista = (await app.inject({ method: 'GET', url: '/v1/empresas?uf=DF&classificacao=SITE_EXISTENTE', headers: AUTH })).json();
    expect(lista.total).toBe(1);
  });

  it('verificação manual de rede social grava o contato e passa "sem site" para "só redes"', async () => {
    const r = await ingest([candidata({ contatos: [], verificacoes: { ...verificacoesSemSite, V6: { status: 'executado', redes: [] } } })]);
    const id = r.json().resultados[0].empresa_id as string;
    expect((await sql`select classificacao from presenca_digital where empresa_id = ${id}`)[0]!.classificacao).toBe('SEM_SITE');

    const ruim = await app.inject({ method: 'POST', url: `/v1/empresas/${id}/evidencias-manuais`, headers: AUTH,
                                    payload: { tipo: 'rede_social', url: 'https://sorrisofeliz.com.br' } });
    expect(ruim.statusCode).toBe(400);

    const ig = await app.inject({ method: 'POST', url: `/v1/empresas/${id}/evidencias-manuais`, headers: AUTH,
                                  payload: { tipo: 'rede_social', url: 'https://www.instagram.com/sorrisofeliz/?hl=pt' } });
    expect(ig.statusCode).toBe(201);
    expect(ig.json().classificacao).toBe('SOMENTE_REDES');
    const f = (await app.inject({ method: 'GET', url: `/v1/empresas/${id}`, headers: AUTH })).json();
    expect(f.contatos).toEqual(expect.arrayContaining([expect.objectContaining({ tipo: 'instagram', valor: 'https://www.instagram.com/sorrisofeliz', fonte: 'manual' })]));
  });

  // ------------------------------------------------------------------ painel
  it('painel: serve a página, exige senha e usa cookie de sessão', async () => {
    const pagina = await app.inject({ method: 'GET', url: '/' });
    expect(pagina.statusCode).toBe(200);
    expect(pagina.headers['content-security-policy']).toContain("default-src 'self'");
    expect((await app.inject({ method: 'GET', url: '/painel/..%2Fsrc%2Fconfig.ts' })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/painel/../src/config.ts' })).statusCode).not.toBe(200);

    expect((await app.inject({ method: 'POST', url: '/painel/login', payload: { senha: 'errada' } })).statusCode).toBe(401);
    const login = await app.inject({ method: 'POST', url: '/painel/login', payload: { senha: 'senha-do-painel' } });
    expect(login.statusCode).toBe(200);
    const cookie = String(login.headers['set-cookie']).split(';')[0]!;
    expect(String(login.headers['set-cookie'])).toContain('HttpOnly');

    // leitura com cookie funciona; escrita com cookie exige x-painel (CSRF)
    expect((await app.inject({ method: 'GET', url: '/v1/painel/resumo', headers: { cookie } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'POST', url: '/v1/buscas', headers: { cookie }, payload: { uf: 'DF', cidade: 'Brasília', segmento: 'academia' } })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/v1/buscas', headers: { cookie, 'x-painel': '1' }, payload: { uf: 'DF', cidade: 'Brasília', segmento: 'academia' } })).statusCode).toBe(201);
    expect((await app.inject({ method: 'GET', url: '/v1/painel/resumo', headers: { cookie: 'pi_sessao=1.forjado' } })).statusCode).toBe(401);
  });

  it('painel: resumo, reprocessar busca, aprovar oportunidade e sinal de vida do motor', async () => {
    const [b] = await sql`insert into busca (filtros, status) values ('{"segmento":"clinica_odontologica"}', 'concluida') returning id`;
    const ing = await ingest([candidata({ contatos: [{ tipo: 'telefone', valor: '(61) 99811-2233', publico_comercial: true, evidencia_ref: 'osm1' }] })], b!.id);
    const empresaId = ing.json().resultados[0].empresa_id;

    const resumo = (await app.inject({ method: 'GET', url: '/v1/painel/resumo', headers: AUTH })).json();
    expect(resumo.totais).toMatchObject({ empresas: 1, oportunidades: 1, aguardando_revisao: 1 });
    expect(resumo.classificacoes).toEqual([{ classificacao: 'SOMENTE_REDES', total: 1 }]);

    const rep = await app.inject({ method: 'POST', url: `/v1/buscas/${b!.id}/reprocessar`, headers: AUTH });
    expect(rep.json().status).toBe('reprocessar');
    expect((await app.inject({ method: 'POST', url: `/v1/buscas/${b!.id}/reprocessar`, headers: AUTH })).statusCode).toBe(409);
    const pendentes = (await app.inject({ method: 'GET', url: '/v1/buscas?status=planejada,reprocessar', headers: AUTH })).json();
    expect(pendentes.map((x: { id: string }) => x.id)).toEqual([b!.id]);

    const lista = (await app.inject({ method: 'GET', url: `/v1/empresas?busca=${b!.id}&q=sorriso`, headers: AUTH })).json();
    expect(lista.total).toBe(1);
    const opId = lista.itens[0].oportunidade_id;
    const ap = await app.inject({ method: 'PATCH', url: `/v1/oportunidades/${opId}`, headers: AUTH, payload: { status: 'aprovada_para_contato', observacao: 'ok para abordar' } });
    expect(ap.json().status).toBe('aprovada_para_contato');
    const ficha = (await app.inject({ method: 'GET', url: `/v1/empresas/${empresaId}`, headers: AUTH })).json();
    expect(ficha.oportunidades[0].interacoes[0].resumo).toBe('ok para abordar');

    await app.inject({ method: 'PUT', url: '/v1/motores/motor-prospecting', headers: AUTH, payload: { versao: 'prospecting@0.1.0', busca_web: [] } });
    const r2 = (await app.inject({ method: 'GET', url: '/v1/painel/resumo', headers: AUTH })).json();
    expect(r2.motores[0]).toMatchObject({ nome: 'motor-prospecting', dados: { versao: 'prospecting@0.1.0' } });
    expect(r2.motores[0].segundos_atras).toBeLessThan(5);
  });

  it('CRM: canal de contato (WhatsApp x fixo), funil por etapa e aprovação em lote', async () => {
    const celular = candidata({
      nome_fantasia: 'Clínica Celular', identificadores: [{ fonte: 'osm', valor: 'node/900' }],
      endereco: { uf: 'DF', cidade: 'Brasília', bairro: 'Asa Sul', cep: '70300-000', lat: -15.80, lng: -47.89 },
      contatos: [{ tipo: 'telefone', valor: '(61) 99811-2233', publico_comercial: true, evidencia_ref: 'osm1' }],
    });
    const antigo = candidata({
      nome_fantasia: 'Clínica Celular Antigo', identificadores: [{ fonte: 'osm', valor: 'node/901' }],
      endereco: { uf: 'DF', cidade: 'Brasília', bairro: 'Guará', cep: '71000-000', lat: -15.83, lng: -47.98 },
      contatos: [{ tipo: 'telefone', valor: '(61) 8123-4567', publico_comercial: true, evidencia_ref: 'osm1' }],
    });
    await ingest([candidata(), celular, antigo]);

    const todas = (await app.inject({ method: 'GET', url: '/v1/empresas', headers: AUTH })).json();
    expect(todas.canais).toEqual({ whatsapp: 2, fixo: 1 });
    const zap = (await app.inject({ method: 'GET', url: '/v1/empresas?canal=whatsapp', headers: AUTH })).json();
    expect(zap.total).toBe(2);
    expect(zap.itens.map((e: { telefone: string }) => e.telefone).sort()).toEqual(['+5561981234567', '+5561998112233']);
    expect(zap.canais).toEqual({ whatsapp: 2, fixo: 1 }); // abas continuam mostrando todos os canais
    const fixo = (await app.inject({ method: 'GET', url: '/v1/empresas?canal=fixo', headers: AUTH })).json();
    expect(fixo.itens.map((e: { nome_fantasia: string }) => e.nome_fantasia)).toEqual(['Clínica Sorriso Feliz']);

    const ids = zap.itens.map((e: { oportunidade_id: string }) => e.oportunidade_id);
    const lote = await app.inject({ method: 'POST', url: '/v1/oportunidades/status-em-lote', headers: AUTH, payload: { ids, status: 'aprovada_para_contato' } });
    expect(lote.json()).toEqual({ atualizadas: 2, sem_whatsapp: 0 });

    const funil = (await app.inject({ method: 'GET', url: '/v1/pipeline', headers: AUTH })).json();
    expect(funil.etapas.aprovada_para_contato.total).toBe(2);
    expect(funil.etapas.revisar).toBeUndefined(); // só telefone fixo não entra no funil

    // sem WhatsApp não vai para a fila da Julia, nem uma a uma nem em lote
    const idFixo = fixo.itens[0].oportunidade_id;
    const negada = await app.inject({ method: 'PATCH', url: `/v1/oportunidades/${idFixo}`, headers: AUTH, payload: { status: 'aprovada_para_contato' } });
    expect(negada.statusCode).toBe(409);
    const loteFixo = await app.inject({ method: 'POST', url: '/v1/oportunidades/status-em-lote', headers: AUTH, payload: { ids: [idFixo], status: 'aprovada_para_contato' } });
    expect(loteFixo.json()).toEqual({ atualizadas: 0, sem_whatsapp: 1 });
    // as que já estavam na fila também somem do funil, do resumo e do "Para hoje"
    await sql`update oportunidade set status = 'aprovada_para_contato' where id = ${idFixo}`;
    await sql`update oportunidade set etapa_desde = now() - interval '11 days' where id = ${idFixo}`;
    const semFixo = (await app.inject({ method: 'GET', url: '/v1/pipeline', headers: AUTH })).json();
    expect(semFixo.etapas.aprovada_para_contato.total).toBe(2);
    expect((await app.inject({ method: 'GET', url: '/v1/painel/resumo', headers: AUTH })).json().totais).toMatchObject({ oportunidades: 2, aguardando_revisao: 0, aprovadas: 2 });
    expect((await app.inject({ method: 'GET', url: '/v1/painel/hoje', headers: AUTH })).json().itens).toEqual([]);
    // achou um celular: entra sozinha
    const [achado] = await sql`insert into contato (empresa_id, tipo, valor, valor_normalizado, publico_comercial)
      select empresa_id, 'whatsapp', '(61) 99700-1122', '+5561997001122', true from oportunidade where id = ${idFixo} returning id`;
    const comCelular = (await app.inject({ method: 'GET', url: '/v1/pipeline', headers: AUTH })).json();
    expect(comCelular.etapas.aprovada_para_contato.total).toBe(3);
    await sql`delete from contato where id = ${achado!.id}`;

    // lote não mexe em quem já está no meio da conversa
    await sql`update oportunidade set status = 'respondeu' where id = ${ids[0]}`;
    const lote2 = await app.inject({ method: 'POST', url: '/v1/oportunidades/status-em-lote', headers: AUTH, payload: { ids, status: 'descartada' } });
    expect(lote2.json()).toEqual({ atualizadas: 1, sem_whatsapp: 0 });

    // tempo na etapa, histórico, "hoje" e conversão
    const [h1] = await sql`select count(*)::int as n from oportunidade_etapa where oportunidade_id = ${ids[0]} and para = 'respondeu'`;
    expect(h1!.n).toBe(1);
    await sql`update oportunidade set status = 'proposta', etapa_desde = now() - interval '12 days' where id = ${ids[1]}`;
    await sql`update oportunidade set etapa_desde = now() - interval '12 days' where id = ${ids[1]}`;
    const funil2 = (await app.inject({ method: 'GET', url: '/v1/pipeline', headers: AUTH })).json();
    expect(funil2.etapas.proposta.itens[0].dias_na_etapa).toBe(12);
    expect(funil2.prazos.proposta).toBe(10);
    const hoje = (await app.inject({ method: 'GET', url: '/v1/painel/hoje', headers: AUTH })).json();
    expect(hoje.itens.map((x: { motivo: string }) => x.motivo)).toEqual(['parada']);
    const resumo = (await app.inject({ method: 'GET', url: '/v1/painel/resumo', headers: AUTH })).json();
    expect(resumo.funil).toMatchObject({ abordadas: 2, responderam: 2, propostas: 1, ganhas: 0 });
    // mudar algo que não é o status não reinicia o relógio da etapa
    await sql`update oportunidade set lead_score = 55 where id = ${ids[1]}`;
    const [o] = await sql`select floor(extract(epoch from now() - etapa_desde) / 86400)::int as d from oportunidade where id = ${ids[1]}`;
    expect(o!.d).toBe(12);
  });

  it('CRM: caixa de respostas, "para hoje" por urgência e valor do negócio', async () => {
    const outra = candidata({
      nome_fantasia: 'Clínica Dois', identificadores: [{ fonte: 'osm', valor: 'node/902' }],
      endereco: { uf: 'DF', cidade: 'Brasília', bairro: 'Lago Sul', cep: '71600-000', lat: -15.84, lng: -47.87 },
      contatos: [{ tipo: 'telefone', valor: '(61) 99877-6655', publico_comercial: true, evidencia_ref: 'osm1' }],
    });
    const terceira = candidata({
      nome_fantasia: 'Clínica Três', identificadores: [{ fonte: 'osm', valor: 'node/903' }],
      endereco: { uf: 'DF', cidade: 'Brasília', bairro: 'Cruzeiro', cep: '70640-000', lat: -15.79, lng: -47.93 },
      contatos: [{ tipo: 'telefone', valor: '(61) 99666-5544', publico_comercial: true, evidencia_ref: 'osm1' }],
    });
    await ingest([candidata(), outra, terceira]);
    const ops = await sql`select o.id, e.nome_fantasia from oportunidade o join empresa e on e.id = o.empresa_id order by e.nome_fantasia`;
    const id = (nome: string) => ops.find((o) => o.nome_fantasia === nome)!.id as string;
    const [a, b, c] = [id('Clínica Dois'), id('Clínica Três'), id('Clínica Sorriso Feliz')];
    const mensagem = (op: string, minutos: number, texto: string) => sql`
      insert into interacao (oportunidade_id, canal, direcao, resumo, registrado_por, registrado_em)
      values (${op}, 'whatsapp', 'entrada', ${texto}, 'neo', now() - make_interval(mins => ${minutos}))`;
    const respostas = async () => (await app.inject({ method: 'GET', url: '/v1/painel/respostas', headers: AUTH })).json().itens;

    await sql`update oportunidade set status = 'respondeu' where id in (${a}, ${b})`;
    await mensagem(a, 30, 'Oi, quanto custa um site?');
    await mensagem(b, 90, 'Quem fala?');
    await mensagem(b, 80, 'Pode mandar o portfólio');
    let caixa = await respostas();
    expect(caixa.map((x: { nome_fantasia: string }) => x.nome_fantasia)).toEqual(['Clínica Três', 'Clínica Dois']); // quem espera mais vem antes
    expect(caixa[0]).toMatchObject({ ultima_mensagem: 'Pode mandar o portfólio', novas: 2, canal: 'whatsapp' });

    // "já vi" tira da caixa até chegar mensagem nova; anotação de uma pessoa também
    await app.inject({ method: 'POST', url: `/v1/oportunidades/${b}/respostas-vistas`, headers: AUTH });
    await app.inject({ method: 'PATCH', url: `/v1/oportunidades/${a}`, headers: AUTH, payload: { status: 'respondeu', observacao: 'Liguei e expliquei os planos' } });
    expect(await respostas()).toEqual([]);
    await mensagem(b, 0, 'Pode ser terça?');
    caixa = await respostas();
    expect(caixa).toHaveLength(1);
    expect(caixa[0]).toMatchObject({ id: b, novas: 1 });

    // valor e datas do negócio
    const ruim = await app.inject({ method: 'PATCH', url: `/v1/oportunidades/${a}/negocio`, headers: AUTH, payload: { proposta_valor: -5 } });
    expect(ruim.statusCode).toBe(400);
    const reuniao = new Date(Date.now() + 3 * 3600_000).toISOString();
    await app.inject({ method: 'PATCH', url: `/v1/oportunidades/${a}`, headers: AUTH, payload: { status: 'reuniao' } });
    await app.inject({ method: 'PATCH', url: `/v1/oportunidades/${a}/negocio`, headers: AUTH, payload: { reuniao_em: reuniao } });
    await app.inject({ method: 'PATCH', url: `/v1/oportunidades/${c}`, headers: AUTH, payload: { status: 'proposta' } });
    const neg = await app.inject({ method: 'PATCH', url: `/v1/oportunidades/${c}/negocio`, headers: AUTH,
      payload: { proposta_valor: 2500, proposta_solucao: 'Site institucional', previsao_fechamento: '2020-01-10' } });
    expect(neg.statusCode).toBe(200);
    expect(neg.json()).toMatchObject({ proposta_valor: 2500, proposta_solucao: 'Site institucional', previsao_fechamento: '2020-01-10' });
    await sql`update oportunidade set status = 'aprovada_para_contato' where id = ${b}`;
    await sql`update oportunidade set etapa_desde = now() - interval '9 days' where id = ${b}`;

    const hoje = (await app.inject({ method: 'GET', url: '/v1/painel/hoje', headers: AUTH })).json();
    expect(hoje.itens.map((x: { motivo: string }) => x.motivo)).toEqual(['reuniao', 'fechamento', 'parada']);
    expect(hoje.itens[2]).toMatchObject({ id: b, dias_atraso: 6 });

    const ficha = (await app.inject({ method: 'GET', url: `/v1/empresas/${(await sql`select empresa_id from oportunidade where id = ${c}`)[0]!.empresa_id}`, headers: AUTH })).json();
    expect(ficha.oportunidades[0]).toMatchObject({ proposta_valor: 2500, previsao_fechamento: '2020-01-10' });
    const funil = (await app.inject({ method: 'GET', url: '/v1/pipeline', headers: AUTH })).json();
    expect(funil.valores.proposta).toEqual({ valor: 2500, com_valor: 1 });
    await app.inject({ method: 'PATCH', url: `/v1/oportunidades/${c}`, headers: AUTH, payload: { status: 'ganha' } });
    const resumo = (await app.inject({ method: 'GET', url: '/v1/painel/resumo', headers: AUTH })).json();
    expect(resumo.valores).toEqual({ em_proposta: 0, ganho_mes: 2500 });
  });

  it('CRM: assumir a conversa e revisar opt-out duvidoso', async () => {
    const zap = candidata({
      nome_fantasia: 'Clínica Assumida', identificadores: [{ fonte: 'osm', valor: 'node/950' }],
      contatos: [{ tipo: 'telefone', valor: '(61) 99555-4433', publico_comercial: true, evidencia_ref: 'osm1' }],
    });
    await ingest([zap]);
    const [o] = await sql`select o.id from oportunidade o join empresa e on e.id = o.empresa_id where e.nome_fantasia = 'Clínica Assumida'`;
    const id = o!.id as string;
    const pausa = await app.inject({ method: 'POST', url: `/v1/oportunidades/${id}/neo`, headers: AUTH, payload: { pausado: true } });
    expect(pausa.statusCode).toBe(200);
    expect(pausa.json().neo_pausado_em).toBeTruthy();
    // assumir não conta como "já respondi": a mensagem continua na caixa de respostas
    await sql`update oportunidade set status = 'respondeu' where id = ${id}`;
    await sql`insert into interacao (oportunidade_id, canal, direcao, resumo, registrado_por, registrado_em)
              values (${id}, 'whatsapp', 'entrada', 'Quero falar com uma pessoa', 'neo', now() - interval '1 minute')`;
    const caixa = (await app.inject({ method: 'GET', url: '/v1/painel/respostas', headers: AUTH })).json();
    expect(caixa.itens.map((x: { id: string }) => x.id)).toEqual([id]);
    expect(caixa.itens[0].neo_pausado_em).toBeTruthy();
    const volta = await app.inject({ method: 'POST', url: `/v1/oportunidades/${id}/neo`, headers: AUTH, payload: { pausado: false } });
    expect(volta.json().neo_pausado_em).toBeNull();
    const [n] = await sql`select count(*)::int as n from interacao where oportunidade_id = ${id} and resumo like '%conversa%'`;
    expect(n!.n).toBe(2);

    // opt-out duvidoso: desfazer devolve para "Responderam" com a conversa assumida
    await sql`update oportunidade set status = 'descartada' where id = ${id}`;
    await sql`insert into opt_out (chave, valor, motivo, revisao, mensagem, oportunidade_id)
              values ('telefone', '+5561995554433', 'pediu pelo WhatsApp', 'pendente', 'agora não, talvez depois', ${id})`;
    const lista = (await app.inject({ method: 'GET', url: '/v1/painel/opt-out-revisar', headers: AUTH })).json();
    expect(lista.itens).toHaveLength(1);
    expect(lista.itens[0]).toMatchObject({ nome_fantasia: 'Clínica Assumida', mensagem: 'agora não, talvez depois' });
    const des = await app.inject({ method: 'POST', url: '/v1/opt-out/revisar', headers: AUTH,
      payload: { chave: 'telefone', valor: '+5561995554433', decisao: 'desfazer' } });
    expect(des.statusCode).toBe(200);
    const [depois] = await sql`select status, neo_pausado_em from oportunidade where id = ${id}`;
    expect(depois!.status).toBe('respondeu');
    expect(depois!.neo_pausado_em).toBeTruthy();
    const [sem] = await sql`select count(*)::int as n from opt_out where valor = '+5561995554433'`;
    expect(sem!.n).toBe(0);
    const de_novo = await app.inject({ method: 'POST', url: '/v1/opt-out/revisar', headers: AUTH,
      payload: { chave: 'telefone', valor: '+5561995554433', decisao: 'manter' } });
    expect(de_novo.statusCode).toBe(404);
  });

  it('CRM: motivo de perda, tarefas e exportação', async () => {
    const outra = candidata({
      nome_fantasia: '=Clínica Fórmula', identificadores: [{ fonte: 'osm', valor: 'node/960' }],
      endereco: { uf: 'DF', cidade: 'Brasília', bairro: 'Noroeste', cep: '70680-000', lat: -15.74, lng: -47.91 },
      contatos: [{ tipo: 'telefone', valor: '(61) 99444-3322', publico_comercial: true, evidencia_ref: 'osm1' },
                 { tipo: 'email', valor: 'contato@formula.com.br', publico_comercial: true, evidencia_ref: 'osm1' }],
    });
    const bloqueada = candidata({
      nome_fantasia: 'Clínica Bloqueada', identificadores: [{ fonte: 'osm', valor: 'node/961' }],
      endereco: { uf: 'DF', cidade: 'Brasília', bairro: 'Cruzeiro', cep: '70640-000', lat: -15.79, lng: -47.93 },
      contatos: [{ tipo: 'telefone', valor: '(61) 99333-2211', publico_comercial: true, evidencia_ref: 'osm1' }],
    });
    await ingest([outra, bloqueada]);
    const [o] = await sql`select o.id from oportunidade o join empresa e on e.id = o.empresa_id where e.nome_fantasia = '=Clínica Fórmula'`;
    const id = o!.id as string;
    const patch = (payload: Record<string, unknown>) => app.inject({ method: 'PATCH', url: `/v1/oportunidades/${id}`, headers: AUTH, payload });

    // perda exige motivo; anotação numa perdida mantém o motivo; reabrir apaga
    expect((await patch({ status: 'perdida' })).statusCode).toBe(400);
    const perdeu = await patch({ status: 'perdida', motivo_perda: 'preco', motivo_perda_obs: 'achou caro' });
    expect(perdeu.json()).toMatchObject({ status: 'perdida', motivo_perda: 'preco', motivo_perda_obs: 'achou caro' });
    expect((await patch({ status: 'perdida', observacao: 'liguei de novo' })).json()).toMatchObject({ motivo_perda: 'preco', motivo_perda_obs: 'achou caro' });
    const resumo = (await app.inject({ method: 'GET', url: '/v1/painel/resumo', headers: AUTH })).json();
    expect(resumo.perdas).toEqual([{ motivo: 'preco', total: 1 }]);
    expect((await patch({ status: 'nova' })).json()).toMatchObject({ motivo_perda: null, motivo_perda_obs: null });

    // tarefas: vencida entra no "para hoje"; concluída sai
    const t = await app.inject({ method: 'POST', url: `/v1/oportunidades/${id}/tarefas`, headers: AUTH,
      payload: { titulo: 'Ligar para a recepção', vence_em: '2020-01-01' } });
    expect(t.statusCode).toBe(201);
    await app.inject({ method: 'POST', url: `/v1/oportunidades/${id}/tarefas`, headers: AUTH, payload: { titulo: 'Futura', vence_em: '2999-01-01' } });
    let hoje = (await app.inject({ method: 'GET', url: '/v1/painel/hoje', headers: AUTH })).json();
    const tarefas = hoje.itens.filter((x: { motivo: string }) => x.motivo === 'tarefa');
    expect(tarefas.map((x: { titulo: string }) => x.titulo)).toEqual(['Ligar para a recepção']);
    expect(tarefas[0].dias_atraso).toBeGreaterThan(1000);
    const ficha = (await app.inject({ method: 'GET', url: `/v1/empresas/${(await sql`select empresa_id from oportunidade where id = ${id}`)[0]!.empresa_id}`, headers: AUTH })).json();
    expect(ficha.oportunidades[0].tarefas.map((x: { titulo: string }) => x.titulo)).toEqual(['Ligar para a recepção', 'Futura']);
    await app.inject({ method: 'PATCH', url: `/v1/tarefas/${t.json().id}`, headers: AUTH, payload: { concluida: true } });
    hoje = (await app.inject({ method: 'GET', url: '/v1/painel/hoje', headers: AUTH })).json();
    expect(hoje.itens.filter((x: { motivo: string }) => x.motivo === 'tarefa')).toHaveLength(0);
    expect((await app.inject({ method: 'DELETE', url: `/v1/tarefas/${t.json().id}`, headers: AUTH })).statusCode).toBe(204);

    // exportação: opt-out fora, CSV para Excel (BOM, ";", fórmula neutralizada) e JSON
    await app.inject({ method: 'POST', url: '/v1/opt-out', headers: AUTH, payload: { chave: 'telefone', valor: '(61) 99333-2211' } });
    const csv = await app.inject({ method: 'GET', url: '/v1/empresas/exportar?formato=csv&uf=DF', headers: AUTH });
    expect(csv.statusCode).toBe(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.headers['content-disposition']).toMatch(/ionext-empresas-\d{4}-\d{2}-\d{2}\.csv/);
    expect(csv.body.charCodeAt(0)).toBe(0xfeff);
    const [cab, ...dados] = csv.body.slice(1).trim().split('\r\n');
    expect(cab!.split(';')).toContain('telefone_principal');
    expect(dados).toHaveLength(1);
    expect(dados[0]!.startsWith("'=Clínica Fórmula;")).toBe(true);
    expect(dados[0]).toContain('(61) 99444-3322');
    expect(dados[0]).toContain('contato@formula.com.br');
    const json = (await app.inject({ method: 'GET', url: '/v1/empresas/exportar?formato=json', headers: AUTH })).json();
    expect(json.total).toBe(1);
    expect(json.empresas[0]).toMatchObject({ nome_fantasia: '=Clínica Fórmula', telefone_principal: '+5561994443322' });
  });

  it('resultados: abordadas, respostas, reuniões e ganhos por segmento, bairro e mensagem', async () => {
    const mk = (n: number, bairro: string, seg: string) => candidata({
      nome_fantasia: `Clínica R${n}`, segmento: seg, identificadores: [{ fonte: 'osm', valor: `node/97${n}` }],
      endereco: { uf: 'DF', cidade: 'Brasília', bairro, cep: '70000-000', lat: -15.7 - n / 100, lng: -47.9 },
      contatos: [{ tipo: 'telefone', valor: `(61) 9970${n}-0000`, publico_comercial: true, evidencia_ref: 'osm1' }],
    });
    await ingest([mk(1, 'Asa Norte', 'clinica_odontologica'), mk(2, 'Asa Norte', 'clinica_odontologica'), mk(3, 'Guará', 'academia')]);
    const ops = await sql`select o.id, e.nome_fantasia from oportunidade o join empresa e on e.id = o.empresa_id where e.nome_fantasia like 'Clínica R%' order by 2`;
    const [a, b, c] = ops.map((o) => o.id as string) as [string, string, string];
    const envio = (op: string, tipo: string, horas: number) => sql`
      insert into neo.envio (oportunidade_id, tipo, telefone, destino, teste, status, mensagem, enviado_em)
      values (${op}, ${tipo}, '+55', '+55', false, 'enviado', 'oi', now() - make_interval(hours => ${horas}))`;
    await envio(a, 'primeira', 100); await envio(b, 'primeira', 100); await envio(c, 'primeira', 100);
    await envio(b, 'followup', 20);
    // a respondeu à 1ª mensagem em 1 h e fechou por 3000; b respondeu ao follow-up; c não respondeu
    await sql`insert into interacao (oportunidade_id, canal, direcao, resumo, registrado_por, registrado_em)
              values (${a}, 'whatsapp', 'entrada', 'quero', 'neo', now() - interval '99 hours'),
                     (${b}, 'whatsapp', 'entrada', 'pode ser', 'neo', now() - interval '10 hours')`;
    await sql`update oportunidade set status = 'reuniao' where id = ${a}`;
    await sql`update oportunidade set status = 'ganha', proposta_valor = 3000 where id = ${a}`;
    await sql`update oportunidade set status = 'respondeu' where id = ${b}`;
    // envio de teste não conta
    await sql`insert into neo.envio (oportunidade_id, tipo, telefone, destino, teste, status, enviado_em) values (${c}, 'followup', '+55', '+55', true, 'enviado', now())`;

    const r = (await app.inject({ method: 'GET', url: '/v1/painel/resultados', headers: AUTH })).json();
    expect(r.total).toMatchObject({ abordadas: 3, responderam: 2, reunioes: 1, ganhas: 1, valor_ganho: 3000, minutos_ate_resposta: 2730 });
    expect(r.por_segmento[0]).toMatchObject({ nome: 'clinica_odontologica', abordadas: 2, responderam: 2, ganhas: 1 });
    expect(r.por_bairro.map((x: { nome: string }) => x.nome)).toEqual(['Asa Norte', 'Guará']);
    expect(r.por_mensagem).toEqual(expect.arrayContaining([{ nome: '1ª mensagem', responderam: 1 }, { nome: 'Follow-up', responderam: 1 }]));
    const ultimos7 = (await app.inject({ method: 'GET', url: '/v1/painel/resultados?periodo=7', headers: AUTH })).json();
    expect(ultimos7.total.abordadas).toBe(3);
    expect((await app.inject({ method: 'GET', url: '/v1/painel/resultados?periodo=5', headers: AUTH })).statusCode).toBe(400);
  });

  it('Motor 02: fila de auditoria, diagnóstico B/C/D, oportunidade e bloqueio para o Neo', async () => {
    const comSite = candidata({
      nome_fantasia: 'Clínica Com Site', identificadores: [{ fonte: 'osm', valor: 'node/980' }],
      contatos: [{ tipo: 'telefone', valor: '(61) 99222-1100', publico_comercial: true, evidencia_ref: 'osm1' }],
      verificacoes: { ...verificacoesSemSite, V4: { status: 'site_encontrado', url: 'https://clinicacomsite.com.br/', acessivel: true } },
    });
    await ingest([comSite]);
    const [p] = await sql`select e.id, p.classificacao, p.url_site from empresa e join presenca_digital p on p.empresa_id = e.id where e.nome_fantasia = 'Clínica Com Site'`;
    expect(p).toMatchObject({ classificacao: 'SITE_EXISTENTE', url_site: 'https://clinicacomsite.com.br/' });
    const empresaId = p!.id as string;
    expect((await sql`select count(*)::int as n from oportunidade where empresa_id = ${empresaId}`)[0]!.n).toBe(0); // sem auditoria, sem oportunidade

    const reservar = async () => (await app.inject({ method: 'POST', url: '/v1/auditorias/reservar', headers: AUTH, payload: { limite: 5 } })).json();
    const r1 = await reservar();
    expect(r1.itens).toHaveLength(1);
    expect(r1.itens[0]).toMatchObject({ empresa_id: empresaId, url: 'https://clinicacomsite.com.br/', tentativas: 1, motivo: 'novo' });
    expect((await reservar()).itens).toHaveLength(0); // já reservada

    // falha temporária: volta para a fila mais tarde
    const f = await app.inject({ method: 'POST', url: `/v1/auditorias/${empresaId}/falha`, headers: AUTH, payload: { erro: 'PageSpeed: 429' } });
    expect(new Date(f.json().proxima_tentativa).getTime()).toBeGreaterThan(Date.now() + 10 * 60_000);
    expect((await reservar()).itens).toHaveLength(0);
    // "auditar de novo" no painel fura a fila
    await app.inject({ method: 'POST', url: `/v1/empresas/${empresaId}/auditar`, headers: AUTH });
    expect((await reservar()).itens[0]).toMatchObject({ motivo: 'manual', tentativas: 1 });

    const achado = (codigo: string, gravidade: string) => ({ codigo, gravidade, titulo: codigo, detalhe: 'x', pagina: 'https://clinicacomsite.com.br/', evidencia: 'y', recomendacao: 'z', servico: 'reformulação do site' });
    const diag = {
      motor: 'audit@0.1.0', empresa_id: empresaId, url: 'https://clinicacomsite.com.br/', url_final: 'https://clinicacomsite.com.br/',
      executada_em: new Date().toISOString(),
      psi: { mobile: { estrategia: 'mobile', desempenho: 21, seo: 70, acessibilidade: 80, boas_praticas: 75, lcp_ms: 7000, cls: 0.2, tbt_ms: 900, viewport_ok: false, https_ok: true, url_final: null, screenshot: 'data:image/jpeg;base64,AAAA' }, desktop: null },
      paginas: [{ url: 'https://clinicacomsite.com.br/', status: 200 }],
      achados: [achado('muito_lento_celular', 'grave'), achado('sem_versao_celular', 'grave'), achado('sem_atendimento_automatico', 'oportunidade')],
      pontos_positivos: [{ codigo: 'https', titulo: 'Conexão segura', detalhe: 'ok' }],
      resumo: 'Site desatualizado: muito lento no celular e não está adaptado para celular.',
      servicos_recomendados: ['reformulação do site'], classe: 'D', // classe errada de propósito: a Central recalcula
      sinais: { viewport: false },
    };
    const res = await app.inject({ method: 'POST', url: '/v1/auditorias', headers: AUTH, payload: diag });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ classe: 'B', oportunidade: 'B' });
    const [op] = await sql`select id, tipo, status, lead_score from oportunidade where empresa_id = ${empresaId}`;
    expect(op).toMatchObject({ tipo: 'B', status: 'nova' });
    const ficha = (await app.inject({ method: 'GET', url: `/v1/empresas/${empresaId}`, headers: AUTH })).json();
    expect(ficha.auditorias[0]).toMatchObject({ classe: 'B', resumo: diag.resumo, screenshots: ['data:image/jpeg;base64,AAAA'] });
    expect(ficha.auditorias[0].psi.mobile.screenshot).toBeNull(); // o print fica só em screenshots
    expect(ficha.auditoria_pedido).toBeNull();
    expect(ficha.validacao.fontes).toEqual(expect.arrayContaining(['pagespeed', 'crawler']));
    expect((await reservar()).itens).toHaveLength(0); // auditada há menos de 90 dias

    // o Neo também aborda B/C/D
    const apr = await app.inject({ method: 'PATCH', url: `/v1/oportunidades/${op!.id}`, headers: AUTH, payload: { status: 'aprovada_para_contato' } });
    expect(apr.statusCode).toBe(200);
    expect(apr.json().status).toBe('aprovada_para_contato');
    await app.inject({ method: 'PATCH', url: `/v1/oportunidades/${op!.id}`, headers: AUTH, payload: { status: 'revisada' } });
    const lote = await app.inject({ method: 'POST', url: '/v1/oportunidades/status-em-lote', headers: AUTH, payload: { ids: [op!.id], status: 'aprovada_para_contato' } });
    expect(lote.json()).toEqual({ atualizadas: 1, sem_whatsapp: 0 });
    expect((await app.inject({ method: 'POST', url: '/v1/auditorias', headers: AUTH, payload: { ...diag, motor: 'x' } })).statusCode).toBe(400);
  });

  it('não deixa criar a mesma busca enquanto outra igual está ativa', async () => {
    const corpo = { uf: 'DF', cidade: 'Taguatinga', segmento: 'clinica_medica', bairros: ['Centro', 'Norte'] };
    const a = await app.inject({ method: 'POST', url: '/v1/buscas', headers: AUTH, payload: corpo });
    expect(a.statusCode).toBe(201);
    const b = await app.inject({ method: 'POST', url: '/v1/buscas', headers: AUTH,
      payload: { ...corpo, cidade: 'TAGUATINGA ', bairros: ['norte', 'Centro'], quantidade_desejada: 50 } });
    expect(b.statusCode).toBe(409);
    expect(b.json().busca_id).toBe(a.json().id);
    const outra = await app.inject({ method: 'POST', url: '/v1/buscas', headers: AUTH, payload: { ...corpo, bairros: ['Sul'] } });
    expect(outra.statusCode).toBe(201);
    await app.inject({ method: 'POST', url: `/v1/buscas/${a.json().id}/cancelar`, headers: AUTH });
    await app.inject({ method: 'POST', url: `/v1/buscas/${outra.json().id}/cancelar`, headers: AUTH });
    expect((await app.inject({ method: 'POST', url: '/v1/buscas', headers: AUTH, payload: corpo })).statusCode).toBe(201);
  });

  it('cancela busca em andamento e o motor não a reativa', async () => {
    const criada = (await app.inject({ method: 'POST', url: '/v1/buscas', headers: AUTH,
      payload: { uf: 'DF', cidade: 'Brasília', segmento: 'clinica_odontologica' } })).json();
    await app.inject({ method: 'PATCH', url: `/v1/buscas/${criada.id}`, headers: AUTH, payload: { status: 'executando', total_celulas: 10 } });
    const c = await app.inject({ method: 'POST', url: `/v1/buscas/${criada.id}/cancelar`, headers: AUTH });
    expect(c.json().status).toBe('cancelada');
    const motor = await app.inject({ method: 'PATCH', url: `/v1/buscas/${criada.id}`, headers: AUTH, payload: { status: 'concluida', concluidas: 3 } });
    expect(motor.json()).toMatchObject({ status: 'cancelada', concluidas: 3 });
    expect((await app.inject({ method: 'POST', url: `/v1/buscas/${criada.id}/cancelar`, headers: AUTH })).statusCode).toBe(409);
  });

  it('exclui a busca sem apagar as empresas encontradas', async () => {
    const id = (await app.inject({ method: 'POST', url: '/v1/buscas', headers: AUTH,
      payload: { uf: 'GO', cidade: 'Goiânia', segmento: 'academia' } })).json().id as string;
    const [emp] = await sql`insert into empresa (nome_fantasia, nome_normalizado) values ('Academia Teste', 'academia teste') returning id`;
    await sql`insert into busca_resultado (busca_id, chave, empresa_id, acao) values (${id}, 'teste:1', ${emp!.id}, 'criada')`;
    const [antes] = await sql`select count(*)::int as n from empresa`;
    await sql`update busca set status = 'executando' where id = ${id}`;
    expect((await app.inject({ method: 'DELETE', url: `/v1/buscas/${id}`, headers: AUTH })).statusCode).toBe(409);
    await sql`update busca set status = 'concluida' where id = ${id}`;
    expect((await app.inject({ method: 'DELETE', url: `/v1/buscas/${id}`, headers: AUTH })).statusCode).toBe(204);
    const [depois] = await sql`select count(*)::int as n from empresa`;
    expect(depois!.n).toBe(antes!.n);
    expect((await sql`select 1 from busca_resultado where busca_id = ${id}`).length).toBe(0);
    expect((await app.inject({ method: 'GET', url: `/v1/buscas/${id}`, headers: AUTH })).statusCode).toBe(404);
  });

  it('lista bairros da cidade para o seletor da nova busca', async () => {
    await sql`insert into receita.estabelecimento (cnpj, cnpj_basico, matriz, situacao, cnae_principal, uf, municipio_codigo, municipio_nome, bairro, bairro_normalizado, referencia)
      values ('99000000000101','99000000',true,'ATIVA','8630504','DF','9701','BRASILIA','GUARA II','guara ii','t'),
             ('99000000000102','99000000',true,'ATIVA','8630504','DF','9701','BRASILIA','GUARA II','guara ii','t'),
             ('99000000000103','99000000',true,'ATIVA','8630504','DF','9701','BRASILIA','SETOR DE INDUSTRIAS','setor de industrias','t'),
             ('99000000000104','99000000',true,'BAIXADA','8630504','DF','9701','BRASILIA','LAGO SUL','lago sul','t'),
             ('99000000000105','99000000',true,'ATIVA','4520001','DF','9701','BRASILIA','NOROESTE','noroeste','t')
      on conflict do nothing`;
    const r = await app.inject({ method: 'GET', url: '/v1/bairros?uf=DF&cidade=Bras%C3%ADlia&segmento=clinica_odontologica', headers: AUTH });
    const nomes = r.json().bairros.map((b: { nome: string; total: number }) => `${b.nome}:${b.total}`);
    expect(nomes).toContain('Guara II:2');
    expect(nomes).toContain('Setor de Industrias:1');
    expect(nomes.some((n: string) => n.startsWith('Lago Sul') || n.startsWith('Noroeste'))).toBe(false);
    expect((await app.inject({ method: 'GET', url: '/v1/bairros?uf=DF', headers: AUTH })).statusCode).toBe(400);
    await sql`delete from receita.estabelecimento where cnpj like '99000000%'`;
  });

  it('nova busca sem bairro: sorteia um da cidade ainda não pesquisado para o segmento', async () => {
    await sql`truncate receita.estabelecimento, motor.empresa_processada`;
    await sql`insert into receita.estabelecimento (cnpj, cnpj_basico, matriz, situacao, cnae_principal, uf, municipio_codigo, municipio_nome, bairro, bairro_normalizado, referencia)
      values ('96000000000101','96000000',true,'ATIVA','8630504','DF','9701','BRASILIA','GUARA II','guara ii','t'),
             ('96000000000102','96000000',true,'ATIVA','8630504','DF','9701','BRASILIA','ASA NORTE','asa norte','t'),
             ('96000000000103','96000000',true,'ATIVA','8630504','DF','9701','BRASILIA','TAGUATINGA NORTE','taguatinga norte','t'),
             ('96000000000104','96000000',true,'ATIVA','8630504','DF','9701','BRASILIA','LAGO SUL','lago sul','t'),
             ('96000000000105','96000000',true,'ATIVA','9313100','DF','9701','BRASILIA','CRUZEIRO','cruzeiro','t'),
             ('96000000000106','96000000',true,'ATIVA','8630504','GO','9373','GOIANIA','SETOR BUENO','setor bueno','t')`;
    // Taguatinga já pesquisada (cobre Taguatinga Norte); Lago Sul já verificado; Asa Norte pesquisada só para outro segmento
    await sql`insert into busca (filtros, status) values
      (${sql.json({ uf: 'DF', cidade: 'Brasilia', segmento: 'clinica_odontologica', bairros: ['Taguatinga'] } as never)}, 'concluida'),
      (${sql.json({ uf: 'DF', cidade: 'Brasília', segmento: 'academia', bairros: ['Asa Norte'] } as never)}, 'concluida')`;
    await sql`insert into motor.empresa_processada (cnpj, processado_em, resultado) values ('96000000000104', now(), '{}')`;
    const criar = (extra: Record<string, unknown> = {}) => app.inject({ method: 'POST', url: '/v1/buscas', headers: AUTH,
      payload: { uf: 'DF', cidade: 'Brasília', segmento: 'clinica_odontologica', quantidade_desejada: 50, sortear_bairro: true, ...extra } });

    // dois cliques: um bairro por busca, sem repetir
    const [a, b] = await Promise.all([criar(), criar()]);
    expect([a.statusCode, b.statusCode]).toEqual([201, 201]);
    expect([...a.json().bairros, ...b.json().bairros].sort()).toEqual(['Asa Norte', 'Guara II']);
    const [salva] = await sql`select filtros, criado_por from busca where id = ${a.json().id}`;
    expect(salva!.filtros.bairros).toEqual(a.json().bairros);
    expect(salva!.filtros.quantidade_desejada).toBe(50);
    expect(salva!.filtros).not.toHaveProperty('sortear_bairro');
    expect(salva!.criado_por).toBe('teste');

    // todos pesquisados: volta ao que ainda tem empresa nova, menos os em andamento; depois não sobra nada
    expect((await criar()).json().bairros).toEqual(['Taguatinga Norte']);
    const fim = await criar();
    expect(fim.statusCode).toBe(409);
    expect(fim.json().erro).toContain('Não sobrou bairro');

    // bairro marcado continua valendo, e sem o sorteio a busca é da cidade inteira
    const marcada = await criar({ bairros: ['Lago Sul'] });
    const inteira = await criar({ sortear_bairro: undefined });
    const f = async (id: string) => (await sql`select filtros from busca where id = ${id}`)[0]!.filtros.bairros;
    expect(await f(marcada.json().id)).toEqual(['Lago Sul']);
    expect(await f(inteira.json().id)).toEqual([]);
    await sql`truncate receita.estabelecimento, motor.empresa_processada`;
  });

  it('busca automática: com "A revisar" sem WhatsApp, sorteia nicho e bairros ainda não pesquisados', async () => {
    await sql`truncate receita.estabelecimento, motor.empresa_processada`;
    await sql`delete from neo.config where chave like 'busca_auto_%'`;
    await sql`insert into receita.estabelecimento (cnpj, cnpj_basico, matriz, situacao, cnae_principal, uf, municipio_codigo, municipio_nome, bairro, bairro_normalizado, referencia)
      values ('98000000000101','98000000',true,'ATIVA','8630504','DF','9701','BRASILIA','GUARA II','guara ii','t'),
             ('98000000000102','98000000',true,'ATIVA','8630504','DF','9701','BRASILIA','ASA NORTE','asa norte','t'),
             ('98000000000103','98000000',true,'ATIVA','8630504','DF','9701','BRASILIA','TAGUATINGA','taguatinga','t'),
             ('98000000000104','98000000',true,'ATIVA','8630504','DF','9701','BRASILIA','LAGO SUL','lago sul','t'),
             ('98000000000105','98000000',true,'BAIXADA','8630504','DF','9701','BRASILIA','SOBRADINHO','sobradinho','t')`;
    // Asa Norte já pesquisada para clínicas odontológicas; Lago Sul só tem empresa já verificada pelo motor
    await sql`insert into busca (filtros, status) values (${sql.json({ uf: 'DF', cidade: 'Brasilia', segmento: 'clinica_odontologica', bairros: ['Asa Norte'] } as never)}, 'concluida')`;
    await sql`insert into motor.empresa_processada (cnpj, processado_em, resultado) values ('98000000000104', now(), '{}')`;
    const auto = () => app.inject({ method: 'POST', url: '/v1/buscas/automatica', headers: AUTH });

    // "A revisar" com empresa com WhatsApp: não busca
    await ingest([candidata({ contatos: [{ tipo: 'telefone', valor: '(61) 99876-5432', publico_comercial: true, evidencia_ref: 'osm1' }] })]);
    const [op] = await sql`select o.status from oportunidade o`;
    expect(['nova', 'revisada']).toContain(op!.status);
    const r1 = await auto();
    expect(r1.statusCode).toBe(200);
    expect(r1.json().criada).toBeNull();
    expect(r1.json().motivo).toContain('A revisar');

    // Esvaziou: cria uma busca com os bairros que faltam (Guará II e Taguatinga), marcada como automática
    await sql`update oportunidade set status = 'abordada'`;
    const r2 = await auto();
    expect(r2.statusCode).toBe(201);
    const c = r2.json().criada;
    expect(c.segmento).toBe('clinica_odontologica');
    expect([...c.bairros].sort()).toEqual(['Guara II', 'Taguatinga']);
    expect(c.quantidade).toBe(2);
    const [b] = await sql`select criado_por, status, filtros from busca where id = ${c.id}`;
    expect(b!.criado_por).toBe('auto');
    expect(b!.status).toBe('planejada');
    expect(b!.filtros.cidade).toBe('Brasilia');

    // Com busca rodando, não cria outra; depois que termina, sem bairro novo volta aos pesquisados com empresas pendentes
    expect((await auto()).json().motivo).toContain('rodando');
    await sql`update busca set status = 'concluida'`;
    const rr = (await auto()).json();
    expect([...rr.criada.bairros].sort()).toEqual(['Asa Norte', 'Guara II', 'Taguatinga']);
    await sql`update busca set status = 'concluida'`;
    await sql`insert into motor.empresa_processada (cnpj, processado_em, resultado)
              select cnpj, now(), '{}' from receita.estabelecimento where cnpj like '98%' on conflict do nothing`;
    expect((await auto()).json().motivo).toContain('já foram verificadas');

    // Limite por dia e desligar
    await sql`insert into receita.estabelecimento (cnpj, cnpj_basico, matriz, situacao, cnae_principal, uf, municipio_codigo, municipio_nome, bairro, bairro_normalizado, referencia)
      values ('98000000000106','98000000',true,'ATIVA','9313100','DF','9701','BRASILIA','CRUZEIRO','cruzeiro','t')`;
    await sql`insert into neo.config (chave, valor, descricao) values ('busca_auto_diaria', '2', 't')`;
    expect((await auto()).json().motivo).toContain('limite');
    await sql`update neo.config set valor = '0' where chave = 'busca_auto_diaria'`; // 0 = sem teto
    const r3 = (await auto()).json();
    expect(r3.criada.segmento).toBe('academia');
    expect(r3.criada.bairros).toEqual(['Cruzeiro']);

    // Junta bairros até chegar na quantidade (bairro grande tende a sair primeiro)
    await sql`update busca set status = 'concluida'`;
    await sql`insert into receita.estabelecimento (cnpj, cnpj_basico, matriz, situacao, cnae_principal, uf, municipio_codigo, municipio_nome, bairro, bairro_normalizado, referencia)
      select '9700000000' || lpad(g::text, 4, '0'), '97000000', true, 'ATIVA', '6920601', 'DF', '9701', 'BRASILIA',
             case when g <= 40 then 'CEILANDIA' when g <= 45 then 'GAMA' else 'VARJAO' end,
             case when g <= 40 then 'ceilandia' when g <= 45 then 'gama' else 'varjao' end, 't'
        from generate_series(1, 47) g`;
    await sql`insert into neo.config (chave, valor, descricao) values ('busca_auto_quantidade', '42', 't')`;
    const r4 = (await auto()).json();
    expect(r4.criada.segmento).toBe('contabilidade');
    expect(r4.criada.quantidade).toBe(42);
    expect(r4.criada.bairros).toContain('Ceilandia');
    expect(r4.criada.bairros.length).toBeGreaterThanOrEqual(2);

    await sql`delete from neo.config where chave like 'busca_auto_%'`;
    await sql`truncate receita.estabelecimento, motor.empresa_processada`;
  });

  it('bloqueia o IP depois de 5 senhas erradas', async () => {
    const { criarLimitadorLogin } = await import('../src/app.ts');
    const l = criarLimitadorLogin(5, 60_000);
    for (let i = 0; i < 4; i++) l.errou('1.1.1.1');
    expect(l.bloqueado('1.1.1.1')).toBe(0);
    l.errou('1.1.1.1');
    expect(l.bloqueado('1.1.1.1')).toBeGreaterThan(0);
    expect(l.bloqueado('2.2.2.2')).toBe(0);
    l.acertou('1.1.1.1');
    expect(l.bloqueado('1.1.1.1')).toBe(0);
  });

  it('serve ícone, fontes e tema do painel', async () => {
    const icone = await app.inject({ method: 'GET', url: '/painel/icone.svg' });
    expect(icone.headers['content-type']).toContain('image/svg+xml');
    const fonte = await app.inject({ method: 'GET', url: '/painel/fontes/archivo-latin-standard-normal.woff2' });
    expect(fonte.statusCode).toBe(200);
    expect(fonte.headers['content-type']).toBe('font/woff2');
    expect((await app.inject({ method: 'GET', url: '/painel/fontes/..%2F..%2Fpackage.json' })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/painel/tema.js' })).statusCode).toBe(200);
  });

  it('precificação: catálogo com faixa e fonte, preço editável, serviço avulso e oportunidades abertas', async () => {
    await sql`delete from servico where chave is null`;
    const lista = (await app.inject({ method: 'GET', url: '/v1/servicos', headers: AUTH })).json();
    // os 5 produtos do site da IONEXT, na ordem do site
    expect([...new Set(lista.map((s: { categoria: string }) => s.categoria))]).toEqual(['atendimento', 'agendamento', 'acompanhamento', 'dashboards', 'sites']);
    expect(lista.filter((s: { categoria: string }) => s.categoria === 'sites').map((s: { chave: string }) => s.chave))
      .toEqual(['landing_page', 'site_institucional', 'manutencao_site']);
    // agente de IA em módulos: o simples é a base e cada função a mais soma à mensalidade
    const simples = lista.find((s: { chave: string }) => s.chave === 'agente_ia_simples');
    expect(simples).toMatchObject({ preco: 400, cobranca: 'mensal', categoria: 'atendimento' });
    const funcoes = lista.filter((s: { chave: string | null }) => s.chave?.startsWith('func_'));
    expect(funcoes.map((s: { chave: string }) => s.chave)).toEqual(expect.arrayContaining(['func_agendamento', 'func_followup']));
    expect(funcoes.every((s: { cobranca: string; preco: number }) => s.cobranca === 'mensal' && s.preco > 0)).toBe(true);
    expect(lista.some((s: { chave: string }) => ['agente_ia_mensal', 'agendamento_mensal', 'acompanhamento_mensal', 'agente_ia_implantacao', 'agendamento_implantacao', 'acompanhamento_implantacao'].includes(s.chave))).toBe(false);
    for (const s of lista.filter((x: { chave: string | null }) => !x.chave?.startsWith('func_'))) {
      // todo serviço do catálogo inicial tem faixa de mercado com fonte; o preço da IONEXT começa dentro dela
      expect(s.fontes.length).toBeGreaterThan(0);
      expect(s.fontes.every((f: { url: string }) => /^https:\/\//.test(f.url))).toBe(true);
      expect(s.preco).toBeGreaterThanOrEqual(s.faixa_min);
      expect(s.preco).toBeLessThanOrEqual(s.faixa_max);
    }
    const lp = lista.find((s: { chave: string }) => s.chave === 'landing_page');
    const novo = await app.inject({ method: 'PATCH', url: `/v1/servicos/${lp.id}`, headers: AUTH, payload: { preco: 2800 } });
    expect(novo.json()).toMatchObject({ preco: 2800, faixa_min: 900, faixa_max: 5000 });
    // a faixa de mercado não muda pelo painel
    expect((await app.inject({ method: 'PATCH', url: `/v1/servicos/${lp.id}`, headers: AUTH, payload: { faixa_min: 1 } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'PATCH', url: `/v1/servicos/${lp.id}`, headers: AUTH, payload: { preco: -1 } })).statusCode).toBe(400);
    await app.inject({ method: 'PATCH', url: `/v1/servicos/${lp.id}`, headers: AUTH, payload: { preco: lp.preco } });

    const criado = await app.inject({ method: 'POST', url: '/v1/servicos', headers: AUTH, payload: { nome: 'Cardápio digital', cobranca: 'mensal', unidade: 'mes', preco: 90 } });
    expect(criado.statusCode).toBe(201);
    expect(criado.json()).toMatchObject({ nome: 'Cardápio digital', categoria: 'avulso', faixa_min: null, fontes: [] });
    await app.inject({ method: 'PATCH', url: `/v1/servicos/${criado.json().id}`, headers: AUTH, payload: { ativo: false } });
    const ativos = (await app.inject({ method: 'GET', url: '/v1/servicos', headers: AUTH })).json();
    expect(ativos.some((s: { nome: string }) => s.nome === 'Cardápio digital')).toBe(false);
    await sql`delete from servico where chave is null`;

    await ingest([candidata()]);
    const [op] = await sql`select id from oportunidade`;
    await sql`update oportunidade set status = 'respondeu' where id = ${op!.id}`;
    const abertas = (await app.inject({ method: 'GET', url: '/v1/painel/oportunidades-abertas?busca=sorr', headers: AUTH })).json();
    expect(abertas).toHaveLength(1);
    expect(abertas[0]).toMatchObject({ id: op!.id, status: 'respondeu' });
    expect((await app.inject({ method: 'GET', url: '/v1/painel/oportunidades-abertas?busca=%25zzz', headers: AUTH })).json()).toEqual([]);
  });

  it('não contatar pela ficha: bloqueia CNPJ e contatos, descarta, registra e a ficha mostra o bloqueio', async () => {
    await ingest([candidata()]);
    const [emp] = await sql`select id, cnpj from empresa`;
    const [op] = await sql`select id from oportunidade`;
    await sql`update oportunidade set status = 'aprovada_para_contato' where id = ${op!.id}`;
    expect((await app.inject({ method: 'GET', url: `/v1/empresas/${emp!.id}`, headers: AUTH })).json().nao_contatar).toEqual([]);

    const r = await app.inject({ method: 'POST', url: `/v1/empresas/${emp!.id}/nao-contatar`, headers: AUTH, payload: { motivo: 'pediu no WhatsApp' } });
    expect(r.statusCode).toBe(201);
    const corpo = r.json();
    expect(corpo.oportunidades_descartadas).toBe(1);
    if (emp!.cnpj) expect(corpo.bloqueados.map((b: { chave: string }) => b.chave)).toContain('cnpj');
    expect(corpo.bloqueados.some((b: { chave: string }) => b.chave === 'telefone')).toBe(true);
    const [depois] = await sql`select status from oportunidade where id = ${op!.id}`;
    expect(depois!.status).toBe('descartada');
    const [nota] = await sql`select resumo from interacao where oportunidade_id = ${op!.id} order by registrado_em desc limit 1`;
    expect(nota!.resumo).toContain('Não contatar: pediu no WhatsApp');

    const ficha = (await app.inject({ method: 'GET', url: `/v1/empresas/${emp!.id}`, headers: AUTH })).json();
    expect(ficha.nao_contatar.length).toBe(corpo.bloqueados.length);
    expect(ficha.nao_contatar[0]).toMatchObject({ motivo: 'pediu no WhatsApp' });
    // não volta em buscas
    const de_novo = (await ingest([candidata()])).json().resultados[0];
    expect(de_novo.acao).toBe('bloqueada_opt_out');
    // repetir não quebra (idempotente)
    expect((await app.inject({ method: 'POST', url: `/v1/empresas/${emp!.id}/nao-contatar`, headers: AUTH, payload: {} })).statusCode).toBe(201);
    expect((await app.inject({ method: 'POST', url: `/v1/empresas/00000000-0000-4000-8000-000000000000/nao-contatar`, headers: AUTH, payload: {} })).statusCode).toBe(404);
  });

  it('demandas: cria (com e sem cliente da base), move no quadro, conclui, checklist, notas, arquiva e apaga', async () => {
    await sql`truncate demanda cascade`;
    await ingest([candidata()]);
    const [emp] = await sql`select id, nome_fantasia from empresa`;
    const post = (payload: Record<string, unknown>) => app.inject({ method: 'POST', url: '/v1/demandas', headers: AUTH, payload });

    const site = await post({ titulo: 'Criar o site', tipo: 'sites', empresa_id: emp!.id, prazo: '2026-12-01', valor: 2500,
      checklist: [{ texto: 'Briefing' }, { texto: 'Layout' }] });
    expect(site.statusCode).toBe(201);
    expect(site.json()).toMatchObject({ status: 'a_fazer', empresa_nome: emp!.nome_fantasia, prazo: '2026-12-01', valor: 2500,
      checklist: [{ texto: 'Briefing', feito: false }, { texto: 'Layout', feito: false }] });
    const interna = await post({ titulo: 'Gravar vídeo do Neo', tipo: 'interno', cliente_nome: 'IONEXT', projeto: 'Neo', prazo: '2026-11-20' });
    expect(interna.json()).toMatchObject({ empresa_id: null, cliente_nome: 'IONEXT', projeto: 'Neo', prioridade: 'media' });
    expect(site.json().projeto).toBeNull();
    // projetos já usados (sugestões do campo Projeto); vazio no PATCH limpa
    expect((await app.inject({ method: 'GET', url: '/v1/demandas/projetos', headers: AUTH })).json()).toEqual(['Neo']);
    expect((await app.inject({ method: 'PATCH', url: `/v1/demandas/${site.json().id}`, headers: AUTH, payload: { projeto: 'Site IONEXT' } })).json())
      .toMatchObject({ projeto: 'Site IONEXT' });
    expect((await app.inject({ method: 'PATCH', url: `/v1/demandas/${site.json().id}`, headers: AUTH, payload: { projeto: '' } })).json())
      .toMatchObject({ projeto: null });
    await post({ titulo: 'Ajustar logo', prioridade: 'baixa', prazo: '2026-11-18' });
    await post({ titulo: 'Corrigir formulário', prioridade: 'alta', prazo: '2026-12-10' });
    // ordem na coluna: prioridade (alta → baixa) e, dentro dela, o vencimento mais próximo
    const quadro = (await app.inject({ method: 'GET', url: '/v1/demandas', headers: AUTH })).json();
    expect(quadro.map((d: { titulo: string }) => d.titulo)).toEqual(['Corrigir formulário', 'Gravar vídeo do Neo', 'Criar o site', 'Ajustar logo']);
    await sql`delete from demanda where titulo in ('Ajustar logo', 'Corrigir formulário')`;

    // vencimento é obrigatório ao criar e não pode ser apagado depois
    expect((await post({ titulo: 'Sem data' })).statusCode).toBe(400);
    expect((await post({ titulo: '', prazo: '2026-12-01' })).statusCode).toBe(400);
    expect((await post({ titulo: 'x', prazo: '2026-12-01', empresa_id: '00000000-0000-4000-8000-000000000000' })).statusCode).toBe(422);
    expect((await app.inject({ method: 'PATCH', url: `/v1/demandas/${interna.json().id}`, headers: AUTH, payload: { prazo: null } })).statusCode).toBe(400);

    const id = site.json().id;
    const patch = (payload: Record<string, unknown>) => app.inject({ method: 'PATCH', url: `/v1/demandas/${id}`, headers: AUTH, payload });
    expect((await patch({ status: 'andamento', checklist: [{ texto: 'Briefing', feito: true }, { texto: 'Layout', feito: false }] })).json())
      .toMatchObject({ status: 'andamento', concluida_em: null, checklist: [{ feito: true }, { feito: false }] });
    const feita = (await patch({ status: 'concluida' })).json();
    expect(feita.concluida_em).not.toBeNull();
    expect((await patch({ status: 'aguardando' })).json().concluida_em).toBeNull();
    expect((await patch({ status: 'inexistente' })).statusCode).toBe(400);

    const nota = await app.inject({ method: 'POST', url: `/v1/demandas/${id}/notas`, headers: AUTH, payload: { texto: 'Cliente mandou as fotos' } });
    expect(nota.statusCode).toBe(201);
    const detalhe = (await app.inject({ method: 'GET', url: `/v1/demandas/${id}`, headers: AUTH })).json();
    expect(detalhe).toMatchObject({ notas: 1, lista_notas: [{ texto: 'Cliente mandou as fotos' }] });
    // demandas da empresa (para a ficha)
    expect((await app.inject({ method: 'GET', url: `/v1/demandas?empresa_id=${emp!.id}`, headers: AUTH })).json()).toHaveLength(1);

    await patch({ arquivada: true });
    expect((await app.inject({ method: 'GET', url: '/v1/demandas', headers: AUTH })).json()).toHaveLength(1);
    expect((await app.inject({ method: 'DELETE', url: `/v1/demandas/${interna.json().id}`, headers: AUTH })).statusCode).toBe(204);
    expect((await app.inject({ method: 'GET', url: '/v1/demandas', headers: AUTH })).json()).toHaveLength(0);
  });

  it('calendário: junta demandas, reuniões do funil e compromissos; Google Agenda espelhado pela função do Jarvis', async () => {
    await sql`truncate demanda, compromisso cascade`;
    await ingest([candidata()]);
    const [emp] = await sql`select id from empresa`;
    await sql`update oportunidade set status = 'reuniao', reuniao_em = '2026-12-03T14:00:00-03:00' where empresa_id = ${emp!.id}`;
    const req = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: unknown) =>
      app.inject({ method, url, headers: AUTH, ...(payload ? { payload } : {}) });
    await req('POST', '/v1/demandas', { titulo: 'Entregar site', prazo: '2026-12-05' });
    await req('POST', '/v1/demandas', { titulo: 'Fora do mês', prazo: '2027-02-01' });

    const novo = await req('POST', '/v1/compromissos', { titulo: 'Reunião com contador', inicio: '2026-12-02T10:00:00-03:00', fim: '2026-12-02T11:00:00-03:00' });
    expect(novo.statusCode).toBe(201);
    expect(novo.json()).toMatchObject({ tipo: 'reuniao', origem: 'painel', dia_inteiro: false });
    expect((await req('POST', '/v1/compromissos', { titulo: 'x', inicio: '2026-12-02T10:00:00-03:00', fim: '2026-12-02T09:00:00-03:00' })).statusCode).toBe(422);
    expect((await req('PATCH', `/v1/compromissos/${novo.json().id}`, { fim: '2026-12-02T09:00:00-03:00' })).statusCode).toBe(422);
    expect((await req('PATCH', `/v1/compromissos/${novo.json().id}`, { local: 'Escritório', tipo: 'compromisso' })).json())
      .toMatchObject({ local: 'Escritório', tipo: 'compromisso' });

    // Google Agenda → painel: cria, atualiza pelo id e cancela o que sumiu da janela
    const sinc = async (eventos: unknown[]) => (await sql`
      select jarvis.sincronizar_agenda(${sql.json(eventos as never)}, '2026-12-01T00:00:00-03:00', '2027-01-01T00:00:00-03:00') as r`)[0]!.r;
    expect(await sinc([
      { id: 'g1', titulo: 'Dentista', inicio: '2026-12-04T08:00:00-03:00', fim: '2026-12-04T09:00:00-03:00' },
      { id: 'g2', titulo: 'Feriado', inicio: '2026-12-08T00:00:00-03:00', dia_inteiro: true },
    ])).toMatchObject({ ok: true, recebidos: 2, cancelados: 0 });
    expect(await sinc([{ id: 'g1', titulo: 'Dentista (remarcado)', inicio: '2026-12-04T15:00:00-03:00' }])).toMatchObject({ recebidos: 1, cancelados: 1 });

    const cal = (await req('GET', '/v1/calendario?de=2026-11-30&ate=2027-01-03')).json();
    expect(cal.demandas.map((d: { titulo: string }) => d.titulo)).toEqual(['Entregar site']);
    expect(cal.reunioes).toHaveLength(1);
    expect(cal.reunioes[0]).toMatchObject({ empresa_id: emp!.id, status: 'reuniao' });
    expect(cal.compromissos.map((c: { titulo: string }) => c.titulo)).toEqual(['Reunião com contador', 'Dentista (remarcado)']);
    const [g] = cal.compromissos.filter((c: { origem: string }) => c.origem === 'google');
    // os do Google são só leitura no painel
    expect((await req('PATCH', `/v1/compromissos/${g.id}`, { titulo: 'x' })).statusCode).toBe(409);
    expect((await req('DELETE', `/v1/compromissos/${g.id}`)).statusCode).toBe(409);

    expect((await req('DELETE', `/v1/compromissos/${novo.json().id}`)).statusCode).toBe(204);
    expect((await req('GET', '/v1/calendario?de=2026-11-30&ate=2027-01-03')).json().compromissos).toHaveLength(1);
    expect((await req('GET', '/v1/calendario?de=2026-12-10&ate=2026-12-01')).statusCode).toBe(400);
    expect((await req('GET', '/v1/calendario?de=2026-01-01&ate=2026-12-31')).statusCode).toBe(400);
  });

  it('orçamento → contrato: só aprovado gera; lista o que falta; gera .docx e PDF com os dados do orçamento', async () => {
    await sql`update ionext_dados set razao_social = null, cnpj = null, endereco = null, cidade = null, uf = null,
                                      representante_nome = null, foro_cidade = null, foro_uf = null where id = 1`;
    await ingest([candidata()]);
    const [emp] = await sql`select id from empresa`;
    const [op] = await sql`select id from oportunidade where empresa_id = ${emp!.id}`;
    const [serv] = await sql`select id from servico where chave = 'site_institucional'`;
    const req = (method: 'GET' | 'POST' | 'PATCH' | 'PUT', url: string, payload?: unknown) =>
      app.inject({ method, url, headers: AUTH, ...(payload ? { payload: payload as Record<string, unknown> } : {}) });

    const criado = await req('POST', '/v1/orcamentos', {
      oportunidade_id: op!.id,
      itens: [{ servico_id: serv!.id, nome: 'Site institucional', cobranca: 'unico', unidade: 'projeto', preco: 5000, qtd: 1 },
              { nome: 'Taxa de manutenção do site', cobranca: 'mensal', unidade: 'mes', preco: 250, qtd: 1 }],
      desconto: { tipo: 'pct', valor: 10, mensal: false },
    });
    expect(criado.statusCode).toBe(201);
    const orc = criado.json();
    // o servidor refaz a conta e copia a descrição do catálogo
    expect(orc).toMatchObject({ status: 'pendente', valor_unico: 5000, desconto_unico: 500, valor_mensal: 250, desconto_mensal: 0, contrato: null });
    expect(orc.itens[0].descricao).toMatch(/Site de 4 a 8 páginas/);

    // pendente: não gera
    const pend = await req('POST', `/v1/orcamentos/${orc.id}/contrato`);
    expect(pend.statusCode).toBe(409);
    expect(pend.json().erro).toMatch(/aprovado/);

    // aprovado sem os dados: fica aprovado e diz exatamente o que falta (não inventa)
    const ap = await req('POST', `/v1/orcamentos/${orc.id}/status`, { status: 'aprovado' });
    expect(ap.statusCode).toBe(200);
    expect(ap.json().orcamento.status).toBe('aprovado');
    const falta = ap.json().faltando.map((f: { grupo: string; campo: string }) => `${f.grupo}.${f.campo}`);
    expect(falta).toEqual(expect.arrayContaining(['ionext.razao_social', 'ionext.cnpj', 'contratante.documento', 'contratante.endereco',
      'contratante.representante_nome', 'orcamento.forma_pagamento', 'orcamento.condicao_pagamento', 'orcamento.vencimento_mensal',
      'orcamento.prazo_entrega_dias']));
    expect(falta).not.toContain('contratante.razao_social'); // veio do cadastro (Receita)
    expect((await req('POST', `/v1/orcamentos/${orc.id}/contrato`)).statusCode).toBe(422);

    // completa os dados
    expect((await req('PUT', '/v1/ionext-dados', { razao_social: 'IONEXT Tecnologia LTDA', cnpj: '11222333000181', endereco: 'SCS Quadra 2, Bloco C, sala 101',
      cidade: 'Brasília', uf: 'df', cep: '70300-902', email: 'contato@ionext.com.br', representante_nome: 'Luan Carvalho Ramos',
      representante_cargo: 'sócio-administrador' })).statusCode).toBe(200);
    const pat = await req('PATCH', `/v1/orcamentos/${orc.id}`, {
      forma_pagamento: 'PIX ou boleto bancário', condicao_pagamento: '50% na assinatura e 50% na entrega',
      vencimento_mensal: 10, prazo_entrega_dias: 30, fidelidade_meses: 12,
      contratante: { documento: '12.345.678/0001-95', endereco: 'SCLN 405, Bloco A, loja 10, Asa Norte', representante_nome: 'Maria Souza', representante_cpf: '12345678909' },
    });
    expect(pat.statusCode).toBe(200);
    expect(pat.json().faltando).toEqual([]);

    const g = await req('POST', `/v1/orcamentos/${orc.id}/contrato`);
    expect(g.statusCode).toBe(200);
    const corpo = g.json();
    expect(corpo.contrato).toMatchObject({ versao: 1 });
    expect(corpo.contrato.numero).toMatch(/^CT-\d{4}-\d{4}$/);
    expect(corpo.dados_usados.implantacao).toContain('4.500,00');
    expect(corpo.pontos_de_atencao.join(' ')).toMatch(/revisado por um advogado/);
    // gerar de novo cria nova versão do mesmo contrato
    expect((await req('POST', `/v1/orcamentos/${orc.id}/contrato`)).json().contrato.versao).toBe(2);

    const docx = await req('GET', `/v1/contratos/${corpo.contrato.id}/docx`);
    expect(docx.statusCode).toBe(200);
    expect(docx.headers['content-type']).toContain('wordprocessingml');
    expect(docx.rawPayload.subarray(0, 2).toString()).toBe('PK');
    const pdf = await req('GET', `/v1/contratos/${corpo.contrato.id}/pdf`);
    expect(pdf.statusCode).toBe(200);
    expect(pdf.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
    if (process.env.SALVAR_CONTRATO) {
      const fs = await import('node:fs');
      fs.writeFileSync(`${process.env.SALVAR_CONTRATO}.docx`, docx.rawPayload);
      fs.writeFileSync(`${process.env.SALVAR_CONTRATO}.pdf`, pdf.rawPayload);
    }

    // recusado: contrato deixa de ser baixável
    await req('POST', `/v1/orcamentos/${orc.id}/status`, { status: 'recusado', motivo: 'achou caro' });
    expect((await req('GET', `/v1/contratos/${corpo.contrato.id}/pdf`)).statusCode).toBe(409);
    expect((await req('POST', `/v1/orcamentos/${orc.id}/contrato`)).statusCode).toBe(409);
    await sql`update ionext_dados set razao_social = null, cnpj = null where id = 1`;
  });

  it('plano do agente: preço, fidelidade e contrato seguem o plano', async () => {
    await ingest([candidata()]);
    const [op] = await sql`select id from oportunidade`;
    const s = Object.fromEntries((await sql`select id, chave, nome from servico where chave in ('agente_ia_simples', 'func_agendamento', 'manutencao_site')`).map((x) => [x.chave, x]));
    const req = (method: 'GET' | 'POST' | 'PATCH' | 'PUT', url: string, payload?: unknown) =>
      app.inject({ method, url, headers: AUTH, ...(payload ? { payload: payload as Record<string, unknown> } : {}) });
    const item = (chave: string, preco: number) => ({ servico_id: s[chave]!.id, nome: s[chave]!.nome, cobranca: 'mensal', unidade: 'mes', preco, qtd: 1 });
    expect((await req('GET', '/v1/planos-agente')).json().map((p: { slug: string }) => p.slug)).toEqual(['mensal', 'semestral', 'anual']);

    // mensal grava fidelidade 0: o padrão de 6 meses do gatilho não pode entrar
    const criado = await req('POST', '/v1/orcamentos', { oportunidade_id: op!.id, plano: 'mensal',
      itens: [item('agente_ia_simples', 460), item('func_agendamento', 230), item('manutencao_site', 175.9)] });
    expect(criado.statusCode).toBe(201);
    const id = criado.json().id;
    expect(criado.json()).toMatchObject({ plano: 'mensal', fidelidade_meses: 0, valor_mensal: 865.9 });

    // troca de plano: só o agente e as funções mudam de preço
    const anual = (await req('PATCH', `/v1/orcamentos/${id}`, { plano: 'anual' })).json();
    expect(anual).toMatchObject({ plano: 'anual', fidelidade_meses: 12, valor_mensal: 715.9 });
    expect(anual.itens.map((i: { preco: number }) => i.preco)).toEqual([360, 180, 175.9]);
    expect((await req('PATCH', `/v1/orcamentos/${id}`, { plano: 'semestral' })).json()).toMatchObject({ fidelidade_meses: 6, valor_mensal: 775.9 });
    expect((await req('PATCH', `/v1/orcamentos/${id}`, { plano: 'semestral' })).json()).toMatchObject({ valor_mensal: 775.9 }); // repetir não muda nada

    await req('PUT', '/v1/ionext-dados', { razao_social: 'IONEXT Teste', cnpj: '11222333000181', endereco: 'SCS 2', cidade: 'Brasília', uf: 'DF', representante_nome: 'Luan' });
    await req('PATCH', `/v1/orcamentos/${id}`, { forma_pagamento: 'PIX', vencimento_mensal: 10,
      contratante: { documento: '12.345.678/0001-95', endereco: 'SCLN 405', representante_nome: 'Maria' } });
    const ap = (await req('POST', `/v1/orcamentos/${id}/status`, { status: 'aprovado' })).json();
    expect(ap.dados_usados).toMatchObject({ plano: 'Semestral, com o primeiro mês gratuito', fidelidade: '6 meses' });
    expect((await req('PATCH', `/v1/orcamentos/${id}`, { plano: 'mensal' })).statusCode).toBe(409); // aprovado não troca

    const { montarContrato } = await import('../src/servicos/contrato.ts');
    const [c] = await sql`select dados from contrato where orcamento_id = ${id}`;
    const texto = (dados: unknown) => montarContrato(dados as never).blocos.map((b) => ('texto' in b ? b.texto : '')).join(' ');
    const semestral = texto(c!.dados);
    expect(semestral).toMatch(/plano semestral.*sem custo, multa.*prazo mínimo de 6 \(seis\) meses, contado do vencimento da primeira mensalidade/);
    expect(semestral).toContain('no primeiro vencimento após o fim do mês gratuito');
    expect(semestral).toContain('não entra na contagem desse prazo');
    const orc = (c!.dados as { orcamento: object }).orcamento;
    const mensal = texto({ ...(c!.dados as object), orcamento: { ...orc, plano: 'mensal', fidelidade_meses: 0 } });
    expect(mensal).toContain('sem prazo mínimo');
    expect(mensal).not.toContain('multa de 20%');
    expect(mensal).toContain('sem período gratuito');
    expect(mensal).toContain('no primeiro vencimento após a ativação do agente');
    expect(mensal).not.toContain('mês gratuito');
    // contrato antigo (sem plano) continua com o texto de antes
    const antigo = texto({ ...(c!.dados as object), orcamento: { ...orc, plano: undefined } });
    expect(antigo).not.toContain('gratuito');
    expect(antigo).toContain('no mês seguinte ao início do serviço');

    // sem agente não há plano; agente sem plano mantém o padrão de 6 meses
    expect((await req('POST', '/v1/orcamentos', { oportunidade_id: op!.id, plano: 'anual', itens: [item('manutencao_site', 175.9)] })).json()).toMatchObject({ plano: null, fidelidade_meses: null });
    expect((await req('POST', '/v1/orcamentos', { oportunidade_id: op!.id, itens: [item('agente_ia_simples', 400)] })).json()).toMatchObject({ plano: null, fidelidade_meses: 6 });
    await sql`update ionext_dados set razao_social = null, cnpj = null where id = 1`;
  });

  it('valor por extenso', async () => {
    const { porExtenso, numeroPorExtenso } = await import('../src/servicos/contrato.ts');
    expect(porExtenso(4500)).toBe('quatro mil e quinhentos reais');
    expect(porExtenso(1234.5)).toBe('mil, duzentos e trinta e quatro reais e cinquenta centavos');
    expect(porExtenso(250)).toBe('duzentos e cinquenta reais');
    expect(porExtenso(100)).toBe('cem reais');
    expect(porExtenso(1)).toBe('um real');
    expect(porExtenso(2_000_000)).toBe('dois milhões de reais');
    expect(porExtenso(0.01)).toBe('um centavo');
    expect(numeroPorExtenso(30)).toBe('trinta');
    expect(numeroPorExtenso(12)).toBe('doze');
  });
});
