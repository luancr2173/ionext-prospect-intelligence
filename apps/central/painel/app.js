/* IONEXT Prospect Intelligence — painel (sem build, sem dependências).
 * Todo texto vindo da API entra via textContent (nada de innerHTML com dados). */
'use strict';

// ------------------------------------------------------------------ utilidades
const $app = document.getElementById('app');

function h(tag, props, ...filhos) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') Object.assign(el.style, v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') throw new Error('html proibido');
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const f of filhos.flat(Infinity)) {
    if (f == null || f === false) continue;
    el.append(f instanceof Node ? f : document.createTextNode(String(f)));
  }
  return el;
}

function aviso(texto) {
  const el = document.getElementById('aviso');
  el.textContent = texto;
  el.hidden = false;
  requestAnimationFrame(() => el.classList.add('visivel'));
  clearTimeout(aviso.t);
  aviso.t = setTimeout(() => {
    el.classList.remove('visivel');
    aviso.t = setTimeout(() => { el.hidden = true; }, 300);
  }, 3500);
}

// ------------------------------------------------------------------ movimento
const semMovimento = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Números contam do zero até o valor (só na entrada da tela, não na atualização automática). */
function contarNumeros(raiz) {
  if (semMovimento()) return;
  raiz.querySelectorAll('.kpi-valor, .passo-valor').forEach((el) => {
    // mantém o que vem antes/depois do número ("60%", "R$ 3.000")
    const m = /^(\D*)([\d.]+)(\D*)$/.exec(el.textContent);
    if (!m) return;
    const [, antes, , depois] = m;
    const alvo = Number(m[2].replace(/\./g, ''));
    if (!alvo) return;
    const t0 = performance.now(), dur = Math.min(900, 400 + alvo * 4);
    const passo = (t) => {
      const p = Math.min(1, (t - t0) / dur);
      el.textContent = antes + Math.round(alvo * (1 - Math.pow(1 - p, 3))).toLocaleString('pt-BR') + depois;
      if (p < 1) requestAnimationFrame(passo);
    };
    el.textContent = `${antes}0${depois}`;
    requestAnimationFrame(passo);
  });
}

/** Pílula da aba ativa desliza até a aba nova. */
function moverIndicador(animar) {
  const nav = document.querySelector('.abas');
  const ativa = nav && nav.querySelector('a.ativa');
  let ind = nav && nav.querySelector('.abas-indicador');
  if (!nav) return;
  if (!ind) { ind = h('span', { class: 'abas-indicador', 'aria-hidden': 'true' }); nav.prepend(ind); }
  if (!ativa) { ind.style.opacity = '0'; return; }
  if (!animar) ind.classList.add('sem-transicao');
  Object.assign(ind.style, { opacity: '1', width: `${ativa.offsetWidth}px`, transform: `translateX(${ativa.offsetLeft - 3}px)` });
  if (!animar) requestAnimationFrame(() => ind.classList.remove('sem-transicao'));
  // no celular as abas rolam de lado: a ativa precisa ficar à vista
  if (nav.scrollWidth > nav.clientWidth) {
    const alvo = ativa.offsetLeft - (nav.clientWidth - ativa.offsetWidth) / 2;
    nav.scrollTo({ left: Math.max(0, alvo), behavior: animar && !semMovimento() ? 'smooth' : 'auto' });
  }
}
window.addEventListener('resize', () => { moverIndicador(false); deslizarAbaCanal(false); });

/** Filtros de canal (Funil e Empresas): a pílula sai da opção anterior e desliza até a nova. */
let abaCanalAnterior = null;
function lembrarAbaCanal() {
  const a = $app.querySelector('.abas-canal .aba-canal.ativa');
  abaCanalAnterior = a ? { left: a.offsetLeft, top: a.offsetTop, width: a.offsetWidth, height: a.offsetHeight } : null;
}
function deslizarAbaCanal(animar) {
  const grupo = $app.querySelector('.abas-canal');
  const ativa = grupo && grupo.querySelector('.aba-canal.ativa');
  if (!grupo || !ativa) return;
  grupo.classList.add('com-indicador');
  let ind = grupo.querySelector('.canal-indicador');
  if (!ind) { ind = h('span', { class: 'canal-indicador', 'aria-hidden': 'true' }); grupo.prepend(ind); }
  const pos = (r) => ({ width: `${r.width}px`, height: `${r.height}px`, transform: `translate(${r.left}px, ${r.top}px)` });
  const destino = { left: ativa.offsetLeft, top: ativa.offsetTop, width: ativa.offsetWidth, height: ativa.offsetHeight };
  if (animar && abaCanalAnterior && !semMovimento()) {
    ind.classList.add('sem-transicao');
    Object.assign(ind.style, pos(abaCanalAnterior));
    void ind.offsetWidth;
    ind.classList.remove('sem-transicao');
  }
  if (!animar) ind.classList.add('sem-transicao');
  Object.assign(ind.style, pos(destino));
  if (!animar) requestAnimationFrame(() => ind.classList.remove('sem-transicao'));
}

async function api(metodo, caminho, corpo) {
  const r = await fetch(caminho, {
    method: metodo,
    credentials: 'same-origin',
    headers: { ...(corpo ? { 'content-type': 'application/json' } : {}), 'x-painel': '1' },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  if (r.status === 401 && caminho.startsWith('/v1/')) { telaLogin(); throw new Error('sessão expirada'); }
  const texto = await r.text();
  const dados = texto ? JSON.parse(texto) : null;
  if (!r.ok) throw new Error((dados && dados.erro) || `HTTP ${r.status}`);
  return dados;
}

const linkSeguro = (url, texto) => /^https?:\/\//i.test(url || '')
  ? h('a', { class: 'link', href: url, target: '_blank', rel: 'noopener noreferrer' }, texto || url)
  : (texto || url || '—');

const quando = (iso) => iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—';
const moeda = (v) => (v == null || v === '' ? '—' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: Number(v) % 1 ? 2 : 0 }));
const dataCurta = (iso) => (iso ? new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : '');
const horaCurta = (iso) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
/** "hoje às 14:00", "amanhã às 9:30", "ontem às 16:00" ou "15/11 às 14:00". */
const diaReuniao = (iso) => {
  const d = new Date(iso); const dia = new Date(d); dia.setHours(0, 0, 0, 0);
  const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
  const dif = Math.round((dia - hoje) / 86400000);
  return `${{ 0: 'hoje', 1: 'amanhã', [-1]: 'ontem' }[dif] ?? dataCurta(iso)} às ${horaCurta(iso)}`;
};
const hojeISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const cnpjFmt = (c) => c && c.length === 14 ? `${c.slice(0, 2)}.${c.slice(2, 5)}.${c.slice(5, 8)}/${c.slice(8, 12)}-${c.slice(12)}` : (c || '—');

// ------------------------------------------------------------------ vocabulário
const CLASSES = {
  SEM_SITE: 'Sem site',
  SOMENTE_REDES: 'Só redes sociais',
  PRESENCA_FRACA: 'Presença fraca',
  SITE_EXISTENTE: 'Tem site',
  PENDENTE: 'Verificação pendente',
};
const STATUS = {
  nova: 'Nova', revisada: 'Revisada', aprovada_para_contato: 'Na fila da Julia', abordada: 'Abordada',
  respondeu: 'Respondeu', reuniao: 'Reunião', proposta: 'Proposta', ganha: 'Ganha', perdida: 'Perdida', descartada: 'Descartada', obsoleta: 'Desatualizada',
};
const STATUS_BUSCA = { planejada: 'Na fila', executando: 'Em andamento', concluida: 'Concluída', falhou: 'Falhou', cancelada: 'Cancelada', reprocessar: 'Reprocessando' };
const VERIF = {
  V1: 'Perfil verificado manualmente', V2: 'OpenStreetMap', V3: 'Domínio do e-mail', V4: 'Domínios pelo nome', V5: 'Busca web', V6: 'Redes sociais',
};
const RESULTADO = {
  nao_executado: 'não executado', nao_aplicavel: 'não se aplica', erro: 'erro', inconclusivo: 'inconclusivo',
  nada_encontrado: 'nada encontrado', site_encontrado: 'site encontrado', executado: 'verificado',
};
const CRITERIO = { presenca_digital: 'Presença digital', empresa_ativa: 'Empresa ativa', contato: 'Contato', tracao: 'Tração', segmento: 'Segmento' };
/** O que está sendo oferecido: agente de IA, salvo quem já conversava sobre site antes do foco em agentes. */
const focoOferta = (produto) => (produto === 'site' ? 'Site' : 'Agente de IA');
let SEGMENTOS = [];
const MOTIVOS_PERDA = { preco: 'Preço', sem_interesse: 'Sem interesse', ja_tem_fornecedor: 'Já tem site ou fornecedor', parou_de_responder: 'Parou de responder', momento: 'Não é o momento', outro: 'Outro motivo' };

/** Pergunta o motivo da perda. Resolve com { motivo_perda, motivo_perda_obs } ou null se cancelar. */
function pedirMotivoPerda(nome) {
  return new Promise((resolver) => {
    const motivo = h('select', { id: 'motivo-perda' },
      h('option', { value: '' }, 'Escolha o motivo…'), Object.entries(MOTIVOS_PERDA).map(([v, t]) => h('option', { value: v }, t)));
    const obs = h('textarea', { id: 'motivo-obs', rows: '2', maxlength: '500', placeholder: 'Opcional: o que a empresa disse' });
    const erro = h('div', { class: 'erro', role: 'alert' });
    const dlg = h('dialog', { class: 'dialogo', 'aria-labelledby': 'dlg-perda-titulo' },
      h('form', { method: 'dialog', onsubmit: (ev) => {
        ev.preventDefault();
        if (!motivo.value) { erro.textContent = 'Escolha um motivo.'; motivo.focus(); return; }
        fechar({ motivo_perda: motivo.value, motivo_perda_obs: obs.value.trim() || undefined });
      } },
        h('h2', { id: 'dlg-perda-titulo' }, 'Por que ', h('em', {}, 'perdeu'), '?'),
        h('p', { class: 'legenda' }, `${nome}. O motivo ajuda a ver o que mais trava as vendas.`),
        h('div', { class: 'campo' }, h('label', { for: 'motivo-perda' }, 'Motivo'), motivo),
        h('div', { class: 'campo' }, h('label', { for: 'motivo-obs' }, 'Detalhe'), obs),
        erro,
        h('div', { class: 'acoes' },
          h('button', { class: 'botao pequeno', type: 'button', onclick: () => fechar(null) }, 'Cancelar'),
          h('button', { class: 'botao pequeno perigo', type: 'submit' }, 'Marcar como perdida'))));
    let feito = false;
    const fechar = (valor) => { if (feito) return; feito = true; dlg.close(); dlg.remove(); resolver(valor); };
    dlg.addEventListener('cancel', (ev) => { ev.preventDefault(); fechar(null); });
    document.body.append(dlg);
    dlg.showModal();
    motivo.focus();
  });
}

/** "Eu entrei em contato": pergunta o canal, registra e avisa. Devolve true se registrou. */
function registrarContatoProprio(opId, nome) {
  return new Promise((resolver) => {
    const canal = h('select', { id: 'cp-canal' }, Object.entries({ whatsapp: 'WhatsApp', telefone: 'Ligação', email: 'E-mail', presencial: 'Pessoalmente', outro: 'Outro' })
      .map(([v, t]) => h('option', { value: v }, t)));
    const obs = h('textarea', { id: 'cp-obs', rows: '2', maxlength: '1000', placeholder: 'Opcional: com quem falou, o que combinou' });
    const erro = h('div', { class: 'erro', role: 'alert' });
    const confirmar = h('button', { class: 'botao pequeno azul', type: 'submit' }, 'Registrar contato');
    const dlg = h('dialog', { class: 'dialogo', 'aria-labelledby': 'dlg-cp-titulo' },
      h('form', { method: 'dialog', onsubmit: async (ev) => {
        ev.preventDefault(); erro.textContent = ''; confirmar.disabled = true;
        try {
          await api('POST', `/v1/oportunidades/${opId}/contato-manual`, { canal: canal.value, observacao: obs.value.trim() || undefined });
          aviso('Contato registrado em “Contatadas por mim”.');
          fechar(true);
        } catch (e) { erro.textContent = e.message; confirmar.disabled = false; }
      } },
        h('h2', { id: 'dlg-cp-titulo' }, 'Você ', h('em', {}, 'entrou em contato')),
        h('p', { class: 'legenda' }, `${nome}. A empresa vai para “Contatadas por mim” e a Julia não fala com ela.`),
        h('div', { class: 'campo' }, h('label', { for: 'cp-canal' }, 'Por onde'), canal),
        h('div', { class: 'campo' }, h('label', { for: 'cp-obs' }, 'Anotação'), obs),
        erro,
        h('div', { class: 'acoes' },
          h('button', { class: 'botao pequeno', type: 'button', onclick: () => fechar(false) }, 'Cancelar'), confirmar)));
    let feito = false;
    const fechar = (valor) => { if (feito) return; feito = true; dlg.close(); dlg.remove(); resolver(valor); };
    dlg.addEventListener('cancel', (ev) => { ev.preventDefault(); fechar(false); });
    document.body.append(dlg);
    dlg.showModal();
    canal.focus();
  });
}

const nomeSegmento = (id) => (SEGMENTOS.find((s) => s.id === id) || {}).nome || id || '—';

const CANAIS = { whatsapp: 'Com WhatsApp', fixo: 'Só telefone fixo', email: 'Só e-mail', sem_contato: 'Sem contato' };
const telFmt = (t) => {
  const m = /^\+55(\d{2})(\d{4,5})(\d{4})$/.exec(t || '');
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : (t || '');
};
const ICONE_WA = () => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('width', '12'); svg.setAttribute('height', '12'); svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('fill', 'currentColor');
  p.setAttribute('d', 'M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm5.3 14.2c-.2.6-1.3 1.2-1.8 1.3-.5.1-1 .1-1.7-.1-.4-.1-.9-.3-1.6-.6-2.8-1.2-4.6-4-4.7-4.2-.1-.2-1.1-1.5-1.1-2.9s.7-2.1 1-2.4c.3-.3.6-.3.7-.3h.6c.2 0 .4 0 .6.4l.8 2c.1.2.1.3 0 .5l-.3.5-.4.5c-.1.1-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.4 2.4 1.5.3.1.5.1.6-.1l.9-1.1c.2-.3.4-.2.6-.1l1.9.9c.3.1.5.2.5.3.1.2.1.7-.1 1.3Z');
  svg.append(p);
  return svg;
};
/** Conversa no WhatsApp a partir do número em E.164 (+55…); null se o número não estiver completo. */
const urlWhatsApp = (t) => /^\+\d{10,15}$/.test(t || '') ? `https://wa.me/${t.slice(1)}` : null;
const chipCanal = (canal, telefone) => {
  const conversa = canal === 'whatsapp' && urlWhatsApp(telefone);
  // o selo também fica dentro de cartões e linhas clicáveis: o clique nele não pode abrir a ficha junto
  if (conversa) return h('a', { class: 'canal canal-wa', href: conversa, target: '_blank', rel: 'noopener noreferrer', draggable: 'false',
    title: 'Abrir conversa no WhatsApp', onclick: (ev) => ev.stopPropagation(), onkeydown: (ev) => ev.stopPropagation() }, ICONE_WA(), telFmt(telefone));
  if (canal === 'whatsapp') return h('span', { class: 'canal canal-wa', title: 'Celular comercial: a Julia pode abordar' }, ICONE_WA(), telFmt(telefone) || 'WhatsApp');
  if (canal === 'fixo') return h('span', { class: 'canal canal-fixo', title: 'Só telefone fixo: a Julia não aborda' }, 'Fixo ', telFmt(telefone));
  if (canal === 'email') return h('span', { class: 'canal canal-fixo' }, 'Só e-mail');
  return h('span', { class: 'canal canal-nada' }, 'Sem contato');
};

const etiquetaClasse = (c) => c
  ? h('span', { class: 'etiqueta' }, h('span', { class: `bolinha c-${c}` }), CLASSES[c] || c)
  : h('span', { class: 'etiqueta e-baixa' }, 'Sem verificação');
const etiquetaPrioridade = (p) => p ? h('span', { class: `etiqueta e-${p}` }, { alta: 'Alta', media: 'Média', baixa: 'Baixa' }[p]) : null;

// ------------------------------------------------------------------ estado do motor (topo)
async function atualizarMotor() {
  const el = document.getElementById('motor');
  try {
    const r = await api('GET', '/v1/painel/resumo');
    const m = (r.motores || []).find((x) => x.nome === 'motor-prospecting');
    const online = m && m.segundos_atras < 90;
    el.className = `motor ${online ? 'online' : 'offline'}`;
    const estado = online ? 'Motor 01 rodando' : 'Motor 01 parado';
    const partes = [];
    if (m) {
      for (const p of m.dados.busca_web || []) partes.push(`${p.provedor} ${p.usadas}/${p.limite}`);
      const fila = m.dados.fila_claude || {};
      if (fila.pendente) partes.push(`fila Claude ${fila.pendente}`);
    }
    const au = (r.motores || []).find((x) => x.nome === 'motor-audit');
    const auOnline = au && au.segundos_atras < 120;
    partes.push(!auOnline ? 'auditoria parada' : au.dados.na_fila ? `auditoria: ${au.dados.na_fila} na fila` : 'auditoria em dia');
    el.title = `Motor 01 (prospecção): ${online ? 'rodando' : 'parado'} · Motor 02 (auditoria de sites): ${auOnline ? `rodando, PageSpeed ${au.dados.pagespeed || ''}` : 'parado'}`;
    el.querySelector('.motor-texto').textContent = estado;
    el.querySelector('.motor-extra').textContent = partes.length ? ` · ${partes.join(' · ')}` : '';
    el.title += ` · ${partes.join(' · ')}`;
    return r;
  } catch { el.className = 'motor offline'; return null; }
}

// ------------------------------------------------------------------ telas
function telaLogin() {
  document.getElementById('topo').hidden = true;
  const erro = h('div', { class: 'erro' });
  const senha = h('input', { type: 'password', placeholder: 'Senha do painel', autocomplete: 'current-password', required: true });
  const form = h('form', {
    onsubmit: async (ev) => {
      ev.preventDefault();
      erro.textContent = '';
      try {
        await api('POST', '/painel/login', { senha: senha.value });
        iniciar();
      } catch (e) { erro.textContent = e.message; senha.select(); }
    },
  }, senha, erro, h('button', { class: 'botao primario', type: 'submit' }, 'Entrar'));
  $app.replaceChildren(h('div', { class: 'login' }, h('div', { class: 'cartao' },
    h('img', { class: 'marca-icone', src: '/painel/icone.svg', alt: '' }),
    h('span', { class: 'marca-ionext' }, 'ionext'),
    h('div', { class: 'legenda' }, 'Prospect Intelligence'),
    form)));
  senha.focus();
}

async function telaInicio() {
  const geracao = geracaoTela; // se o usuário trocar de aba antes de os dados chegarem, esta tela não desenha mais
  const [resumo, buscas, hoje, respostas, optouts] = await Promise.all([atualizarMotor(), api('GET', '/v1/buscas?limite=15'),
    api('GET', '/v1/painel/hoje'), api('GET', '/v1/painel/respostas'), api('GET', '/v1/painel/opt-out-revisar')]);
  if (!resumo) return;
  const t = resumo.totais;
  const total = resumo.classificacoes.reduce((s, c) => s + c.total, 0);

  const kpi = (rotulo, valor, nota, destaque) => h('div', { class: 'cartao compacto' },
    h('div', { class: 'kpi-rotulo' }, rotulo),
    h('div', { class: `kpi-valor${destaque ? ' destaque' : ''}` }, valor.toLocaleString('pt-BR')),
    nota && h('div', { class: 'kpi-nota' }, nota));

  const ordem = ['SEM_SITE', 'SOMENTE_REDES', 'PRESENCA_FRACA', 'PENDENTE', 'SITE_EXISTENTE'];
  const porClasse = Object.fromEntries(resumo.classificacoes.map((c) => [c.classificacao, c.total]));

  if (geracao !== geracaoTela) return;
  $app.replaceChildren(
    h('div', { class: 'cabecalho' }, h('div', {},
      h('span', { class: 'indice mono' }, '(01) — Painel'),
      h('h1', {}, 'Visão ', h('em', {}, 'geral')),
      h('p', { class: 'legenda' }, 'Empresas encontradas, verificadas e prontas para virar conversa.'))),

    h('div', { class: 'grade grade-4' },
      kpi('Empresas analisadas', t.empresas),
      kpi('Oportunidades abertas', t.oportunidades, 'sem site, só redes ou site fraco', true),
      kpi('Alta prioridade', t.alta_prioridade, 'score 70 ou mais'),
      kpi('Aguardando sua revisão', t.aguardando_revisao, t.aprovadas ? `${t.aprovadas} já aprovadas para a Julia` : 'nenhuma aprovada ainda')),

    h('div', { class: 'grade grade-2 estica', style: { marginTop: '16px' } },
      h('div', { class: 'pilha' }, cartaoOptOutRevisar(optouts), cartaoHoje(hoje, respostas), cartaoRespostas(respostas)),
      cartaoConversao(resumo.funil, resumo.valores, resumo.perdas)),

    h('div', { class: 'cartao', style: { marginTop: '16px' } },
      h('h2', {}, 'Presença digital'),
      total === 0 ? h('div', { class: 'legenda' }, 'Nenhuma empresa verificada ainda. Crie uma busca abaixo.') : [
        h('div', { class: 'barra' }, ordem.filter((c) => porClasse[c]).map((c) =>
          h('span', { class: `c-${c}`, style: { width: `${(porClasse[c] / total) * 100}%` }, title: `${CLASSES[c]}: ${porClasse[c]}` }))),
        h('div', { class: 'legendas' }, ordem.filter((c) => porClasse[c]).map((c) =>
          h('a', { href: `#/empresas?classificacao=${c}` }, h('span', { class: `bolinha c-${c}` }), CLASSES[c], h('b', {}, porClasse[c])))),
      ]),

    h('div', { class: 'grade grade-2', style: { marginTop: '16px' } },
      h('div', { class: 'cartao' }, h('h2', {}, 'Buscas'), listaBuscas(buscas)),
      (formBuscaCache ||= formNovaBusca())),
  );
}

const MOTIVO = { tarefa: 'Tarefa', reuniao: 'Reunião', fechamento: 'Fechamento', parada: 'Parada', aprovar: 'Aprovar', responder: 'Responder' };
const DICA_MOTIVO = {
  tarefa: (x) => `${x.titulo} · ${x.dias_atraso > 0 ? `atrasada ${x.dias_atraso} d` : 'para hoje'}`,
  reuniao: (x) => (new Date(x.reuniao_em) < new Date() ? `reunião foi ${diaReuniao(x.reuniao_em)}: registre como foi` : `reunião ${diaReuniao(x.reuniao_em)}`),
  fechamento: (x) => `previsão de fechamento ${x.previsao_fechamento === hojeISO() ? 'é hoje' : `era ${dataCurta(x.previsao_fechamento)}`}${x.proposta_valor ? ` · ${moeda(x.proposta_valor)}` : ''}`,
  parada: (x) => `${STATUS[x.status]} há ${x.dias_na_etapa} d${x.dias_atraso ? ` · ${x.dias_atraso} d além do prazo` : ''}`,
  aprovar: () => 'alta prioridade com WhatsApp, ainda não aprovada',
  responder: () => 'respondeu: continue a conversa no WhatsApp',
};

/** "O que fazer hoje", por urgência: reunião, fechamento vencido, parada além do prazo, melhores para aprovar. */
function cartaoHoje(hoje, respostas) {
  const itens = (hoje && hoje.itens) || [];
  const nResp = ((respostas && respostas.itens) || []).length;
  const n = (m) => itens.filter((x) => x.motivo === m).length;
  const plural = (q, um, varios) => `${q} ${q > 1 ? varios : um}`;
  const resumo = [
    nResp && plural(nResp, 'resposta esperando você', 'respostas esperando você'),
    n('reuniao') && plural(n('reuniao'), 'reunião', 'reuniões'),
    n('tarefa') && plural(n('tarefa'), 'tarefa', 'tarefas'),
    n('fechamento') && plural(n('fechamento'), 'fechamento vencido', 'fechamentos vencidos'),
    n('parada') && plural(n('parada'), 'parada', 'paradas'),
    n('aprovar') && `${n('aprovar')} para aprovar`,
  ].filter(Boolean).join(' · ');
  return h('div', { class: 'cartao' },
    h('h2', {}, 'Para ', h('em', {}, 'hoje')),
    itens.length === 0 ? h('div', { class: 'hoje-vazio' }, nResp ? `Nada parado no funil. ${resumo}, logo abaixo.` : 'Tudo em dia: nenhuma reunião, nada parado no funil.') :
      [h('p', { class: 'legenda', style: { margin: '-6px 0 10px' } }, resumo),
      h('div', { class: 'hoje' }, itens.slice(0, 8).map((x) => h('a', { class: 'hoje-item', href: `#/empresa/${x.empresa_id}` },
        h('span', { class: `razao razao-${x.motivo}` }, MOTIVO[x.motivo]),
        h('div', {}, h('div', { class: 'item-titulo' }, x.nome_fantasia),
          h('div', { class: 'item-sub' }, [DICA_MOTIVO[x.motivo](x), x.bairro].filter(Boolean).join(' · '))),
        chipCanal(x.canal, x.telefone)))),
      itens.length > 8 && h('a', { class: 'coluna-mais', href: '#/funil' }, `+ ${itens.length - 8} no funil`)]);
}

/** Opt-out duvidoso ("agora não", "mais pra frente"): já bloqueado; uma pessoa confirma ou desfaz. */
function cartaoOptOutRevisar(r) {
  const itens = (r && r.itens) || [];
  if (itens.length === 0) return null;
  const decidir = (x, decisao) => async (ev) => {
    ev.preventDefault();
    try {
      await api('POST', '/v1/opt-out/revisar', { chave: x.chave, valor: x.valor, decisao });
      aviso(decisao === 'manter' ? 'Bloqueio confirmado.' : 'Bloqueio desfeito. A conversa ficou com você; a Julia não retoma sozinha.');
      render();
    } catch (e) { aviso(e.message); }
  };
  return h('div', { class: 'cartao revisar-optout' },
    h('div', { class: 'titulo-cartao' }, h('h2', {}, 'Revisar ', h('em', {}, 'opt-out')), h('span', { class: 'contador contador-ambar' }, itens.length)),
    h('p', { class: 'legenda', style: { margin: '-6px 0 10px' } }, 'Pediram para parar, mas pode ser só “agora não”. O número já está bloqueado até você decidir.'),
    itens.map((x) => h('div', { class: 'resposta' },
      h('div', { class: 'resposta-topo' },
        x.empresa_id ? h('a', { class: 'item-titulo', href: `#/empresa/${x.empresa_id}` }, x.nome_fantasia) : h('span', { class: 'item-titulo' }, telFmt(x.valor)),
        h('span', { class: 'espera' }, relativo(x.registrado_em))),
      h('div', { class: 'resposta-texto' }, x.mensagem || '—'),
      h('div', { class: 'resposta-rodape' },
        h('span', { class: 'item-sub' }, [telFmt(x.valor), x.bairro].filter(Boolean).join(' · ')),
        h('span', { class: 'resposta-acoes' },
          h('button', { class: 'botao pequeno', type: 'button', title: 'Tira o bloqueio; a oportunidade volta para “Responderam” com a conversa com você', onclick: decidir(x, 'desfazer') }, 'Era “agora não”'),
          h('button', { class: 'botao pequeno perigo', type: 'button', onclick: decidir(x, 'manter') }, 'Manter bloqueio'))))));
}

/**
 * Caixa de respostas: conversas em que a última mensagem é da empresa e ninguém conferiu ainda.
 * Quem espera há mais tempo vem primeiro. "Já vi" tira da caixa até chegar mensagem nova.
 */
function cartaoRespostas(respostas) {
  const itens = (respostas && respostas.itens) || [];
  const jaVi = (x) => async (ev) => {
    ev.preventDefault(); ev.stopPropagation();
    const linha = ev.currentTarget.closest('.resposta');
    try {
      await api('POST', `/v1/oportunidades/${x.id}/respostas-vistas`);
      if (linha && !semMovimento()) { linha.classList.add('saindo'); await new Promise((r) => setTimeout(r, 260)); }
      render();
    } catch (e) { aviso(e.message); }
  };
  return h('div', { class: 'cartao caixa-respostas' },
    h('div', { class: 'titulo-cartao' },
      h('h2', {}, 'Res', h('em', {}, 'postas')),
      itens.length > 0 && h('span', { class: 'contador' }, itens.length)),
    itens.length === 0
      ? h('div', { class: 'hoje-vazio' }, 'Nenhuma resposta esperando. Quando uma empresa responder a Julia, ela aparece aqui.')
      : h('div', { class: 'respostas' }, itens.slice(0, 6).map((x) => h('a', { class: 'resposta', href: `#/empresa/${x.empresa_id}` },
        h('div', { class: 'resposta-topo' },
          h('span', { class: 'item-titulo' }, x.nome_fantasia),
          h('span', { class: 'espera', title: `Recebida em ${quando(x.recebida_em)}` }, relativo(x.recebida_em))),
        h('div', { class: 'resposta-texto' }, x.ultima_mensagem || '(mensagem sem texto)'),
        h('div', { class: 'resposta-rodape' },
          h('span', { class: 'item-sub' }, x.neo_pausado_em ? h('b', { class: 'assumida' }, 'Com você') : 'Julia respondendo',
            ' · ', [STATUS[x.status], x.novas > 1 && `${x.novas} mensagens novas`, x.bairro].filter(Boolean).join(' · ')),
          h('span', { class: 'resposta-acoes' }, chipCanal(x.canal, x.telefone),
            h('button', { class: 'botao pequeno', type: 'button', title: 'Tira da caixa até chegar uma mensagem nova', onclick: jaVi(x) }, 'Já vi')))))),
    itens.length > 6 && h('a', { class: 'coluna-mais', href: '#/funil' }, `+ ${itens.length - 6} esperando`));
}

/** Conversão entre etapas (Pipedrive/HubSpot): onde as conversas param. */
function cartaoConversao(f, valores, perdas) {
  f = f || {};
  const v = valores || {};
  const passos = [['Abordadas', f.abordadas], ['Respostas', f.responderam], ['Reuniões', f.reunioes], ['Propostas', f.propostas], ['Ganhas', f.ganhas]];
  const base = passos[0][1] || 0;
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  const fechadas = (f.ganhas || 0) + (f.perdidas || 0);
  return h('div', { class: 'cartao' },
    h('h2', {}, 'Con', h('em', {}, 'versão')),
    base === 0 ? h('p', { class: 'legenda' }, 'Aparece assim que a Julia fizer as primeiras abordagens.') : [
      h('div', { class: 'conversao' }, passos.map(([rotulo, valor], i) => h('div', { class: 'passo' },
        h('span', { class: 'passo-rotulo' }, rotulo),
        h('span', { class: 'trilho' }, h('span', { style: { width: `${Math.max(pct(valor, base), valor ? 2 : 0)}%` } })),
        h('span', { class: 'passo-valor' }, (valor || 0).toLocaleString('pt-BR')),
        h('span', { class: 'passo-taxa', title: i === 0 ? '' : `${pct(valor, passos[i - 1][1])}% da etapa anterior` },
          i === 0 ? '' : `${pct(valor, passos[i - 1][1])}%`)))),
      h('div', { class: 'rodape-conversao' },
        h('span', {}, 'Taxa de resposta ', h('b', {}, `${pct(f.responderam, f.abordadas)}%`)),
        h('span', {}, 'Taxa de ganho ', h('b', {}, fechadas ? `${pct(f.ganhas, fechadas)}%` : '—'), fechadas ? ` (${f.ganhas} de ${fechadas} fechadas)` : ''),
        h('span', {}, 'Em proposta ', h('b', {}, moeda(v.em_proposta || 0))),
        h('span', {}, 'Ganho no mês ', h('b', {}, moeda(v.ganho_mes || 0))),
        perdas && perdas.length > 0 && h('span', { class: 'perdas' }, 'Perdas: ',
          perdas.map((x, i) => [i ? ' · ' : '', `${(MOTIVOS_PERDA[x.motivo] || x.motivo).toLowerCase()} `, h('b', {}, x.total)])),
        h('span', { class: 'ajuda' }, 'Conta a etapa atual de cada oportunidade.'))]);
}

/** Ação destrutiva com confirmação no próprio botão (2 cliques em até 4 s), sem janela do navegador. */
function botaoConfirmar(rotulo, titulo, acao) {
  let armado = null;
  const botao = h('button', { class: 'botao pequeno perigo', type: 'button', title: titulo,
    onclick: async () => {
      if (!armado) {
        botao.textContent = 'Confirmar?';
        botao.classList.add('armado');
        armado = setTimeout(() => { armado = null; botao.textContent = rotulo; botao.classList.remove('armado'); }, 4000);
        return;
      }
      clearTimeout(armado);
      botao.disabled = true;
      try { await acao(); } catch (e) { aviso(e.message); botao.disabled = false; }
    } }, rotulo);
  return botao;
}

const botaoCancelarBusca = (b) => botaoConfirmar('Cancelar', 'Para a busca; o que já foi verificado continua no painel', async () => {
  await api('POST', `/v1/buscas/${b.id}/cancelar`);
  aviso('Busca cancelada. O motor para em até 15 s; o que já foi verificado fica.');
  render();
});

const botaoExcluirBusca = (b) => botaoConfirmar('Excluir', 'Tira a busca da lista. As empresas encontradas continuam no painel.', async () => {
  await api('DELETE', `/v1/buscas/${b.id}`);
  aviso('Busca excluída. As empresas encontradas continuam em Empresas e no Funil.');
  render();
});

function listaBuscas(buscas) {
  if (!buscas.length) return h('div', { class: 'legenda' }, 'Nenhuma busca ainda.');
  return h('div', { class: 'lista' }, buscas.map((b) => {
    const f = b.filtros || {};
    const pct = b.total_celulas ? Math.min(100, Math.round((b.concluidas / b.total_celulas) * 100)) : (b.status === 'concluida' ? 100 : 0);
    const andando = b.status === 'executando' || b.status === 'planejada' || b.status === 'reprocessar';
    return h('div', { class: 'item' },
      h('div', {},
        h('div', { class: 'item-titulo' }, nomeSegmento(f.segmento)),
        h('div', { class: 'item-sub' }, [b.criado_por === 'auto' && 'Automática', (f.bairros || []).join(', ') || f.cidade, `${b.empresas} empresas`, quando(b.criado_em)].filter(Boolean).join(' · ')),
        andando && h('div', { class: 'progresso' }, h('span', { style: { width: `${pct}%` } }))),
      h('div', { class: 'acoes' },
        h('span', { class: `etiqueta ${b.status === 'concluida' ? 'e-ok' : b.status === 'falhou' ? 'e-erro' : andando ? 'e-alerta' : ''}` },
          STATUS_BUSCA[b.status] || b.status, andando && b.total_celulas ? ` ${b.concluidas}/${b.total_celulas}` : ''),
        h('a', { class: 'botao pequeno', href: `#/empresas?busca=${b.id}` }, 'Ver empresas'),
        andando ? botaoCancelarBusca(b) : botaoExcluirBusca(b),
        b.status === 'concluida' && h('button', {
          class: 'botao pequeno', type: 'button', title: 'Verifica de novo com as regras atuais (a busca web usa o cache)',
          onclick: async (ev) => {
            ev.target.disabled = true;
            try { await api('POST', `/v1/buscas/${b.id}/reprocessar`); aviso('Reprocessamento pedido. O motor começa em até 20 s.'); render(); }
            catch (e) { aviso(e.message); ev.target.disabled = false; }
          },
        }, 'Reprocessar')));
  }));
}

/**
 * Seletor de bairros com lista suspensa (vários de uma vez): busca, contagem de empresas do segmento
 * na base da Receita e quantas ainda não foram pesquisadas. Sem nada marcado = sorteia um da cidade inteira.
 */
function seletorBairros({ segmento, cidade, uf }) {
  let lista = [];
  const marcados = new Set();
  let carregando = false;
  const resumo = h('span', { class: 'sel-resumo' });
  const botao = h('button', { type: 'button', class: 'sel-botao', 'aria-haspopup': 'listbox', 'aria-expanded': 'false' },
    resumo, h('span', { class: 'sel-seta', 'aria-hidden': 'true' }));
  const busca = h('input', { type: 'search', class: 'sel-busca', placeholder: 'Procurar bairro…', 'aria-label': 'Procurar bairro' });
  const itens = h('div', { class: 'sel-itens', role: 'listbox', 'aria-multiselectable': 'true' });
  const rodape = h('div', { class: 'sel-rodape' });
  const painel = h('div', { class: 'sel-painel', hidden: true }, busca, itens, rodape);
  const chips = h('div', { class: 'sel-chips' });
  const raiz = h('div', { class: 'seletor' }, botao, painel);

  const desenharResumo = () => {
    resumo.textContent = marcados.size === 0 ? 'Sortear na cidade inteira' : marcados.size === 1 ? [...marcados][0] : `${marcados.size} bairros selecionados`;
    resumo.classList.toggle('sem-selecao', marcados.size === 0);
    chips.replaceChildren(...[...marcados].map((b) => h('span', { class: 'sel-chip' }, b,
      h('button', { type: 'button', 'aria-label': `Remover ${b}`, onclick: () => { marcados.delete(b); desenharTudo(); } }, '×'))));
  };
  const desenharItens = () => {
    const t = busca.value.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const filtrados = lista.filter((b) => !t || b.nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().includes(t));
    if (carregando) return itens.replaceChildren(h('div', { class: 'sel-vazio' }, 'Carregando bairros…'));
    if (!filtrados.length) return itens.replaceChildren(h('div', { class: 'sel-vazio' }, lista.length ? 'Nenhum bairro com esse nome.' : 'Nenhum bairro encontrado para essa cidade e segmento.'));
    itens.replaceChildren(...filtrados.map((b) => {
      const caixa = h('input', { type: 'checkbox', checked: marcados.has(b.nome), tabindex: '-1' });
      return h('label', { class: `sel-item${marcados.has(b.nome) ? ' marcado' : ''}`, role: 'option', 'aria-selected': String(marcados.has(b.nome)), tabindex: '0',
        onkeydown: (ev) => { if (ev.key === ' ' || ev.key === 'Enter') { ev.preventDefault(); caixa.click(); } } },
        caixa, h('span', { class: 'sel-nome' }, b.nome),
        h('span', { class: 'sel-conta', title: `${b.total} empresas ativas do segmento; ${b.novas} ainda não pesquisadas` },
          `${b.total}`, b.novas < b.total ? h('small', {}, ` · ${b.novas} novas`) : null));
    }));
    itens.querySelectorAll('.sel-item').forEach((el, i) => el.querySelector('input').addEventListener('change', () => {
      const nome = filtrados[i].nome;
      marcados.has(nome) ? marcados.delete(nome) : marcados.add(nome);
      desenharTudo();
    }));
  };
  const desenharRodape = () => {
    const soma = lista.filter((b) => marcados.has(b.nome)).reduce((n, b) => n + b.novas, 0);
    rodape.replaceChildren(
      h('span', {}, marcados.size ? `${soma} empresas ainda não pesquisadas nos bairros marcados` : `${lista.length} bairros com empresas do segmento`),
      marcados.size ? h('button', { type: 'button', class: 'botao-texto', onclick: () => { marcados.clear(); desenharTudo(); } }, 'Limpar') : null);
  };
  function desenharTudo() { desenharResumo(); desenharItens(); desenharRodape(); }

  const abrir = (sim) => {
    painel.hidden = !sim;
    botao.setAttribute('aria-expanded', String(sim));
    raiz.classList.toggle('aberto', sim);
    if (sim) { busca.value = ''; desenharItens(); requestAnimationFrame(() => busca.focus()); }
  };
  botao.addEventListener('click', () => abrir(painel.hidden));
  busca.addEventListener('input', desenharItens);
  raiz.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && !painel.hidden) { ev.stopPropagation(); abrir(false); botao.focus(); } });
  document.addEventListener('mousedown', (ev) => { if (!painel.hidden && !raiz.contains(ev.target)) abrir(false); }); // um por formulário (o formulário é reaproveitado)

  let pedido = 0, espera;
  const carregar = () => {
    clearTimeout(espera);
    espera = setTimeout(async () => {
      const id = ++pedido;
      const c = cidade.value.trim(), u = uf.value.trim();
      if (c.length < 2 || u.length !== 2) { lista = []; desenharTudo(); return; }
      carregando = true; desenharItens();
      try {
        const r = await api('GET', `/v1/bairros?${new URLSearchParams({ uf: u, cidade: c, segmento: segmento.value })}`);
        if (id !== pedido) return;
        lista = r.bairros;
      } catch { if (id === pedido) lista = []; }
      carregando = false;
      // bairro marcado que não existe na nova lista sai da seleção
      for (const b of [...marcados]) if (!lista.some((x) => x.nome === b)) marcados.delete(b);
      desenharTudo();
    }, 300);
  };
  [segmento, cidade, uf].forEach((el) => el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', carregar));
  desenharTudo();
  carregar();
  return { raiz, chips, valores: () => [...marcados] };
}

// O formulário sobrevive à atualização automática da Visão geral (não perde o que foi digitado/marcado).
let formBuscaCache = null;

function formNovaBusca() {
  // Segmentos agrupados (Empresas, Lojistas, Autônomos) na ordem em que a Central os devolve
  const grupos = [...new Set(SEGMENTOS.map((s) => s.grupo || 'Empresas'))];
  const segmento = h('select', {}, grupos.map((g) => h('optgroup', { label: g },
    SEGMENTOS.filter((s) => (s.grupo || 'Empresas') === g).map((s) => h('option', { value: s.id }, s.nome)))));
  segmento.value = 'clinica_odontologica';
  const quantidade = h('input', { type: 'number', min: 1, max: 5000, value: 100 });
  const cidade = h('input', { value: 'Brasília' });
  const uf = h('input', { value: 'DF', maxlength: 2 });
  const bairros = seletorBairros({ segmento, cidade, uf });
  const botao = h('button', { class: 'botao azul', type: 'submit' }, 'Iniciar busca');
  return h('form', {
    class: 'cartao',
    onsubmit: async (ev) => {
      ev.preventDefault();
      botao.disabled = true;
      try {
        const criada = await api('POST', '/v1/buscas', {
          segmento: segmento.value, uf: uf.value.trim().toUpperCase(), cidade: cidade.value.trim(),
          bairros: bairros.valores(), sortear_bairro: bairros.valores().length === 0,
          quantidade_desejada: Number(quantidade.value),
        });
        aviso(criada.bairros ? `Bairro sorteado: ${criada.bairros[0]}. O motor começa em até 20 s.` : 'Busca criada. O motor começa em até 20 s.');
        formBuscaCache = null;
        render();
      } catch (e) { aviso(e.message); } finally { botao.disabled = false; }
    },
  },
    h('h2', {}, 'Nova busca'),
    h('div', { class: 'pilha' },
      h('div', { class: 'campo' }, h('label', {}, 'Segmento'), segmento),
      h('div', { class: 'campo' }, h('label', {}, 'Bairros'), bairros.raiz, bairros.chips,
        h('span', { class: 'ajuda' }, 'Nenhum marcado = sorteia um bairro da cidade que ainda não foi pesquisado. Se preferir, marque um ou mais. "Taguatinga" também inclui Taguatinga Norte, Sul e Centro.')),
      h('div', { class: 'grade', style: { gridTemplateColumns: '1fr 2fr 70px' } },
        h('div', { class: 'campo' }, h('label', {}, 'Quantidade'), quantidade),
        h('div', { class: 'campo' }, h('label', {}, 'Cidade'), cidade),
        h('div', { class: 'campo' }, h('label', {}, 'UF'), uf)),
      h('div', {}, botao)));
}

async function telaEmpresas(params) {
  const geracao = geracaoTela; // se o usuário trocar de aba antes de os dados chegarem, esta tela não desenha mais
  const filtros = {
    q: params.get('q') || '', classificacao: params.get('classificacao') || '', prioridade: params.get('prioridade') || '',
    status: params.get('status') || '', busca: params.get('busca') || '', canal: params.get('canal') || '',
    contato: params.get('contato') || '',
    pagina: Number(params.get('pagina') || 1),
  };
  const query = new URLSearchParams(Object.entries(filtros).filter(([, v]) => v).map(([k, v]) => [k, String(v)]));
  query.set('limite', '50');
  const r = await api('GET', `/v1/empresas?${query}`);
  atualizarMotor();

  const navegar = (mudar) => {
    const p = new URLSearchParams(Object.entries({ ...filtros, pagina: 1, ...mudar }).filter(([, v]) => v).map(([k, v]) => [k, String(v)]));
    location.hash = `#/empresas?${p}`;
  };
  const opcoes = (mapa, vazio) => [h('option', { value: '' }, vazio), ...Object.entries(mapa).map(([v, t]) => h('option', { value: v }, t))];
  const sel = (nome, mapa, vazio) => { const s = h('select', { onchange: () => navegar({ [nome]: s.value }) }, opcoes(mapa, vazio)); s.value = filtros[nome]; return s; };
  const busca = h('input', { placeholder: 'Buscar por nome ou CNPJ', value: filtros.q });
  busca.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') navegar({ q: busca.value.trim() }); });

  // abas por canal de contato, com contagem (respeitam os outros filtros)
  const totalCanais = Object.values(r.canais || {}).reduce((a, b) => a + b, 0);
  const aba = (valor, rotulo, n, extra) => h('button', {
    type: 'button', 'data-canal': valor, class: `aba-canal${filtros.canal === valor ? ' ativa' : ''}${extra ? ` ${extra}` : ''}`, onclick: () => navegar({ canal: valor }),
  }, rotulo, h('b', {}, (n || 0).toLocaleString('pt-BR')));

  // seleção para ações em lote
  const selecionadas = new Set();
  const barra = h('div', { class: 'barra-lote', hidden: true });
  const atualizarBarra = () => {
    barra.hidden = selecionadas.size === 0;
    const semZap = r.itens.filter((e) => selecionadas.has(e.oportunidade_id) && e.canal !== 'whatsapp').length;
    barra.replaceChildren(
      h('span', {}, `${selecionadas.size} selecionada${selecionadas.size > 1 ? 's' : ''}`),
      semZap > 0 && h('span', { class: 'ajuda' }, `${semZap} sem WhatsApp: ${semZap > 1 ? 'não entram' : 'não entra'} na fila da Julia.`),
      h('div', { class: 'acoes' },
        h('button', { class: 'botao azul pequeno', onclick: () => emLote('aprovada_para_contato', 'aprovadas para a Julia') }, 'Aprovar para a Julia'),
        h('button', { class: 'botao pequeno', onclick: () => emLote('revisada', 'marcadas como revisadas') }, 'Marcar revisadas'),
        h('button', { class: 'botao pequeno', onclick: () => emLote('descartada', 'descartadas') }, 'Descartar'),
        h('button', { class: 'botao-texto', onclick: () => { selecionadas.clear(); document.querySelectorAll('.tabela input[type=checkbox]').forEach((c) => { c.checked = false; }); atualizarBarra(); } }, 'Limpar')));
  };
  const emLote = async (status, texto) => {
    try {
      const x = await api('POST', '/v1/oportunidades/status-em-lote', { ids: [...selecionadas], status });
      aviso(`${x.atualizadas} ${texto}.${x.sem_whatsapp ? ` ${x.sem_whatsapp} sem WhatsApp ${x.sem_whatsapp > 1 ? 'ficaram' : 'ficou'} de fora.` : ''}`);
      render();
    } catch (e) { aviso(e.message); }
  };
  const caixa = (e) => {
    if (!e.oportunidade_id) return h('span');
    const c = h('input', { type: 'checkbox', class: 'marcar', 'aria-label': `Selecionar ${e.nome_fantasia}`,
      onclick: (ev) => ev.stopPropagation(),
      onchange: () => { c.checked ? selecionadas.add(e.oportunidade_id) : selecionadas.delete(e.oportunidade_id); atualizarBarra(); } });
    return c;
  };
  const todas = h('input', { type: 'checkbox', class: 'marcar', 'aria-label': 'Selecionar todas desta página', onchange: () => {
    document.querySelectorAll('.tabela tbody input[type=checkbox]').forEach((c) => { if (c.checked !== todas.checked) { c.checked = todas.checked; c.dispatchEvent(new Event('change')); } });
  } });

  const paginas = Math.max(1, Math.ceil(r.total / 50));
  if (geracao !== geracaoTela) return;
  $app.replaceChildren(
    h('div', { class: 'cabecalho' }, h('div', {},
      h('span', { class: 'indice mono' }, '(03) — Base'),
      h('h1', {}, 'Empre', h('em', {}, 'sas')),
      h('p', { class: 'legenda' }, `${r.total.toLocaleString('pt-BR')} encontradas${filtros.busca ? ' nesta busca' : ''}, ordenadas por score.`)),
      h('div', { class: 'acoes-cabecalho' },
        filtros.busca && h('a', { class: 'botao pequeno', href: '#/empresas' }, 'Ver todas'),
        ...(() => {
          const q = new URLSearchParams(Object.entries(filtros).filter(([k, v]) => v && k !== 'pagina').map(([k, v]) => [k, String(v)]));
          const link = (formato, rotulo, dica) => { q.set('formato', formato); return h('a', { class: 'botao pequeno', href: `/v1/empresas/exportar?${q}`, download: '', title: dica }, rotulo); };
          return r.total > 0 ? [link('csv', 'Exportar CSV', 'Planilha (Excel) com a lista filtrada, até 5.000 empresas. Empresas com opt-out ficam de fora.'),
            link('json', 'JSON', 'Para integrar com outro CRM ou com a Julia.')] : [];
        })())),
    h('div', { class: 'abas-canal', role: 'tablist', 'aria-label': 'Canal de contato' },
      aba('', 'Todas', totalCanais),
      aba('whatsapp', 'Com WhatsApp', r.canais.whatsapp, 'wa'),
      aba('fixo', 'Só telefone fixo', r.canais.fixo),
      aba('email', 'Só e-mail', r.canais.email),
      aba('sem_contato', 'Sem contato', r.canais.sem_contato)),
    h('div', { class: 'filtros' },
      busca,
      sel('classificacao', CLASSES, 'Toda presença'),
      sel('prioridade', { alta: 'Alta', media: 'Média', baixa: 'Baixa' }, 'Toda prioridade'),
      sel('status', STATUS, 'Todo status'),
      sel('contato', { meu: 'Contatadas por mim', julia: 'Contatadas pela Julia' }, 'Todo contato')),
    filtros.canal !== 'fixo' ? '' : h('p', { class: 'ajuda', style: { margin: '-6px 0 14px' } },
      'Telefone fixo não tem WhatsApp: a Julia não aborda essas empresas e elas não entram no funil. Dá para ligar ou procurar um celular no perfil do Google e registrar na “Verificação manual” da ficha.'),
    barra,
    h('div', { class: 'cartao', style: { padding: '14px 10px' } },
      r.itens.length === 0 ? h('div', { class: 'vazio' }, 'Nenhuma empresa com esses filtros.') :
        h('table', { class: 'tabela' },
          h('thead', {}, h('tr', {}, h('th', { class: 'col-marcar' }, todas), ['Empresa', 'Canal', 'Presença', 'Prioridade', 'Status'].map((c) => h('th', {}, c)), h('th', { class: 'num' }, 'Score'))),
          h('tbody', {}, r.itens.map((e) => h('tr', { onclick: () => { location.hash = `#/empresa/${e.id}`; } },
            h('td', { class: 'col-marcar' }, caixa(e)),
            h('td', {}, h('div', { class: 'item-titulo' }, e.nome_fantasia), h('div', { class: 'item-sub' }, [nomeSegmento(e.segmento), e.bairro].filter(Boolean).join(' · '))),
            h('td', {}, chipCanal(e.canal, e.telefone)),
            h('td', {}, etiquetaClasse(e.classificacao)),
            h('td', {}, etiquetaPrioridade(e.prioridade) || h('span', { class: 'item-sub' }, '—')),
            h('td', { class: 'item-sub' }, STATUS[e.status] || '—', e.contato_manual && h('div', { class: 'assumida' }, 'Contato seu')),
            h('td', { class: 'num score' }, e.lead_score ?? '—')))))),
    h('div', { class: 'paginacao' },
      h('button', { class: 'botao pequeno', disabled: filtros.pagina <= 1, onclick: () => navegar({ ...filtros, pagina: filtros.pagina - 1 }) }, 'Anterior'),
      h('span', {}, `Página ${filtros.pagina} de ${paginas}`),
      h('button', { class: 'botao pequeno', disabled: filtros.pagina >= paginas, onclick: () => navegar({ ...filtros, pagina: filtros.pagina + 1 }) }, 'Próxima')),
  );
}

// ------------------------------------------------------------------ funil (CRM)
const ETAPAS = [
  ['revisar', 'A revisar', 'revisada'],
  ['aprovada_para_contato', 'Na fila da Julia', 'aprovada_para_contato'],
  ['manual', 'Contatadas por mim', 'contato_manual'], // não é um status: registra o contato de quem usa o painel
  ['abordada', 'Abordadas pela Julia', 'abordada'],
  ['respondeu', 'Responderam', 'respondeu'],
  ['reuniao', 'Reunião marcada', 'reuniao'],
  ['proposta', 'Proposta', 'proposta'],
  ['ganha', 'Ganhas', 'ganha'],
  ['perdida', 'Perdidas', 'perdida'],
];

const relativo = (iso) => {
  if (!iso) return '';
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 60) return `há ${Math.max(1, min)} min`;
  if (min < 60 * 24) return `há ${Math.round(min / 60)} h`;
  return `há ${Math.round(min / 1440)} d`;
};

async function telaFunil() {
  const geracao = geracaoTela; // se o usuário trocar de aba antes de os dados chegarem, esta tela não desenha mais
  const r = await api('GET', '/v1/pipeline'); // só vem quem tem WhatsApp
  atualizarMotor();

  const prazos = r.prazos || {};
  const parada = (op) => {
    if (op.etapa === 'reuniao' && op.reuniao_em) return new Date(op.reuniao_em) < Date.now() - 86400000; // reunião passou e ninguém registrou
    if (op.etapa === 'proposta' && op.previsao_fechamento) return op.previsao_fechamento < hojeISO();
    return prazos[op.etapa] != null && op.dias_na_etapa >= prazos[op.etapa];
  };
  const valores = r.valores || {};
  const diasTexto = (d) => (d < 1 ? 'hoje' : `${d} d`);
  let dobradas = new Set(['perdida']);
  try { const salvo = JSON.parse(localStorage.getItem('ionext-funil-dobradas') || 'null'); if (Array.isArray(salvo)) dobradas = new Set(salvo); } catch { /* padrão */ }
  const alternarDobra = (chave) => {
    dobradas.has(chave) ? dobradas.delete(chave) : dobradas.add(chave);
    try { localStorage.setItem('ionext-funil-dobradas', JSON.stringify([...dobradas])); } catch { /* sem storage */ }
    render();
  };

  // "Contatadas por mim" só recebe quem ainda não respondeu; o que a pessoa contatou não vira abordagem da Julia
  const recusa = (op, status) => (status === 'contato_manual' && !['revisar', 'aprovada_para_contato', 'abordada'].includes(op.etapa)
    ? 'Esta empresa já passou do primeiro contato.'
    : status === 'abordada' && op.etapa !== 'abordada' && !(op.ultimo_envio && op.ultimo_envio.status === 'enviado')
      ? 'A Julia ainda não falou com esta empresa. Se foi você, use “Contatadas por mim”.'
      : op.etapa === 'manual' && status === 'abordada' ? 'Este contato é seu. Para desfazer, abra a ficha da empresa.' : null);

  const mover = async (op, status) => {
    const motivo = recusa(op, status);
    if (motivo) { aviso(motivo); render(); return; }
    if (status === 'contato_manual') { await registrarContatoProprio(op.id, op.nome_fantasia); render(); return; }
    let extra = {};
    if (status === 'perdida') {
      const m = await pedirMotivoPerda(op.nome_fantasia);
      if (!m) { render(); return; } // cancelou: o cartão volta para onde estava
      extra = m;
    }
    try {
      await api('PATCH', `/v1/oportunidades/${op.id}`, { status, ...extra });
      aviso(`Movida para “${STATUS[status]}”.`);
      render();
    } catch (e) { aviso(e.message); render(); } // recusou: o cartão volta para onde estava
  };

  const cartaoOp = (op) => {
    const menu = h('select', { class: 'mover', 'aria-label': `Mover ${op.nome_fantasia}`, onclick: (ev) => ev.stopPropagation(),
      onchange: () => menu.value && mover(op, menu.value) },
      h('option', { value: '' }, 'Mover para…'),
      ETAPAS.filter(([k, , status]) => k !== op.etapa && !recusa(op, status)).map(([, rotulo, status]) => h('option', { value: status }, rotulo)),
      h('option', { value: 'descartada' }, 'Descartar'));
    const envio = op.ultimo_envio;
    const linhaNeo = envio
      ? `Julia: ${envio.tipo === 'primeira' ? '1ª mensagem' : 'follow-up'} ${envio.status === 'enviado' ? 'enviada' : envio.status} ${relativo(envio.quando)}`
      : null;
    return h('article', {
      class: `card-op${op.canal === 'whatsapp' ? '' : ' sem-zap'}${parada(op) ? ' parada' : ''}`, draggable: 'true', tabindex: '0',
      'data-nome': `${op.nome_fantasia} ${op.bairro || ''}`.toLowerCase(), 'data-id': op.id,
      ondragstart: (ev) => {
        ev.dataTransfer.setData('text/plain', op.id); ev.dataTransfer.effectAllowed = 'move';
        const el = ev.currentTarget; requestAnimationFrame(() => el.classList.add('arrastando'));
      },
      ondragend: (ev) => ev.currentTarget.classList.remove('arrastando'),
      onclick: () => { location.hash = `#/empresa/${op.empresa_id}`; },
      onkeydown: (ev) => { if (ev.key === 'Enter') location.hash = `#/empresa/${op.empresa_id}`; },
    },
      h('div', { class: 'card-topo' }, h('span', { class: 'card-nome' }, op.nome_fantasia), h('span', { class: 'score' }, op.lead_score ?? '—')),
      h('div', { class: 'item-sub' }, [op.bairro, focoOferta(op.oferta)].filter(Boolean).join(' · ')),
      h('div', { class: 'card-linha' }, chipCanal(op.canal, op.telefone), etiquetaPrioridade(op.prioridade),
        op.oferta && h('span', { class: 'card-oferta', title: 'O que a Julia oferece primeiro' }, `Oferta: ${OFERTA_CURTA[op.oferta] || op.oferta}`)),
      op.etapa === 'reuniao' && op.reuniao_em && h('div', { class: 'card-negocio' }, `Reunião ${diaReuniao(op.reuniao_em)}`),
      ['proposta', 'ganha', 'perdida'].includes(op.etapa) && (op.proposta_valor != null || op.previsao_fechamento) && h('div', { class: 'card-negocio' },
        [op.proposta_valor != null && moeda(op.proposta_valor), op.etapa === 'proposta' && op.previsao_fechamento && `fecha ${dataCurta(op.previsao_fechamento)}`].filter(Boolean).join(' · ')),
      op.etapa === 'perdida' && op.motivo_perda && h('div', { class: 'card-negocio' }, `Motivo: ${MOTIVOS_PERDA[op.motivo_perda].toLowerCase()}`),
      op.contato_manual ? h('div', { class: 'card-neo assumida' }, 'Contato feito por você')
        : op.neo_pausado_em ? h('div', { class: 'card-neo assumida' }, 'Conversa com você') : linhaNeo && h('div', { class: 'card-neo' }, linhaNeo),
      op.ultima_interacao && h('div', { class: 'card-neo' }, `Última interação ${relativo(op.ultima_interacao)}`),
      h('div', { class: 'card-pe' },
        h('span', { class: 'dias', title: `Nesta etapa desde ${quando(op.etapa_desde)}` },
          parada(op) ? `Parada · ${op.dias_na_etapa} d` : `Na etapa · ${diasTexto(op.dias_na_etapa)}`),
        menu));
  };

  const porId = new Map();
  Object.values(r.etapas).forEach((e) => e.itens.forEach((op) => porId.set(op.id, op)));

  const coluna = ([chave, rotulo, status]) => {
    const etapa = r.etapas[chave] || { total: 0, itens: [] };
    const col = h('section', { class: `coluna etapa-${chave}${dobradas.has(chave) ? ' dobrada' : ''}`, 'aria-label': rotulo,
      onclick: dobradas.has(chave) ? () => alternarDobra(chave) : null,
      ondragover: (ev) => { ev.preventDefault(); col.classList.add('alvo'); },
      ondragleave: () => col.classList.remove('alvo'),
      ondrop: (ev) => {
        ev.preventDefault(); col.classList.remove('alvo');
        const op = porId.get(ev.dataTransfer.getData('text/plain'));
        if (!op || op.etapa === chave) return;
        // move o cartão na hora (a API confirma em seguida e a tela se atualiza sem piscar)
        const cartao = kanban.querySelector(`[data-id="${op.id}"]`);
        if (cartao) {
          col.querySelector('.coluna-vazia')?.remove();
          col.querySelector('header').after(cartao);
          cartao.classList.remove('arrastando');
          cartao.classList.add('chegou');
        }
        mover(op, status);
      } },
      h('header', {}, h('span', {}, rotulo),
        h('span', { class: 'coluna-acoes' },
          etapa.itens.filter(parada).length > 0 && !dobradas.has(chave) && h('span', { class: 'paradas', title: `Paradas há ${prazos[chave]} dias ou mais` }, `${etapa.itens.filter(parada).length} parada${etapa.itens.filter(parada).length > 1 ? 's' : ''}`),
          valores[chave] && valores[chave].com_valor > 0 && !dobradas.has(chave) && h('span', { class: 'valor-etapa', title: `Soma de ${valores[chave].com_valor} com valor informado` }, moeda(valores[chave].valor)),
          h('b', {}, etapa.total),
          (chave === 'perdida' || chave === 'ganha') && h('button', { class: 'dobrar', type: 'button', title: dobradas.has(chave) ? 'Mostrar coluna' : 'Recolher coluna',
            'aria-label': dobradas.has(chave) ? `Mostrar ${rotulo}` : `Recolher ${rotulo}`, onclick: (ev) => { ev.stopPropagation(); alternarDobra(chave); } }, dobradas.has(chave) ? '›' : '‹'))),
      dobradas.has(chave) ? null : etapa.itens.length === 0 ? h('div', { class: 'coluna-vazia' }, 'Nada aqui') : etapa.itens.map(cartaoOp),
      !dobradas.has(chave) && etapa.total > etapa.itens.length && h('a', { class: 'coluna-mais', href: `#/empresas?status=${status === 'revisada' ? 'nova' : chave === 'manual' ? 'abordada' : status}${chave === 'manual' ? '&contato=meu' : chave === 'abordada' ? '&contato=julia' : ''}${['revisar', 'aprovada_para_contato'].includes(chave) ? '&canal=whatsapp' : ''}` }, `+ ${etapa.total - etapa.itens.length} na lista`));
    return col;
  };

  // colunas recolhidas vão para o fim, estreitas
  const abertas = ETAPAS.filter(([k]) => !dobradas.has(k));
  const fechadas = ETAPAS.filter(([k]) => dobradas.has(k));
  const kanban = h('div', { class: `kanban${fechadas.length ? ' com-dobrada' : ''}`,
    style: fechadas.length ? { gridTemplateColumns: `repeat(${abertas.length}, minmax(232px, 1fr))${' 52px'.repeat(fechadas.length)}` } : null },
    [...abertas, ...fechadas].map(coluna));
  const buscaFunil = h('input', { type: 'search', class: 'busca-funil', placeholder: 'Filtrar cartões…', 'aria-label': 'Filtrar cartões do funil',
    oninput: () => {
      const t = buscaFunil.value.trim().toLowerCase();
      kanban.querySelectorAll('.card-op').forEach((c) => { c.hidden = !!t && !c.dataset.nome.includes(t); });
    } });

  if (geracao !== geracaoTela) return;
  $app.replaceChildren(
    h('div', { class: 'cabecalho' }, h('div', {},
      h('span', { class: 'indice mono' }, '(02) — CRM'),
      h('h1', {}, 'Fu', h('em', {}, 'nil')),
      h('p', { class: 'legenda' }, 'Arraste os cartões entre as etapas ou use “Mover para…”. Só entram empresas com WhatsApp; as outras ficam em Empresas. A Julia aborda quem está em “Na fila da Julia”; quem você mesmo chamou fica em “Contatadas por mim”. Quando “A revisar” zera, uma busca nova começa sozinha.'))),
    h('div', { class: 'linha-filtros' },
      buscaFunil),
    kanban);
  $app.classList.add('largo');
}

// ------------------------------------------------------------------ demandas
const COLUNAS_DEMANDA = [['a_fazer', 'A fazer'], ['andamento', 'Em andamento'], ['aguardando', 'Aguardando cliente'], ['concluida', 'Concluída']];
const TIPOS_DEMANDA = { sites: 'Sites & Landing Pages', atendimento: 'Atendimento', agendamento: 'Agendamento', acompanhamento: 'Acompanhamento',
  dashboards: 'Dashboards', interno: 'Interno', outro: 'Outro' };
const clienteDemanda = (d) => d.empresa_nome || d.cliente_nome || null;
// sugestões do campo Projeto (os já usados nas demandas entram junto)
const PROJETOS_DEMANDA = ['IONEXT Prospect Intelligence', 'Site IONEXT', 'Neo', 'Jarvis'];
const prazoDemanda = (d) => {
  if (!d.prazo) return null;
  const hoje = hojeISO();
  const atrasada = d.status !== 'concluida' && d.prazo < hoje;
  const dias = Math.round((new Date(`${d.prazo}T12:00`) - new Date(`${hoje}T12:00`)) / 86400000);
  const texto = d.status === 'concluida' ? `prazo ${dataCurta(d.prazo)}`
    : dias === 0 ? 'vence hoje' : dias === 1 ? 'vence amanhã' : atrasada ? `atrasada ${-dias} d` : `até ${dataCurta(d.prazo)}`;
  return { texto, classe: atrasada ? 'atrasada' : dias <= 1 && d.status !== 'concluida' ? 'perto' : '' };
};

/** Criar ou editar uma demanda. Resolve com a demanda salva, 'apagada', ou null se cancelou. */
function editarDemanda(base = {}) {
  return new Promise(async (resolver) => {
    const nova = !base.id;
    let d = { tipo: 'outro', status: 'a_fazer', prioridade: 'media', checklist: [], ...base };
    let notas = [];
    if (!nova) {
      try { const det = await api('GET', `/v1/demandas/${d.id}`); d = det; notas = det.lista_notas || []; }
      catch (e) { aviso(e.message); resolver(null); return; }
    }
    let empresa = d.empresa_id ? { id: d.empresa_id, nome_fantasia: d.empresa_nome } : null;
    const checklist = (d.checklist || []).map((x) => ({ ...x }));

    const titulo = h('input', { id: 'dm-titulo', maxlength: '160', value: d.titulo || '', placeholder: 'Ex.: Criar o site da Clínica Sorriso', required: true });
    const descricao = h('textarea', { id: 'dm-desc', rows: '3', maxlength: '4000', placeholder: 'Detalhes, combinados, links de referência…' }, d.descricao || '');
    const sel = (id, opcoes, valor) => h('select', { id }, opcoes.map(([v, r]) => h('option', { value: v, selected: v === valor }, r)));
    const tipo = sel('dm-tipo', Object.entries(TIPOS_DEMANDA), d.tipo);
    const status = sel('dm-status', COLUNAS_DEMANDA, d.status);
    const prioridade = sel('dm-prio', [['alta', 'Alta'], ['media', 'Média'], ['baixa', 'Baixa']], d.prioridade);
    const prazo = h('input', { id: 'dm-prazo', type: 'date', value: d.prazo || '', required: true });
    const valor = h('input', { id: 'dm-valor', type: 'number', min: '0', step: '50', value: d.valor != null ? String(d.valor) : '', placeholder: 'Opcional' });

    // projeto: para qual projeto é a demanda (escolhe da lista ou digita um novo)
    const listaProjetos = h('datalist', { id: 'dm-projetos' }, PROJETOS_DEMANDA.map((p) => h('option', { value: p })));
    const projeto = h('input', { id: 'dm-projeto', list: 'dm-projetos', autocomplete: 'off', maxlength: '120', value: d.projeto || '',
      placeholder: 'Ex.: Site IONEXT (escolha ou digite)' });
    api('GET', '/v1/demandas/projetos').then((usados) => {
      const todos = [...new Set([...PROJETOS_DEMANDA, ...usados])];
      listaProjetos.replaceChildren(...todos.map((p) => h('option', { value: p })));
    }).catch(() => {});

    // cliente: empresa da base (busca) ou nome livre
    const clienteCampo = h('input', { id: 'dm-cliente', autocomplete: 'off', maxlength: '160', value: empresa ? empresa.nome_fantasia : (d.cliente_nome || ''),
      placeholder: 'Empresa da base ou nome do cliente (vazio = interno)' });
    const sugestoes = h('div', { class: 'dm-sugestoes', role: 'listbox', hidden: true });
    const marcaBase = h('span', { class: 'dm-base', hidden: !empresa }, 'da base');
    let t;
    clienteCampo.addEventListener('input', () => {
      empresa = null; marcaBase.hidden = true;
      clearTimeout(t);
      const q = clienteCampo.value.trim();
      if (q.length < 2) { sugestoes.hidden = true; return; }
      t = setTimeout(async () => {
        try {
          const r = await api('GET', `/v1/empresas?q=${encodeURIComponent(q)}&limite=6`);
          sugestoes.replaceChildren(...r.itens.map((e) => h('button', { type: 'button', role: 'option', onclick: () => {
            empresa = e; clienteCampo.value = e.nome_fantasia; marcaBase.hidden = false; sugestoes.hidden = true;
          } }, h('span', {}, e.nome_fantasia), h('small', {}, [e.bairro, e.cidade].filter(Boolean).join(', ')))));
          sugestoes.hidden = r.itens.length === 0;
        } catch { sugestoes.hidden = true; }
      }, 220);
    });
    clienteCampo.addEventListener('blur', () => setTimeout(() => { sugestoes.hidden = true; }, 150));

    // checklist
    const listaCheck = h('div', { class: 'dm-check' });
    const novoItem = h('input', { placeholder: 'Adicionar item e Enter', maxlength: '200', 'aria-label': 'Novo item do checklist' });
    const desenharCheck = () => listaCheck.replaceChildren(...checklist.map((x, i) => h('label', { class: `dm-item${x.feito ? ' feito' : ''}` },
      h('input', { type: 'checkbox', checked: x.feito, onchange: (ev) => { x.feito = ev.target.checked; desenharCheck(); } }),
      h('span', {}, x.texto),
      h('button', { type: 'button', class: 'botao-texto remover', 'aria-label': `Tirar ${x.texto}`, onclick: (ev) => { ev.preventDefault(); checklist.splice(i, 1); desenharCheck(); } }, '×'))));
    novoItem.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Enter') return;
      ev.preventDefault();
      const v = novoItem.value.trim();
      if (v && checklist.length < 50) { checklist.push({ texto: v, feito: false }); novoItem.value = ''; desenharCheck(); }
    });
    desenharCheck();

    // notas (só em demanda existente)
    const listaNotas = h('div', { class: 'dm-notas' });
    const desenharNotas = () => listaNotas.replaceChildren(...notas.map((n) => h('div', { class: 'dm-nota' },
      h('p', {}, n.texto), h('small', {}, quando(n.criado_em)))));
    desenharNotas();
    const novaNota = h('textarea', { rows: '2', maxlength: '2000', placeholder: 'Anotar andamento, combinado com o cliente…', 'aria-label': 'Nova anotação' });
    const botaoNota = h('button', { type: 'button', class: 'botao pequeno', onclick: async () => {
      const texto = novaNota.value.trim(); if (!texto) return;
      try { notas.unshift(await api('POST', `/v1/demandas/${d.id}/notas`, { texto })); novaNota.value = ''; desenharNotas(); mudouAlgo = true; }
      catch (e) { aviso(e.message); }
    } }, 'Anotar');

    const erro = h('div', { class: 'erro', role: 'alert' });
    let mudouAlgo = false;
    const salvar = async (ev) => {
      ev.preventDefault();
      if (!titulo.value.trim()) { erro.textContent = 'Dê um título para a demanda.'; titulo.focus(); return; }
      if (!prazo.value) { erro.textContent = 'Informe a data de vencimento.'; prazo.focus(); return; }
      const corpo = {
        titulo: titulo.value.trim(), descricao: descricao.value.trim() || null, tipo: tipo.value, status: status.value, prioridade: prioridade.value,
        prazo: prazo.value, valor: valor.value === '' ? null : Number(valor.value), checklist,
        empresa_id: empresa ? empresa.id : null, cliente_nome: empresa ? null : (clienteCampo.value.trim() || null),
        projeto: projeto.value.trim() || null,
      };
      try {
        const salva = nova ? await api('POST', '/v1/demandas', corpo) : await api('PATCH', `/v1/demandas/${d.id}`, corpo);
        aviso(nova ? 'Demanda criada' : 'Demanda salva');
        fechar(salva);
      } catch (e) { erro.textContent = e.message; }
    };
    const arquivar = async () => {
      try { await api('PATCH', `/v1/demandas/${d.id}`, { arquivada: true }); aviso('Demanda arquivada'); fechar('apagada'); } catch (e) { aviso(e.message); }
    };
    const apagar = async (ev) => {
      const b = ev.currentTarget;
      if (!b.classList.contains('armado')) { b.classList.add('armado'); b.textContent = 'Confirmar: apagar de vez'; return; }
      try { await api('DELETE', `/v1/demandas/${d.id}`); aviso('Demanda apagada'); fechar('apagada'); } catch (e) { aviso(e.message); }
    };

    const campo = (rotulo, el, id) => h('div', { class: 'campo' }, h('label', { for: id }, rotulo), el);
    const dlg = h('dialog', { class: 'dialogo dialogo-demanda', 'aria-labelledby': 'dm-tit' },
      h('form', { method: 'dialog', novalidate: true, onsubmit: salvar },
        h('div', { class: 'dm-topo' },
          h('h2', { id: 'dm-tit' }, nova ? 'Nova ' : 'Editar ', h('em', {}, 'demanda')),
          !nova && h('span', { class: 'legenda' }, `Criada ${quando(d.criado_em)}`)),
        campo('Título', titulo, 'dm-titulo'),
        h('div', { class: 'campo' }, h('label', { for: 'dm-projeto' }, 'Projeto'), projeto, listaProjetos),
        h('div', { class: 'campo dm-cliente-campo' }, h('label', { for: 'dm-cliente' }, 'Cliente ', marcaBase), clienteCampo, sugestoes),
        h('div', { class: 'dm-grade' },
          campo('Produto / tipo', tipo, 'dm-tipo'), campo('Status', status, 'dm-status'), campo('Prioridade', prioridade, 'dm-prio'),
          campo('Vencimento *', prazo, 'dm-prazo'), campo('Valor (R$)', valor, 'dm-valor')),
        campo('Descrição', descricao, 'dm-desc'),
        h('div', { class: 'campo' }, h('span', { class: 'rotulo-campo' }, 'Checklist'), listaCheck, novoItem),
        !nova && h('div', { class: 'campo' }, h('span', { class: 'rotulo-campo' }, 'Anotações'),
          h('div', { class: 'dm-nova-nota' }, novaNota, botaoNota), listaNotas),
        erro,
        h('div', { class: 'acoes dm-acoes' },
          !nova && h('button', { type: 'button', class: 'botao-texto perigo-texto', onclick: apagar }, 'Apagar'),
          !nova && h('button', { type: 'button', class: 'botao-texto', onclick: arquivar }, 'Arquivar'),
          h('span', { class: 'espaco' }),
          h('button', { type: 'button', class: 'botao pequeno', onclick: () => fechar(mudouAlgo ? 'mudou' : null) }, 'Cancelar'),
          h('button', { type: 'submit', class: 'botao pequeno azul' }, nova ? 'Criar demanda' : 'Salvar'))));
    let feito = false;
    const fechar = (v) => { if (feito) return; feito = true; dlg.close(); dlg.remove(); resolver(v); };
    dlg.addEventListener('cancel', (ev) => { ev.preventDefault(); fechar(mudouAlgo ? 'mudou' : null); });
    document.body.append(dlg);
    dlg.showModal();
    if (nova) titulo.focus();
  });
}

async function telaDemandas(params) {
  const geracao = geracaoTela; // se o usuário trocar de aba antes de os dados chegarem, esta tela não desenha mais
  const lista = await api('GET', '/v1/demandas');
  atualizarMotor();
  const filtroTipo = params.get('tipo') || '';
  const porId = new Map(lista.map((d) => [d.id, d]));

  const abrir = async (base) => { const r = await editarDemanda(base); if (r) render(); };

  const mover = async (d, status) => {
    try {
      await api('PATCH', `/v1/demandas/${d.id}`, { status });
      if (status !== d.status) aviso(`Movida para “${COLUNAS_DEMANDA.find(([k]) => k === status)[1]}”.`);
      render();
    } catch (e) { aviso(e.message); render(); }
  };

  const cartao = (d) => {
    const p = prazoDemanda(d);
    const feitos = (d.checklist || []).filter((x) => x.feito).length;
    const total = (d.checklist || []).length;
    const menu = h('select', { class: 'mover', 'aria-label': `Mover ${d.titulo}`, onclick: (ev) => ev.stopPropagation(),
      onchange: () => menu.value && mover(d, menu.value) },
      h('option', { value: '' }, 'Mover para…'),
      COLUNAS_DEMANDA.filter(([k]) => k !== d.status).map(([k, r]) => h('option', { value: k }, r)));
    return h('article', { class: `card-op card-demanda prio-${d.prioridade}${p && p.classe === 'atrasada' ? ' parada' : ''}`, draggable: 'true', tabindex: '0',
      'data-id': d.id, 'data-texto': `${d.titulo} ${clienteDemanda(d) || ''} ${d.projeto || ''}`.toLowerCase(),
      ondragstart: (ev) => { ev.dataTransfer.setData('text/plain', d.id); ev.dataTransfer.effectAllowed = 'move'; const el = ev.currentTarget; requestAnimationFrame(() => el.classList.add('arrastando')); },
      ondragend: (ev) => ev.currentTarget.classList.remove('arrastando'),
      onclick: () => abrir(d), onkeydown: (ev) => { if (ev.key === 'Enter') abrir(d); } },
      h('div', { class: 'card-topo' }, h('span', { class: 'card-nome' }, d.titulo), d.prioridade === 'alta' && h('span', { class: 'etiqueta e-alta' }, 'Alta')),
      (d.projeto || clienteDemanda(d)) && h('div', { class: 'item-sub' }, [d.projeto, clienteDemanda(d)].filter(Boolean).join(' · ')),
      h('div', { class: 'card-linha' },
        h('span', { class: `chip-tipo tipo-${d.tipo}` }, TIPOS_DEMANDA[d.tipo]),
        d.valor != null && h('span', { class: 'card-valor' }, moeda(d.valor))),
      h('div', { class: 'card-pe' },
        h('div', { class: 'card-rodape' },
          p && h('span', { class: `prazo ${p.classe}` }, p.texto),
          total > 0 && h('span', { class: `dm-progresso${feitos === total ? ' completo' : ''}`, title: 'Checklist' },
            h('span', { class: 'dm-barra' }, h('span', { style: { width: `${Math.round((feitos / total) * 100)}%` } })), `${feitos}/${total}`),
          d.notas > 0 && h('span', { class: 'n-notas', title: 'Anotações' }, `${d.notas} nota${d.notas > 1 ? 's' : ''}`)),
        menu));
  };

  const coluna = ([status, rotulo]) => {
    const itens = lista.filter((d) => d.status === status && (!filtroTipo || d.tipo === filtroTipo));
    const atrasadas = itens.filter((d) => prazoDemanda(d)?.classe === 'atrasada').length;
    const col = h('section', { class: `coluna dm-coluna dm-${status}`, 'aria-label': rotulo,
      ondragover: (ev) => { ev.preventDefault(); col.classList.add('alvo'); },
      ondragleave: (ev) => { if (!col.contains(ev.relatedTarget)) col.classList.remove('alvo'); },
      ondrop: (ev) => {
        ev.preventDefault(); col.classList.remove('alvo');
        const id = ev.dataTransfer.getData('text/plain'); const d = porId.get(id);
        if (!d || d.status === status) return;
        // a coluna se organiza sozinha (prioridade e vencimento): o cartão entra no lugar certo quando a tela atualiza
        const el = document.querySelector(`.card-demanda[data-id="${id}"]`);
        if (el) { col.querySelector('.coluna-vazia')?.remove(); col.querySelector('header').after(el); el.classList.remove('arrastando'); el.classList.add('chegou'); }
        mover(d, status);
      } },
      h('header', {}, h('span', {}, rotulo), h('span', { class: 'coluna-acoes' },
        atrasadas > 0 && h('span', { class: 'paradas' }, `${atrasadas} atrasada${atrasadas > 1 ? 's' : ''}`),
        h('b', {}, itens.length),
        status !== 'concluida' && h('button', { type: 'button', class: 'dobrar', title: `Nova demanda em ${rotulo}`, 'aria-label': `Nova demanda em ${rotulo}`,
          onclick: () => abrir({ status }) }, '+'))),
      itens.length === 0 ? h('div', { class: 'coluna-vazia' }, status === 'a_fazer' ? 'Nenhuma demanda. Clique em + para criar.' : 'Nada aqui') : itens.map(cartao),
      status === 'concluida' && itens.length > 0 && h('div', { class: 'coluna-mais' }, 'Concluídas dos últimos 30 dias'));
    return col;
  };

  const abertas = lista.filter((d) => d.status !== 'concluida');
  const kpis = h('div', { class: 'dm-resumo' },
    h('span', {}, h('b', {}, abertas.length), ' abertas'),
    h('span', { class: abertas.some((d) => prazoDemanda(d)?.classe === 'atrasada') ? 'ruim' : '' },
      h('b', {}, abertas.filter((d) => prazoDemanda(d)?.classe === 'atrasada').length), ' atrasadas'),
    h('span', {}, h('b', {}, abertas.filter((d) => d.status === 'aguardando').length), ' aguardando cliente'),
    abertas.some((d) => d.valor != null) && h('span', {}, h('b', {}, moeda(abertas.reduce((t, d) => t + (d.valor || 0), 0))), ' em aberto'));

  const kanban = h('div', { class: 'kanban dm-kanban' }, COLUNAS_DEMANDA.map(coluna));
  const busca = h('input', { type: 'search', class: 'busca-funil', placeholder: 'Filtrar demandas…', 'aria-label': 'Filtrar demandas',
    oninput: () => { const t = busca.value.trim().toLowerCase(); kanban.querySelectorAll('.card-demanda').forEach((c) => { c.hidden = !!t && !c.dataset.texto.includes(t); }); } });
  const filtro = (valor, rotulo) => h('a', { class: `aba-canal${filtroTipo === valor ? ' ativa' : ''}`, 'data-canal': valor, href: `#/demandas${valor ? `?tipo=${valor}` : ''}` }, rotulo);

  if (geracao !== geracaoTela) return;
  $app.replaceChildren(
    h('div', { class: 'cabecalho' },
      h('div', {},
        h('span', { class: 'indice mono' }, '(06) — Operação'),
        h('h1', {}, 'Deman', h('em', {}, 'das')),
        h('p', { class: 'legenda' }, 'Trabalhos de cliente e tarefas internas. Em cada coluna, primeiro as de prioridade alta e, dentro dela, as que vencem antes. Arraste entre colunas ou clique para editar.')),
      h('button', { class: 'botao azul', type: 'button', onclick: () => abrir({}) }, '+ Nova demanda')),
    kpis,
    h('div', { class: 'linha-filtros' },
      h('div', { class: 'abas-canal' }, filtro('', 'Todas'), filtro('sites', 'Sites'), filtro('atendimento', 'Atendimento'),
        filtro('agendamento', 'Agendamento'), filtro('acompanhamento', 'Acompanhamento'), filtro('dashboards', 'Dashboards'), filtro('interno', 'Interno')),
      busca),
    kanban);
  $app.classList.add('largo');
}

// ------------------------------------------------------------------ calendário
/** Mês a mês: demandas (vencimento), reuniões do funil e compromissos (painel e Google Agenda). */
const TIPOS_COMPROMISSO = { reuniao: 'Reunião', compromisso: 'Compromisso', lembrete: 'Lembrete' };
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const SEMANA = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'];
const isoDia = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const hora = (iso) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const CAMADAS_CAL = [['demandas', 'Demandas'], ['reunioes', 'Reuniões do funil'], ['compromissos', 'Compromissos']];
const CHAVE_CAMADAS = 'ionext-calendario-camadas';
function lerCamadas() {
  try { const v = JSON.parse(localStorage.getItem(CHAVE_CAMADAS)); if (Array.isArray(v)) return new Set(v); } catch { /* sem armazenamento */ }
  return new Set(CAMADAS_CAL.map(([k]) => k));
}

/** Criar ou editar um compromisso. Resolve com o salvo, 'apagado' ou null. */
function editarCompromisso(base = {}) {
  return new Promise((resolver) => {
    const novo = !base.id;
    const doGoogle = base.origem === 'google';
    const c = { tipo: 'reuniao', dia_inteiro: false, ...base };
    const ini = c.inicio ? new Date(c.inicio) : null;
    const fimD = c.fim ? new Date(c.fim) : null;
    const hm = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

    const titulo = h('input', { id: 'cp-titulo', maxlength: '200', value: c.titulo || '', placeholder: 'Ex.: Reunião com a Clínica Sorriso', required: true });
    const tipo = h('select', { id: 'cp-tipo' }, Object.entries(TIPOS_COMPROMISSO).map(([v, r]) => h('option', { value: v, selected: v === c.tipo }, r)));
    const dia = h('input', { id: 'cp-dia', type: 'date', value: ini ? isoDia(ini) : (c.dia || hojeISO()), required: true });
    const inicio = h('input', { id: 'cp-inicio', type: 'time', value: ini && !c.dia_inteiro ? hm(ini) : '09:00' });
    const fim = h('input', { id: 'cp-fim', type: 'time', value: fimD && !c.dia_inteiro ? hm(fimD) : (ini && !c.dia_inteiro ? hm(new Date(ini.getTime() + 3600000)) : '10:00') });
    const diaInteiro = h('input', { id: 'cp-dia-inteiro', class: 'marcar', type: 'checkbox', checked: !!c.dia_inteiro });
    const horarios = h('div', { class: 'cp-horas' },
      h('div', { class: 'campo' }, h('label', { for: 'cp-inicio' }, 'Início'), inicio),
      h('div', { class: 'campo' }, h('label', { for: 'cp-fim' }, 'Fim'), fim));
    const ajustarHoras = () => { horarios.hidden = diaInteiro.checked; };
    diaInteiro.addEventListener('change', ajustarHoras); ajustarHoras();
    const local = h('input', { id: 'cp-local', maxlength: '300', value: c.local || '', placeholder: 'Endereço ou “online”' });
    const link = h('input', { id: 'cp-link', type: 'url', maxlength: '1000', value: c.link || '', placeholder: 'https://meet.google.com/…' });
    const descricao = h('textarea', { id: 'cp-desc', rows: '3', maxlength: '4000', placeholder: 'Pauta, quem vai, o que levar…' }, c.descricao || '');
    if (doGoogle) [titulo, tipo, dia, inicio, fim, diaInteiro, local, link, descricao].forEach((el) => { el.disabled = true; });

    const erro = h('div', { class: 'erro', role: 'alert' });
    const salvar = async (ev) => {
      ev.preventDefault();
      if (doGoogle) { fechar(null); return; }
      if (!titulo.value.trim()) { erro.textContent = 'Dê um título.'; titulo.focus(); return; }
      if (!dia.value) { erro.textContent = 'Informe o dia.'; dia.focus(); return; }
      let ini2; let fim2 = null;
      if (diaInteiro.checked) ini2 = new Date(`${dia.value}T00:00`);
      else {
        if (!inicio.value) { erro.textContent = 'Informe o horário de início.'; inicio.focus(); return; }
        ini2 = new Date(`${dia.value}T${inicio.value}`);
        if (fim.value) {
          fim2 = new Date(`${dia.value}T${fim.value}`);
          if (fim2 < ini2) { erro.textContent = 'O fim está antes do início.'; fim.focus(); return; }
        }
      }
      const corpo = { titulo: titulo.value.trim(), tipo: tipo.value, dia_inteiro: diaInteiro.checked, inicio: ini2.toISOString(),
        fim: fim2 ? fim2.toISOString() : null, local: local.value.trim() || null, link: link.value.trim() || null, descricao: descricao.value.trim() || null };
      try {
        const salvo = novo ? await api('POST', '/v1/compromissos', corpo) : await api('PATCH', `/v1/compromissos/${c.id}`, corpo);
        aviso(novo ? 'Compromisso criado' : 'Compromisso salvo');
        fechar(salvo);
      } catch (e) { erro.textContent = e.message; }
    };
    const apagar = async (ev) => {
      const b = ev.currentTarget;
      if (!b.classList.contains('armado')) { b.classList.add('armado'); b.textContent = 'Confirmar: tirar do calendário'; return; }
      try { await api('DELETE', `/v1/compromissos/${c.id}`); aviso('Compromisso removido'); fechar('apagado'); } catch (e) { aviso(e.message); }
    };
    const campo = (rotulo, el, id) => h('div', { class: 'campo' }, h('label', { for: id }, rotulo), el);
    const dlg = h('dialog', { class: 'dialogo dialogo-demanda', 'aria-labelledby': 'cp-tit' },
      h('form', { method: 'dialog', novalidate: true, onsubmit: salvar },
        h('div', { class: 'dm-topo' }, h('h2', { id: 'cp-tit' }, novo ? 'Novo ' : doGoogle ? '' : 'Editar ', h('em', {}, 'compromisso')),
          doGoogle && h('span', { class: 'legenda' }, 'Do Google Agenda: para mudar, edite por lá')),
        campo('Título', titulo, 'cp-titulo'),
        h('div', { class: 'dm-grade' }, campo('Tipo', tipo, 'cp-tipo'), campo('Dia', dia, 'cp-dia'),
          h('label', { class: 'cp-check' }, diaInteiro, ' Dia inteiro')),
        horarios,
        h('div', { class: 'cp-horas' }, campo('Local', local, 'cp-local'), campo('Link', link, 'cp-link')),
        campo('Descrição', descricao, 'cp-desc'),
        c.empresa_id && h('a', { class: 'botao-texto', href: `#/empresa/${c.empresa_id}`, onclick: () => fechar(null) }, `Abrir ficha: ${c.empresa_nome || 'empresa'}`),
        erro,
        h('div', { class: 'acoes dm-acoes' },
          !novo && !doGoogle && h('button', { type: 'button', class: 'botao-texto perigo-texto', onclick: apagar }, 'Tirar do calendário'),
          h('span', { class: 'espaco' }),
          h('button', { type: 'button', class: 'botao pequeno', onclick: () => fechar(null) }, doGoogle ? 'Fechar' : 'Cancelar'),
          !doGoogle && h('button', { type: 'submit', class: 'botao pequeno azul' }, novo ? 'Criar' : 'Salvar'))));
    let feito = false;
    const fechar = (v) => { if (feito) return; feito = true; dlg.close(); dlg.remove(); resolver(v); };
    dlg.addEventListener('cancel', (ev) => { ev.preventDefault(); fechar(null); });
    document.body.append(dlg);
    dlg.showModal();
    if (novo) titulo.focus();
  });
}

async function telaCalendario(params) {
  const geracao = geracaoTela; // se o usuário trocar de aba antes de os dados chegarem, esta tela não desenha mais
  const hoje = hojeISO();
  const mesParam = /^\d{4}-\d{2}$/.test(params.get('mes') || '') ? params.get('mes') : hoje.slice(0, 7);
  const [ano, mes] = mesParam.split('-').map(Number);
  const primeiro = new Date(ano, mes - 1, 1);
  const inicioGrade = new Date(ano, mes - 1, 1 - ((primeiro.getDay() + 6) % 7)); // semana começa na segunda
  const ultimo = new Date(ano, mes, 0);
  const fimGrade = new Date(ano, mes - 1, ultimo.getDate() + (6 - ((ultimo.getDay() + 6) % 7)));
  const r = await api('GET', `/v1/calendario?de=${isoDia(inicioGrade)}&ate=${isoDia(fimGrade)}`);
  atualizarMotor();
  const camadas = lerCamadas();
  const diaSel = /^\d{4}-\d{2}-\d{2}$/.test(params.get('dia') || '') ? params.get('dia')
    : (hoje.startsWith(mesParam) ? hoje : `${mesParam}-01`);

  // eventos por dia (os compromissos de vários dias aparecem em cada dia)
  const porDia = new Map();
  const porNoDia = (diaIso, ev) => { if (!porDia.has(diaIso)) porDia.set(diaIso, []); porDia.get(diaIso).push(ev); };
  for (const d of r.demandas) porNoDia(d.prazo, { camada: 'demandas', ordem: '0', titulo: d.titulo, d,
    classe: `ev-demanda prio-${d.prioridade}${d.status === 'concluida' ? ' feito' : d.prazo < hoje ? ' atrasada' : ''}` });
  for (const o of r.reunioes) porNoDia(isoDia(new Date(o.reuniao_em)), { camada: 'reunioes', ordem: `1${o.reuniao_em}`, hora: hora(o.reuniao_em),
    titulo: `Reunião · ${o.empresa_nome}`, o, classe: 'ev-reuniao' });
  for (const c of r.compromissos) {
    const a = new Date(c.inicio); const b = c.fim ? new Date(c.fim) : a;
    for (let x = new Date(a.getFullYear(), a.getMonth(), a.getDate()); x <= b; x.setDate(x.getDate() + 1)) {
      if (c.dia_inteiro && c.fim && x >= b && isoDia(x) !== isoDia(a)) break; // fim exclusivo de evento de dia inteiro do Google
      porNoDia(isoDia(x), { camada: 'compromissos', ordem: c.dia_inteiro ? '0' : `1${c.inicio}`, hora: c.dia_inteiro ? null : hora(c.inicio),
        titulo: c.titulo, c, classe: `ev-compromisso ev-${c.tipo}${c.origem === 'google' ? ' ev-google' : ''}` });
      if (isoDia(x) >= isoDia(fimGrade)) break;
    }
  }
  for (const l of porDia.values()) l.sort((x, y) => x.ordem.localeCompare(y.ordem));
  const visiveis = (diaIso) => (porDia.get(diaIso) || []).filter((e) => camadas.has(e.camada));

  const irPara = (q) => { location.hash = `#/calendario?${new URLSearchParams(q)}`; };
  const abrirEvento = async (ev) => {
    if (ev.d) { const res = await editarDemanda({ id: ev.d.id }); if (res) render(); }
    else if (ev.o) location.hash = `#/empresa/${ev.o.empresa_id}`;
    else if (ev.c) { const res = await editarCompromisso(ev.c); if (res) render(); }
  };
  const novoCompromisso = async (diaIso) => { const res = await editarCompromisso({ dia: diaIso }); if (res) render(); };

  const chip = (ev) => h('button', { type: 'button', class: `ev ${ev.classe}`, title: [ev.hora, ev.titulo].filter(Boolean).join(' · '),
    onclick: (e) => { e.stopPropagation(); abrirEvento(ev); } },
    ev.hora && h('span', { class: 'ev-hora mono' }, ev.hora), h('span', { class: 'ev-titulo' }, ev.titulo));

  const MAX = 3;
  const celulas = [];
  for (let x = new Date(inicioGrade); x <= fimGrade; x.setDate(x.getDate() + 1)) {
    const diaIso = isoDia(x);
    const evs = visiveis(diaIso);
    const fora = x.getMonth() !== mes - 1;
    celulas.push(h('div', { class: `cal-dia${fora ? ' fora' : ''}${diaIso === hoje ? ' hoje' : ''}${diaIso === diaSel ? ' sel' : ''}`,
      role: 'gridcell', tabindex: '0', 'aria-label': `${x.getDate()} de ${MESES[x.getMonth()]}: ${evs.length} ${evs.length === 1 ? 'item' : 'itens'}`,
      onclick: () => irPara({ mes: mesParam, dia: diaIso }), ondblclick: () => novoCompromisso(diaIso),
      onkeydown: (e) => { if (e.key === 'Enter') irPara({ mes: mesParam, dia: diaIso }); } },
      h('div', { class: 'cal-num' }, h('span', {}, x.getDate()), evs.length > 0 && h('span', { class: 'cal-pontos', 'aria-hidden': 'true' },
        [...new Set(evs.map((e) => e.camada))].map((k) => h('i', { class: `p-${k}` })))),
      h('div', { class: 'cal-evs' }, evs.slice(0, MAX).map(chip),
        evs.length > MAX && h('span', { class: 'cal-mais' }, `+${evs.length - MAX}`))));
  }

  // agenda do dia escolhido
  const evsDia = visiveis(diaSel);
  const dSel = new Date(`${diaSel}T12:00`);
  const linhaDia = (ev) => h('button', { type: 'button', class: `agenda-item ${ev.classe}`, onclick: () => abrirEvento(ev) },
    h('span', { class: 'agenda-hora mono' }, ev.hora || (ev.d ? 'prazo' : 'dia todo')),
    h('span', { class: 'agenda-texto' },
      h('b', {}, ev.titulo),
      h('small', {}, ev.d ? [COLUNAS_DEMANDA.find(([k]) => k === ev.d.status)?.[1], `prioridade ${ev.d.prioridade === 'media' ? 'média' : ev.d.prioridade}`, ev.d.projeto, ev.d.cliente].filter(Boolean).join(' · ')
        : ev.o ? 'Marcada no funil · abrir ficha'
          : [TIPOS_COMPROMISSO[ev.c.tipo], ev.c.fim && !ev.c.dia_inteiro ? `até ${hora(ev.c.fim)}` : null, ev.c.local, ev.c.origem === 'google' ? 'Google Agenda' : null].filter(Boolean).join(' · '))));
  const agenda = h('aside', { class: 'cartao cal-agenda', 'aria-label': 'Agenda do dia' },
    h('div', { class: 'cal-agenda-topo' },
      h('h2', {}, dSel.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })),
      h('button', { type: 'button', class: 'botao pequeno', onclick: () => novoCompromisso(diaSel) }, '+ Compromisso')),
    evsDia.length === 0 ? h('p', { class: 'legenda' }, 'Nada marcado neste dia.') : h('div', { class: 'agenda-lista' }, evsDia.map(linhaDia)));

  const mesAnt = new Date(ano, mes - 2, 1); const mesProx = new Date(ano, mes, 1);
  const ym = (d) => isoDia(d).slice(0, 7);
  const camada = ([k, rotulo]) => h('button', { type: 'button', class: `cal-camada c-${k}`, 'aria-pressed': camadas.has(k) ? 'true' : 'false',
    title: camadas.has(k) ? `Esconder ${rotulo.toLowerCase()}` : `Mostrar ${rotulo.toLowerCase()}`, onclick: () => {
      if (camadas.has(k)) camadas.delete(k); else camadas.add(k);
      try { localStorage.setItem(CHAVE_CAMADAS, JSON.stringify([...camadas])); } catch { /* sem armazenamento */ }
      render();
    } }, h('span', { class: 'cal-bola', 'aria-hidden': 'true' }), rotulo);

  const doMes = (lista, f) => lista.filter((x) => f(x).startsWith(mesParam)).length;
  const vencendo = r.demandas.filter((d) => d.prazo.startsWith(mesParam) && d.status !== 'concluida').length;
  const atrasadas = r.demandas.filter((d) => d.prazo.startsWith(mesParam) && d.status !== 'concluida' && d.prazo < hoje).length;

  if (geracao !== geracaoTela) return;
  $app.replaceChildren(
    h('div', { class: 'cabecalho' },
      h('div', {},
        h('span', { class: 'indice mono' }, '(07) — Agenda'),
        h('h1', {}, 'Calen', h('em', {}, 'dário')),
        h('p', { class: 'legenda' }, 'Vencimento das demandas, reuniões marcadas no funil e seus compromissos (do painel e do Google Agenda). Clique num dia para ver a agenda; dois cliques criam um compromisso.')),
      h('button', { class: 'botao azul', type: 'button', onclick: () => novoCompromisso(diaSel) }, '+ Novo compromisso')),
    h('div', { class: 'dm-resumo' },
      h('span', {}, h('b', {}, vencendo), ' demandas vencem no mês'),
      h('span', { class: atrasadas ? 'ruim' : '' }, h('b', {}, atrasadas), ' atrasadas'),
      h('span', {}, h('b', {}, doMes(r.reunioes, (o) => isoDia(new Date(o.reuniao_em)))), ' reuniões do funil'),
      h('span', {}, h('b', {}, doMes(r.compromissos, (c) => isoDia(new Date(c.inicio)))), ' compromissos')),
    h('div', { class: 'linha-filtros cal-barra' },
      h('div', { class: 'cal-nav' },
        h('button', { type: 'button', class: 'botao pequeno', 'aria-label': 'Mês anterior', onclick: () => irPara({ mes: ym(mesAnt) }) }, '‹'),
        h('h2', { class: 'cal-mes' }, `${MESES[mes - 1]} `, h('em', {}, ano)),
        h('button', { type: 'button', class: 'botao pequeno', 'aria-label': 'Próximo mês', onclick: () => irPara({ mes: ym(mesProx) }) }, '›'),
        !(hoje.startsWith(mesParam) && diaSel === hoje) && h('button', { type: 'button', class: 'botao-texto', onclick: () => irPara({ mes: hoje.slice(0, 7), dia: hoje }) }, 'Hoje')),
      h('div', { class: 'cal-camadas' }, CAMADAS_CAL.map(camada))),
    h('div', { class: 'cal-corpo' },
      h('div', { class: 'cal-grade', role: 'grid', 'aria-label': `${MESES[mes - 1]} de ${ano}` },
        SEMANA.map((s) => h('div', { class: 'cal-semana mono', role: 'columnheader' }, s)), celulas),
      agenda));
  $app.classList.add('largo');
}

// ------------------------------------------------------------------ resultados
/** Do que a Julia abordou: onde respondem, marcam reunião e fecham. Grupos com menos de 10 abordagens aparecem como amostra pequena. */
async function telaResultados(params) {
  const geracao = geracaoTela; // se o usuário trocar de aba antes de os dados chegarem, esta tela não desenha mais
  const periodo = params.get('periodo') || '';
  const r = await api('GET', `/v1/painel/resultados${periodo ? `?periodo=${periodo}` : ''}`);
  atualizarMotor();
  const t = r.total;
  const min = r.amostra_minima || 10;
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  const tempo = (m) => m == null ? '—' : m < 60 ? `${m} min` : m < 60 * 48 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} dias`;
  const aba = (valor, rotulo) => h('a', { class: `aba-canal${periodo === valor ? ' ativa' : ''}`, 'data-canal': valor, href: `#/resultados${valor ? `?periodo=${valor}` : ''}` }, rotulo);
  const kpi = (rotulo, valor, nota, destaque) => h('div', { class: 'cartao compacto' },
    h('div', { class: 'kpi-rotulo' }, rotulo), h('div', { class: `kpi-valor${destaque ? ' destaque' : ''}` }, valor), nota && h('div', { class: 'kpi-nota' }, nota));

  // melhor grupo com amostra suficiente (sem amostra, não aponta vencedor)
  const melhor = (lista) => lista.filter((x) => x.abordadas >= min && x.nome !== '—')
    .sort((a, b) => pct(b.responderam, b.abordadas) - pct(a.responderam, a.abordadas))[0];
  const mSeg = melhor(r.por_segmento); const mBairro = melhor(r.por_bairro);

  const comValor = t.valor_ganho > 0;
  const tabela = (titulo, lista, nomeDe, limite = 10) => h('div', { class: 'cartao' },
    h('h2', {}, titulo),
    lista.length === 0 ? h('p', { class: 'legenda' }, 'Sem dados no período.') : h('div', { class: 'rolagem-x' },
      h('table', { class: 'tabela tabela-resultado' },
        h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', { class: 'num' }, 'Abord.'), h('th', {}, 'Respostas'), h('th', { class: 'num' }, 'Reuniões'), h('th', { class: 'num' }, 'Ganhas'), comValor && h('th', { class: 'num' }, 'Valor'))),
        h('tbody', {}, lista.slice(0, limite).map((x) => h('tr', { class: x.abordadas < min ? 'pouca-amostra' : '' },
          h('td', { class: 'col-nome' }, h('div', { class: 'item-titulo' }, nomeDe(x.nome)),
            x.abordadas < min && h('div', { class: 'amostra', title: `Menos de ${min} abordagens: ainda não dá para comparar` }, 'amostra pequena')),
          h('td', { class: 'num' }, x.abordadas),
          h('td', { title: `${x.responderam} de ${x.abordadas} responderam` }, h('div', { class: 'taxa' }, h('span', { class: 'trilho' }, h('span', { style: { width: `${pct(x.responderam, x.abordadas)}%` } })),
            h('span', { class: 'taxa-num' }, `${pct(x.responderam, x.abordadas)}%`))),
          h('td', { class: 'num' }, x.reunioes),
          h('td', { class: 'num' }, x.ganhas),
          comValor && h('td', { class: 'num' }, x.valor_ganho ? moeda(x.valor_ganho) : '—')))))),
    lista.length > limite && h('p', { class: 'ajuda', style: { marginTop: '10px' } }, `+ ${lista.length - limite} com menos abordagens`));

  if (geracao !== geracaoTela) return;
  $app.replaceChildren(
    h('div', { class: 'cabecalho' }, h('div', {},
      h('span', { class: 'indice mono' }, '(04) — Resultado'),
      h('h1', {}, 'Resul', h('em', {}, 'tados')),
      h('p', { class: 'legenda' }, 'Do que a Julia abordou: onde as empresas respondem, marcam reunião e fecham.'))),
    h('div', { class: 'linha-filtros' },
      h('div', { class: 'abas-canal' }, aba('', 'Tudo'), aba('90', '90 dias'), aba('30', '30 dias'), aba('7', '7 dias'))),
    ...(t.abordadas === 0
      ? [h('div', { class: 'cartao' }, h('div', { class: 'hoje-vazio' }, 'Nenhuma abordagem real da Julia no período. Os resultados aparecem assim que as primeiras mensagens saírem.'))]
      : [
        h('div', { class: 'grade grade-4' },
          kpi('Abordadas', t.abordadas.toLocaleString('pt-BR'), periodo ? `nos últimos ${periodo} dias` : 'desde o início'),
          kpi('Taxa de resposta', `${pct(t.responderam, t.abordadas)}%`, `${t.responderam} responderam · metade em até ${tempo(t.minutos_ate_resposta)}`, true),
          kpi('Reuniões', t.reunioes.toLocaleString('pt-BR'), `${pct(t.reunioes, t.responderam)}% de quem respondeu`),
          kpi('Ganhas', t.ganhas.toLocaleString('pt-BR'), t.valor_ganho ? `${moeda(t.valor_ganho)} fechados` : [`${t.perdidas} perdida${t.perdidas === 1 ? '' : 's'}`, `${t.opt_outs} opt-out`].join(' · '))),
        h('div', { class: 'cartao destaque-resultado', style: { marginTop: '16px' } },
          h('h2', {}, 'Onde vale ', h('em', {}, 'insistir')),
          (mSeg || mBairro)
            ? h('ul', { class: 'motivos' },
              mSeg && h('li', {}, `Segmento com mais resposta: `, h('b', {}, nomeSegmento(mSeg.nome)), ` (${pct(mSeg.responderam, mSeg.abordadas)}% de ${mSeg.abordadas} abordadas).`),
              mBairro && h('li', {}, `Bairro com mais resposta: `, h('b', {}, mBairro.nome), ` (${pct(mBairro.responderam, mBairro.abordadas)}% de ${mBairro.abordadas} abordadas).`))
            : h('p', { class: 'legenda', style: { margin: 0 } }, `Ainda poucas abordagens para comparar: cada grupo precisa de pelo menos ${min}. Os números abaixo já servem para acompanhar, mas não para escolher onde buscar.`)),
        h('div', { class: 'grade grade-2 iguais', style: { marginTop: '16px' } },
          tabela('Por segmento', r.por_segmento, nomeSegmento),
          tabela('Por bairro', r.por_bairro, (n) => n, 12)),
        h('div', { class: 'grade grade-2 iguais', style: { marginTop: '16px' } },
          tabela('Por presença digital', r.por_presenca, (n) => CLASSES[n] || n),
          tabela('Por dia do envio', r.por_dia, (n) => n)),
        h('div', { class: 'grade grade-2 iguais', style: { marginTop: '16px' } },
          h('div', { class: 'cartao' }, h('h2', {}, 'Mensagem que gerou a resposta'),
            r.por_mensagem.length === 0 ? h('p', { class: 'legenda' }, 'Ninguém respondeu ainda.') :
              h('div', { class: 'conversao' }, r.por_mensagem.map((x) => h('div', { class: 'passo passo-curto' },
                h('span', { class: 'passo-rotulo' }, x.nome),
                h('span', { class: 'trilho' }, h('span', { style: { width: `${pct(x.responderam, t.responderam)}%` } })),
                h('span', { class: 'passo-valor' }, x.responderam)))),
            h('p', { class: 'ajuda', style: { marginTop: '10px' } }, 'Mostra se vale manter o follow-up: quantas respostas vieram só depois dele.')),
          h('div', { class: 'cartao' }, h('h2', {}, 'Motivos de perda'),
            r.motivos_perda.length === 0 ? h('p', { class: 'legenda' }, 'Nenhuma perda registrada no período.') :
              h('div', { class: 'conversao' }, r.motivos_perda.map((x) => h('div', { class: 'passo passo-curto' },
                h('span', { class: 'passo-rotulo' }, MOTIVOS_PERDA[x.motivo] || x.motivo),
                h('span', { class: 'trilho perda' }, h('span', { style: { width: `${pct(x.total, t.perdidas)}%` } })),
                h('span', { class: 'passo-valor' }, x.total))))))]),
  );
}

// ------------------------------------------------------------------ precificação
/** Mesmos produtos, títulos e textos da seção "Comece por aqui" do site da IONEXT. */
const PRODUTOS = {
  atendimento: { n: '01', titulo: 'Atendimento', chamada: 'Nenhum contato fica sem resposta.',
    resumo: 'Agente de IA no WhatsApp, 24 horas por dia, 7 dias na semana, que qualifica cada cliente.',
    texto: 'Responde em segundos, entende o contexto da mensagem, esclarece dúvidas com a base de conhecimento da sua empresa e encaminha contatos quentes.' },
  agendamento: { n: '02', titulo: 'Agendamento', chamada: 'Mais reuniões, sem troca de mensagens.',
    resumo: 'Reuniões e demonstrações marcadas direto na agenda do time.',
    texto: 'Cruza horários disponíveis, envia confirmação, sincroniza com Google Agenda ou Outlook e reduz no-show com lembretes automáticos.' },
  acompanhamento: { n: '03', titulo: 'Acompanhamento', chamada: 'Ninguém esquecido no funil.',
    resumo: 'Follow-up e reativação que se adaptam a cada cliente.',
    texto: 'Retoma propostas paradas, cadencia contatos no momento certo e reativa clientes dormentes com mensagens personalizadas.' },
  dashboards: { n: '04', titulo: 'Dashboards', chamada: 'Decisões com dados, em uma tela.',
    resumo: 'Painel completo com as métricas do funil.',
    texto: 'Acompanhe métricas do funil em tempo real: taxa de conversão, tempo de resposta, gargalos por etapa e custo por oportunidade.' },
  sites: { n: '05', titulo: 'Sites & Landing Pages', chamada: 'Presença digital que converte visitantes em clientes.',
    resumo: 'Criação de sites e landing pages de alta conversão, responsivos e velozes.',
    texto: 'Desenvolvimento de páginas ultra-rápidas, design moderno e persuasivo, copywriting orientado a conversão e integração nativa com seus canais de atendimento e automação.' },
  avulso: { n: '+', titulo: 'Avulsos', chamada: 'Fora dos produtos prontos.', resumo: 'Serviços que você criou para um caso específico.' },
};
const UNIDADE_SERVICO = { projeto: '', mes: '/mês', ano: '/ano', hora: '/hora', pagina: '/página', fluxo: '/fluxo' };
const QTD_SERVICO = { hora: 'horas', pagina: 'páginas', fluxo: 'fluxos' };
const ETAPAS_NOME = { ...Object.fromEntries(ETAPAS.map(([, nome, status]) => [status, nome])), nova: 'Nova', revisada: 'A revisar', abordada: 'Abordada' };
const CHAVE_ORCAMENTO = 'ionext.orcamento';

function lerOrcamento() {
  try {
    const o = JSON.parse(localStorage.getItem(CHAVE_ORCAMENTO) || 'null');
    if (o && Array.isArray(o.itens)) return { itens: o.itens, desconto: { tipo: 'pct', valor: 0, mensal: false, ...(o.desconto || {}) }, plano: o.plano || 'semestral' };
  } catch { /* navegador sem storage: segue só na memória */ }
  return { itens: [], desconto: { tipo: 'pct', valor: 0, mensal: false }, plano: 'semestral' };
}
function salvarOrcamento(o) { try { localStorage.setItem(CHAVE_ORCAMENTO, JSON.stringify(o)); } catch { /* idem */ } }

/** Contas do orçamento. Desconto em % pode valer também na mensalidade; em R$ vale só na implantação. */
function calcularOrcamento(o) {
  const soma = (c) => o.itens.filter((i) => i.cobranca === c).reduce((t, i) => t + (Number(i.preco) || 0) * (Number(i.qtd) || 0), 0);
  const unico = soma('unico'); const mensal = soma('mensal'); const anual = soma('anual');
  const v = Math.max(0, Number(o.desconto.valor) || 0);
  const pct = o.desconto.tipo === 'pct' ? Math.min(v, 100) : 0;
  const descUnico = o.desconto.tipo === 'pct' ? unico * pct / 100 : Math.min(v, unico);
  const descMensal = o.desconto.tipo === 'pct' && o.desconto.mensal ? mensal * pct / 100 : 0;
  const r2 = (x) => Math.round(x * 100) / 100;
  const totalUnico = r2(unico - descUnico); const totalMensal = r2(mensal - descMensal);
  return { unico: r2(unico), mensal: r2(mensal), anual: r2(anual), descUnico: r2(descUnico), descMensal: r2(descMensal),
    totalUnico, totalMensal, primeiroAno: r2(totalUnico + totalMensal * 12 + anual),
    pctEfetivo: unico ? Math.round((descUnico / unico) * 1000) / 10 : 0 };
}

/** Texto para mandar ao cliente (sem faixa de mercado, só o que ele contrata). */
function textoOrcamento(o, c) {
  const linha = (i) => `• ${i.nome}${Number(i.qtd) !== 1 ? ` (${i.qtd} ${QTD_SERVICO[i.unidade] || 'x'})` : ''}: ${moeda(i.preco * i.qtd)}${UNIDADE_SERVICO[i.unidade] && i.cobranca !== 'unico' ? UNIDADE_SERVICO[i.unidade] : ''}`;
  const grupo = (cob, titulo) => { const l = o.itens.filter((i) => i.cobranca === cob); return l.length ? [titulo, ...l.map(linha), ''] : []; };
  return [
    'Proposta IONEXT', '',
    ...grupo('unico', 'Implantação'),
    ...grupo('mensal', 'Mensal'),
    ...grupo('anual', 'Anual'),
    c.unico ? `Implantação: ${moeda(c.unico)}` : null,
    c.descUnico ? `Desconto: −${moeda(c.descUnico)}` : null,
    c.unico ? `Total da implantação: ${moeda(c.totalUnico)}` : null,
    c.mensal ? `Mensalidade: ${moeda(c.totalMensal)}/mês${c.descMensal ? ` (com desconto de ${moeda(c.descMensal)})` : ''}` : null,
    c.anual ? `Anual: ${moeda(c.anual)}/ano` : null,
    c.plano ? `Plano ${c.plano.nome.toLowerCase()}: ${c.plano.fidelidade_meses ? `primeiro mês grátis. Depois, fidelidade de ${c.plano.fidelidade_meses} meses` : 'sem fidelidade'}.` : null,
  ].filter((x) => x != null).join('\n').replace(/\n{3,}/g, '\n\n');
}

/** Resumo curto que vai para "solução" da oportunidade (máx. 300). */
function solucaoOrcamento(o, c) {
  const nomes = o.itens.filter((i) => i.cobranca === 'unico').map((i) => i.nome);
  const extras = [c.totalMensal ? `${moeda(c.totalMensal)}/mês` : null, c.anual ? `${moeda(c.anual)}/ano` : null,
    c.descUnico ? `desconto ${o.desconto.tipo === 'pct' ? `${Math.min(o.desconto.valor, 100)}%` : moeda(c.descUnico)}` : null].filter(Boolean);
  const mensais = o.itens.filter((i) => i.cobranca !== 'unico').map((i) => i.nome);
  let t = [nomes.join(' + '), mensais.length ? `recorrente: ${mensais.join(', ')}` : null].filter(Boolean).join(' · ');
  if (extras.length) t += ` (${extras.join(' · ')})`;
  return t.length > 300 ? `${t.slice(0, 297)}…` : t;
}

/** Escolhe a oportunidade e grava valor + solução (e, se quiser, move para Proposta). */
function usarNaProposta(o, c, opcoes = {}) {
  const soOrc = !!opcoes.soOrcamento;
  return new Promise((resolver) => {
    const busca = h('input', { type: 'search', id: 'prop-busca', placeholder: 'Buscar empresa…', autocomplete: 'off' });
    const lista = h('div', { class: 'lista-prop', role: 'listbox', 'aria-label': 'Oportunidades' });
    const opValor = (v, rotulo, marcado) => h('label', { class: 'opcao-radio' },
      h('input', { type: 'radio', name: 'prop-valor', value: String(v), checked: marcado }), rotulo);
    const mover = h('input', { type: 'checkbox', id: 'prop-mover', checked: true });
    const salvarOrc = h('input', { type: 'checkbox', id: 'prop-orc', checked: true });
    const corpoOrc = (opId) => ({ oportunidade_id: opId, ...(c.plano ? { plano: c.plano.slug, fidelidade_meses: c.plano.fidelidade_meses } : {}), desconto: { tipo: o.desconto.tipo || 'pct', valor: Number(o.desconto.valor) || 0, mensal: !!o.desconto.mensal },
      itens: o.itens.filter((i) => Number(i.qtd) > 0).map((i) => ({ servico_id: i.servico_id || null, nome: i.nome, cobranca: i.cobranca, unidade: i.unidade || null, preco: Number(i.preco) || 0, qtd: Math.max(1, Math.floor(Number(i.qtd))) })) });
    const erro = h('div', { class: 'erro', role: 'alert' });
    let escolhida = null;
    const desenhar = (itens) => {
      lista.replaceChildren(...(itens.length ? itens.map((x) => h('button', {
        type: 'button', class: `prop-item${escolhida && escolhida.id === x.id ? ' ativa' : ''}`, role: 'option',
        onclick: () => { escolhida = x; desenhar(itens); erro.textContent = ''; },
      }, h('span', { class: 'item-titulo' }, x.nome_fantasia),
        h('span', { class: 'item-sub' }, [ETAPAS_NOME[x.status] || x.status, x.bairro, x.proposta_valor ? `proposta atual ${moeda(x.proposta_valor)}` : null].filter(Boolean).join(' · ')))) :
        [h('p', { class: 'legenda' }, 'Nenhuma oportunidade em andamento com esse nome.')]));
    };
    const carregar = async () => {
      try { desenhar(await api('GET', `/v1/painel/oportunidades-abertas${busca.value.trim() ? `?busca=${encodeURIComponent(busca.value.trim())}` : ''}`)); }
      catch (e) { erro.textContent = e.message; }
    };
    let t; busca.addEventListener('input', () => { clearTimeout(t); t = setTimeout(carregar, 250); });
    const dlg = h('dialog', { class: 'dialogo dialogo-largo', 'aria-labelledby': 'dlg-prop-titulo' },
      h('form', { method: 'dialog', onsubmit: async (ev) => {
        ev.preventDefault();
        if (!escolhida) { erro.textContent = 'Escolha a empresa.'; return; }
        try {
          if (!soOrc) {
            const valor = Number(dlg.querySelector('input[name=prop-valor]:checked').value);
            await api('PATCH', `/v1/oportunidades/${escolhida.id}/negocio`, { proposta_valor: valor, proposta_solucao: solucaoOrcamento(o, c) || null });
            if (mover.checked && ['abordada', 'respondeu', 'reuniao'].includes(escolhida.status)) {
              await api('PATCH', `/v1/oportunidades/${escolhida.id}`, { status: 'proposta' });
            }
          }
          if (soOrc || salvarOrc.checked) await api('POST', '/v1/orcamentos', corpoOrc(escolhida.id));
          fechar(escolhida);
        } catch (e) { erro.textContent = e.message; }
      } },
        soOrc ? h('h2', { id: 'dlg-prop-titulo' }, 'Salvar ', h('em', {}, 'orçamento'))
          : h('h2', { id: 'dlg-prop-titulo' }, 'Usar numa ', h('em', {}, 'proposta')),
        h('p', { class: 'legenda' }, soOrc ? 'O orçamento fica em “Orçamentos salvos” como pendente. Quando o cliente aprovar, o contrato sai dele.'
          : 'O valor e a solução vão para o negócio da empresa (aparecem no funil e na ficha).'),
        h('div', { class: 'campo' }, h('label', { for: 'prop-busca' }, 'Empresa'), busca),
        lista,
        !soOrc && h('div', { class: 'campo' }, h('span', { class: 'rotulo-campo' }, 'Valor da proposta'),
          h('div', { class: 'opcoes-radio' },
            c.totalUnico ? opValor(c.totalUnico, `Implantação · ${moeda(c.totalUnico)}`, true) : null,
            (c.mensal || c.anual) ? opValor(c.primeiroAno, `Primeiro ano · ${moeda(c.primeiroAno)}`, !c.totalUnico) : null)),
        !soOrc && h('label', { class: 'opcao-radio' }, mover, 'Mover para “Proposta” no funil (se estiver antes)'),
        !soOrc && h('label', { class: 'opcao-radio' }, salvarOrc, 'Salvar também em “Orçamentos salvos” (para aprovar e gerar o contrato)'),
        erro,
        h('div', { class: 'acoes' },
          h('button', { class: 'botao pequeno', type: 'button', onclick: () => fechar(null) }, 'Cancelar'),
          h('button', { class: 'botao pequeno azul', type: 'submit' }, soOrc ? 'Salvar orçamento' : 'Gravar na proposta'))));
    let feito = false;
    const fechar = (v) => { if (feito) return; feito = true; dlg.close(); dlg.remove(); resolver(v); };
    dlg.addEventListener('cancel', (ev) => { ev.preventDefault(); fechar(null); });
    document.body.append(dlg);
    dlg.showModal();
    busca.focus();
    carregar();
  });
}

// ------------------------------------------------------------------ orçamentos salvos e contrato
const STATUS_ORC = { pendente: ['Pendente', 'e-alerta'], aprovado: ['Aprovado', 'e-ok'], recusado: ['Recusado', 'e-baixa'] };
const etiquetaOrc = (s) => h('span', { class: `etiqueta ${(STATUS_ORC[s] || [])[1] || ''}` }, (STATUS_ORC[s] || [s])[0]);
const totalOrc = (o) => [
  o.valor_unico ? moeda(o.valor_unico - o.desconto_unico) : null,
  o.valor_mensal ? `${moeda(o.valor_mensal - o.desconto_mensal)}/mês` : null,
  o.valor_anual ? `${moeda(o.valor_anual)}/ano` : null].filter(Boolean).join(' + ') || moeda(0);

/** Campo de formulário simples: rótulo + input, com o id usado para marcar o que falta. */
function campoForm(id, rotulo, valor, extra = {}) {
  const inp = h(extra.tag || 'input', { id, name: id, value: valor ?? '', autocomplete: 'off', ...extra.attrs });
  if ((extra.tag || 'input') === 'textarea') inp.value = valor ?? '';
  const el = h('div', { class: `campo${extra.largo ? ' campo-largo' : ''}`, 'data-campo': id }, h('label', { for: id }, rotulo), inp,
    extra.ajuda && h('small', { class: 'ajuda' }, extra.ajuda));
  return { el, inp };
}

/** Dados da IONEXT como contratada (aparecem em todos os contratos). */
function editarDadosIonext() {
  return new Promise(async (resolver) => {
    let d = {};
    try { d = await api('GET', '/v1/ionext-dados'); } catch (e) { aviso(e.message); }
    const campos = [
      ['razao_social', 'Razão social', { largo: true }], ['cnpj', 'CNPJ'], ['nome_fantasia', 'Nome fantasia'],
      ['endereco', 'Endereço (rua, número, sala)', { largo: true }], ['cidade', 'Cidade'], ['uf', 'UF', { attrs: { maxlength: '2' } }],
      ['cep', 'CEP'], ['email', 'E-mail', { attrs: { type: 'email' } }], ['telefone', 'Telefone'],
      ['representante_nome', 'Quem assina (representante legal)'], ['representante_cpf', 'CPF de quem assina'],
      ['representante_cargo', 'Cargo (ex.: sócio-administrador)'], ['foro_cidade', 'Foro: cidade', { ajuda: 'Vazio = cidade da IONEXT' }],
      ['foro_uf', 'Foro: UF', { attrs: { maxlength: '2' } }],
    ].map(([k, r, x]) => [k, campoForm(`ion-${k}`, r, d[k], x || {})]);
    const erro = h('div', { class: 'erro', role: 'alert' });
    const dlg = h('dialog', { class: 'dialogo dialogo-orc', 'aria-labelledby': 'dlg-ion-titulo' },
      h('form', { method: 'dialog', novalidate: true, onsubmit: async (ev) => {
        ev.preventDefault();
        const corpo = Object.fromEntries(campos.map(([k, c]) => [k, c.inp.value.trim() || null]));
        try { await api('PUT', '/v1/ionext-dados', corpo); aviso('Dados da IONEXT salvos'); fechar(true); }
        catch (e) { erro.textContent = e.message; }
      } },
        h('h2', { id: 'dlg-ion-titulo' }, 'Dados da ', h('em', {}, 'IONEXT')),
        h('p', { class: 'legenda' }, 'Qualificação da IONEXT como contratada. Vale para todos os contratos gerados.'),
        h('div', { class: 'grade-campos' }, campos.map(([, c]) => c.el)),
        erro,
        h('div', { class: 'acoes' },
          h('button', { class: 'botao pequeno', type: 'button', onclick: () => fechar(false) }, 'Cancelar'),
          h('button', { class: 'botao pequeno azul', type: 'submit' }, 'Salvar'))));
    let feito = false;
    const fechar = (v) => { if (feito) return; feito = true; dlg.close(); dlg.remove(); resolver(v); };
    dlg.addEventListener('cancel', (ev) => { ev.preventDefault(); fechar(false); });
    document.body.append(dlg); dlg.showModal();
  });
}

/** Ficha do orçamento salvo: condições, dados do cliente, aprovar/recusar e contrato. */
function abrirOrcamento(id) {
  return new Promise(async (resolver) => {
    let o; let planos = [];
    try { [o, planos] = await Promise.all([api('GET', `/v1/orcamentos/${id}`), api('GET', '/v1/planos-agente')]); } catch (e) { aviso(e.message); resolver(false); return; }
    let mudou = false;
    const ct = o.contratante || {};
    const endCadastro = o.empresa_endereco ? [o.empresa_endereco, o.empresa_bairro].filter(Boolean).join(', ') : '';
    const ph = (v, padrao) => ({ attrs: { placeholder: v ? `Do cadastro: ${v}` : (padrao || '') } });
    const cond = {
      forma_pagamento: campoForm('orc-forma', 'Forma de pagamento', o.forma_pagamento, { attrs: { placeholder: 'Ex.: PIX ou boleto bancário' } }),
      condicao_pagamento: campoForm('orc-cond', 'Condição da implantação', o.condicao_pagamento, { attrs: { placeholder: 'Ex.: 50% na assinatura e 50% na entrega' } }),
      vencimento_mensal: campoForm('orc-venc', 'Dia de vencimento da mensalidade', o.vencimento_mensal, { attrs: { type: 'number', min: '1', max: '28' } }),
      prazo_entrega_dias: campoForm('orc-prazo', 'Prazo de entrega (dias corridos)', o.prazo_entrega_dias, { attrs: { type: 'number', min: '1', max: '730' } }),
      validade: campoForm('orc-validade', 'Validade do orçamento', o.validade, { attrs: { type: 'date' } }),
      fidelidade_meses: campoForm('orc-fid', 'Fidelidade (meses, 0 = sem)', o.fidelidade_meses, { attrs: { type: 'number', min: '0', max: '60' } }),
      observacoes: campoForm('orc-obs', 'Observações (entram no contrato)', o.observacoes, { tag: 'textarea', largo: true, attrs: { rows: '2', maxlength: '1000' } }),
    };
    if (!o.valor_unico) { cond.condicao_pagamento.el.hidden = true; cond.prazo_entrega_dias.el.hidden = true; }
    if (!o.valor_mensal) cond.vencimento_mensal.el.hidden = true;
    // plano do agente: trocar recalcula a mensalidade (no servidor) e ajusta a fidelidade
    const selPlano = h('select', { id: 'orc-plano' }, !o.plano && h('option', { value: '' }, 'Não informado'),
      planos.map((p) => h('option', { value: p.slug }, p.nome)));
    selPlano.value = o.plano || '';
    const campoPlano = h('div', { class: 'campo', 'data-campo': 'orc-plano', hidden: !(o.itens || []).some((i) => i.chave === 'agente_ia_simples') },
      h('label', { for: 'orc-plano' }, 'Plano do agente'), selPlano,
      h('small', { class: 'ajuda' }, 'Ao salvar, a mensalidade é recalculada.'));
    selPlano.addEventListener('change', () => {
      const p = planos.find((x) => x.slug === selPlano.value);
      if (p) cond.fidelidade_meses.inp.value = String(p.fidelidade_meses);
    });
    const cli = {
      razao_social: campoForm('cli-razao', 'Razão social (ou nome completo)', ct.razao_social, { largo: true, ...ph(o.empresa_razao_social) }),
      documento: campoForm('cli-doc', 'CNPJ ou CPF', ct.documento, ph(o.empresa_cnpj && cnpjFmt(o.empresa_cnpj))),
      email: campoForm('cli-email', 'E-mail', ct.email, { attrs: { type: 'email' } }),
      endereco: campoForm('cli-end', 'Endereço (rua, número)', ct.endereco, { largo: true, ...ph(endCadastro) }),
      cidade: campoForm('cli-cidade', 'Cidade', ct.cidade, ph(o.empresa_cidade)),
      uf: campoForm('cli-uf', 'UF', ct.uf, { attrs: { maxlength: '2', placeholder: o.empresa_uf ? `Do cadastro: ${o.empresa_uf}` : '' } }),
      cep: campoForm('cli-cep', 'CEP', ct.cep, ph(o.empresa_cep)),
      representante_nome: campoForm('cli-rep', 'Quem assina pelo cliente', ct.representante_nome),
      representante_cpf: campoForm('cli-rep-cpf', 'CPF de quem assina', ct.representante_cpf),
      representante_cargo: campoForm('cli-rep-cargo', 'Cargo (ex.: sócio)', ct.representante_cargo),
    };
    const MAPA = { 'contratante.razao_social': cli.razao_social, 'contratante.documento': cli.documento, 'contratante.endereco': cli.endereco,
      'contratante.cidade': cli.cidade, 'contratante.representante_nome': cli.representante_nome, 'orcamento.forma_pagamento': cond.forma_pagamento,
      'orcamento.condicao_pagamento': cond.condicao_pagamento, 'orcamento.vencimento_mensal': cond.vencimento_mensal,
      'orcamento.prazo_entrega_dias': cond.prazo_entrega_dias };

    const topo = h('div', { class: 'orc-topo' });
    const caixaFalta = h('div', { class: 'faltando', role: 'status', hidden: true });
    const caixaContrato = h('div', { class: 'contrato-caixa', hidden: true });
    const erro = h('div', { class: 'erro', role: 'alert' });
    const acoes = h('div', { class: 'acoes' });
    const motivo = h('input', { id: 'orc-motivo', maxlength: '300', placeholder: 'Motivo (opcional)' });
    const linhaMotivo = h('div', { class: 'campo', hidden: true }, h('label', { for: 'orc-motivo' }, 'Por que o cliente recusou?'), motivo);

    const marcarFalta = (faltando) => {
      Object.values(MAPA).forEach((c) => c.el.classList.remove('campo-faltando'));
      if (!faltando || !faltando.length) { caixaFalta.hidden = true; return; }
      faltando.forEach((f) => { const c = MAPA[`${f.grupo}.${f.campo}`]; if (c) c.el.classList.add('campo-faltando'); });
      const daIonext = faltando.some((f) => f.grupo === 'ionext');
      caixaFalta.hidden = false;
      caixaFalta.replaceChildren(...[
        h('b', {}, o.status === 'aprovado' ? 'Para gerar o contrato, falta:' : 'Para gerar o contrato quando for aprovado, vai faltar:'),
        h('ul', {}, faltando.map((f) => h('li', {}, f.rotulo))),
        daIonext && h('button', { type: 'button', class: 'botao pequeno', onclick: async () => {
          if (await editarDadosIonext()) { o = { ...o, ...(await api('GET', `/v1/orcamentos/${id}`)) }; desenhar(); }
        } }, 'Preencher dados da IONEXT')].filter(Boolean));
    };
    const mostrarContrato = (r) => {
      if (!o.contrato || o.status !== 'aprovado') { caixaContrato.hidden = true; return; }
      caixaContrato.hidden = false;
      const c = o.contrato;
      caixaContrato.replaceChildren(...[
        h('div', { class: 'contrato-linha' },
          h('div', {}, h('b', {}, `Contrato ${c.numero}`), h('div', { class: 'item-sub' }, `versão ${c.versao} · gerado ${quando(c.gerado_em)}`)),
          h('div', { class: 'acoes' },
            h('a', { class: 'botao pequeno azul', href: `/v1/contratos/${c.id}/docx`, download: `Contrato-${c.numero}.docx` }, 'Baixar .docx'),
            h('a', { class: 'botao pequeno', href: `/v1/contratos/${c.id}/pdf`, download: `Contrato-${c.numero}.pdf` }, 'Baixar PDF'))),
        r && r.pontos_de_atencao && h('details', { class: 'fontes', open: true },
          h('summary', {}, 'Pontos de atenção antes de assinar'),
          h('ul', {}, r.pontos_de_atencao.map((p) => h('li', {}, p)))),
        r && r.dados_usados && h('details', { class: 'fontes' },
          h('summary', {}, 'Dados usados no contrato'),
          h('ul', {}, Object.entries(r.dados_usados).filter(([, v]) => v != null && (!Array.isArray(v) || v.length))
            .map(([k, v]) => h('li', {}, h('b', {}, `${k.replace(/_/g, ' ')}: `), Array.isArray(v) ? v.join('; ') : String(v))))),
        h('p', { class: 'ajuda' }, 'Contrato gerado automaticamente: revise com um advogado antes de assinar.')].filter(Boolean));
    };

    const lerForm = () => {
      const num = (c) => (c.inp.value === '' ? null : Number(c.inp.value));
      const txt = (c) => c.inp.value.trim() || null;
      return {
        ...(selPlano.value ? { plano: selPlano.value } : {}),
        forma_pagamento: txt(cond.forma_pagamento), condicao_pagamento: txt(cond.condicao_pagamento),
        vencimento_mensal: num(cond.vencimento_mensal), prazo_entrega_dias: num(cond.prazo_entrega_dias),
        validade: cond.validade.inp.value || null, fidelidade_meses: num(cond.fidelidade_meses), observacoes: txt(cond.observacoes),
        contratante: Object.fromEntries(Object.entries(cli).map(([k, c]) => [k, txt(c)])),
      };
    };
    const salvar = async () => {
      const r = await api('PATCH', `/v1/orcamentos/${id}`, lerForm());
      o = { ...o, ...r }; mudou = true; desenharItens();
      return r;
    };
    const status = async (novo) => {
      erro.textContent = '';
      try {
        if (novo === 'aprovado') await salvar();
        const r = await api('POST', `/v1/orcamentos/${id}/status`, { status: novo, motivo: novo === 'recusado' ? motivo.value.trim() || null : null });
        o = { ...o, ...r.orcamento, faltando: r.faltando || [] }; mudou = true;
        if (r.contrato) o.contrato = r.contrato;
        desenhar(r); dlg.scrollTo({ top: 0, behavior: 'smooth' });
        if (novo === 'aprovado') aviso(r.contrato ? `Orçamento aprovado e contrato ${r.contrato.numero} gerado` : 'Orçamento aprovado. Complete os dados para gerar o contrato.');
        else aviso(novo === 'recusado' ? 'Orçamento marcado como recusado' : 'Orçamento voltou para pendente');
      } catch (e) { erro.textContent = e.message; }
    };
    const gerar = async () => {
      erro.textContent = '';
      try {
        await salvar();
        const r = await fetch(`/v1/orcamentos/${id}/contrato`, { method: 'POST', credentials: 'same-origin', headers: { 'x-painel': '1' } });
        const dados = await r.json();
        if (r.status === 422) { o.faltando = dados.faltando; desenhar(); erro.textContent = dados.erro; return; }
        if (!r.ok) throw new Error(dados.erro || `HTTP ${r.status}`);
        o.contrato = dados.contrato; o.faltando = [];
        desenhar(dados); dlg.scrollTo({ top: 0, behavior: 'smooth' }); aviso(`Contrato ${dados.contrato.numero} gerado (versão ${dados.contrato.versao})`);
      } catch (e) { erro.textContent = e.message; }
    };

    function desenhar(resultado) {
      topo.replaceChildren(
        h('div', {}, h('span', { class: 'indice mono' }, `Orçamento nº ${o.numero}`),
          h('h2', {}, o.nome_fantasia || o.empresa_razao_social || 'Empresa'),
          h('div', { class: 'item-sub' }, `${totalOrc(o)} · criado ${quando(o.criado_em)}${o.validade ? ` · válido até ${new Date(`${o.validade}T12:00:00`).toLocaleDateString('pt-BR')}` : ''}`)),
        etiquetaOrc(o.status));
      marcarFalta(o.faltando);
      mostrarContrato(resultado);
      linhaMotivo.hidden = o.status !== 'pendente';
      selPlano.disabled = o.status !== 'pendente';
      acoes.replaceChildren(...[
        h('button', { class: 'botao pequeno', type: 'button', onclick: () => fechar() }, 'Fechar'),
        h('button', { class: 'botao pequeno', type: 'button', onclick: async () => {
          try { await salvar(); desenhar(); aviso('Orçamento salvo'); } catch (e) { erro.textContent = e.message; }
        } }, 'Salvar'),
        o.status === 'pendente' && h('button', { class: 'botao pequeno perigo', type: 'button', onclick: () => status('recusado') }, 'Recusado pelo cliente'),
        o.status !== 'pendente' && h('button', { class: 'botao-texto', type: 'button', onclick: () => status('pendente') }, 'Voltar para pendente'),
        o.status === 'pendente' && h('button', { class: 'botao pequeno azul', type: 'button', onclick: () => status('aprovado') }, 'Aprovado: gerar contrato'),
        o.status === 'aprovado' && h('button', { class: 'botao pequeno azul', type: 'button', onclick: gerar }, o.contrato ? 'Gerar de novo com os dados atuais' : 'Gerar contrato')].filter(Boolean));
    }

    const itens = h('ul', { class: 'orc-resumo-itens' });
    const desenharItens = () => itens.replaceChildren(...(o.itens || []).map((i) =>
      h('li', {}, h('span', {}, `${i.nome}${Number(i.qtd) !== 1 ? ` (${i.qtd}x)` : ''}`),
        h('span', { class: 'num' }, `${moeda(i.preco * i.qtd)}${i.cobranca === 'mensal' ? '/mês' : i.cobranca === 'anual' ? '/ano' : ''}`))));
    desenharItens();
    const dlg = h('dialog', { class: 'dialogo dialogo-orc', 'aria-label': `Orçamento ${o.numero}` },
      h('form', { method: 'dialog', novalidate: true, onsubmit: (ev) => ev.preventDefault() },
        topo, itens,
        (o.desconto_unico || o.desconto_mensal) ? h('p', { class: 'ajuda' }, `Desconto: ${[o.desconto_unico ? `${moeda(o.desconto_unico)} na implantação` : null, o.desconto_mensal ? `${moeda(o.desconto_mensal)}/mês` : null].filter(Boolean).join(' e ')}`) : null,
        caixaContrato, caixaFalta,
        h('fieldset', { class: 'grupo-campos' }, h('legend', {}, 'Condições'), h('div', { class: 'grade-campos' }, campoPlano, Object.values(cond).map((c) => c.el))),
        h('fieldset', { class: 'grupo-campos' }, h('legend', {}, 'Cliente (contratante)'),
          h('p', { class: 'ajuda' }, 'Em branco = usa o cadastro da empresa (mostrado em cinza). Preencha só o que faltar ou estiver diferente.'),
          h('div', { class: 'grade-campos' }, Object.values(cli).map((c) => c.el))),
        linhaMotivo, erro, acoes));
    let feito = false;
    const fechar = () => { if (feito) return; feito = true; dlg.close(); dlg.remove(); resolver(mudou); };
    dlg.addEventListener('cancel', (ev) => { ev.preventDefault(); fechar(); });
    document.body.append(dlg);
    desenhar();
    dlg.showModal();
  });
}

/** Lista de orçamentos salvos (Precificação). */
function cartaoOrcamentosSalvos() {
  const lista = h('div', { class: 'orc-salvos' }, h('p', { class: 'legenda' }, 'Carregando…'));
  let filtro = '';
  const carregar = async () => {
    try {
      const itens = await api('GET', `/v1/orcamentos${filtro ? `?status=${filtro}` : ''}`);
      lista.replaceChildren(...(itens.length ? itens.map((o) => h('button', { type: 'button', class: 'orc-salvo', onclick: async () => { if (await abrirOrcamento(o.id)) carregar(); } },
        h('div', { class: 'orc-salvo-info' },
          h('span', { class: 'item-titulo' }, o.nome_fantasia || o.empresa_razao_social || 'Empresa'),
          h('span', { class: 'item-sub' }, [`nº ${o.numero}`, totalOrc(o), o.contrato ? `contrato ${o.contrato.numero}` : null].filter(Boolean).join(' · '))),
        etiquetaOrc(o.status)))
        : [h('div', { class: 'hoje-vazio' }, filtro ? 'Nenhum orçamento com esse status.' : 'Nenhum orçamento salvo. Monte um acima e use “Salvar orçamento”.')]));
    } catch (e) { lista.replaceChildren(h('p', { class: 'erro' }, e.message)); }
  };
  const botaoFiltro = (v, rotulo) => h('button', { type: 'button', class: `alternar-op${filtro === v ? ' ativa' : ''}`, 'aria-pressed': String(filtro === v),
    onclick: (ev) => { filtro = v; ev.currentTarget.parentElement.querySelectorAll('button').forEach((b) => { const on = b === ev.currentTarget; b.classList.toggle('ativa', on); b.setAttribute('aria-pressed', String(on)); }); carregar(); } }, rotulo);
  carregar();
  const el = h('div', { class: 'cartao' },
    h('div', { class: 'titulo-cartao' }, h('h2', { style: { margin: 0 } }, 'Orçamentos ', h('em', {}, 'salvos')),
      h('button', { type: 'button', class: 'botao-texto', onclick: () => editarDadosIonext() }, 'Dados da IONEXT')),
    h('p', { class: 'legenda' }, 'Quando o cliente aprovar, marque como aprovado: o contrato sai em .docx e PDF com os dados do orçamento.'),
    h('div', { class: 'alternar', role: 'group', 'aria-label': 'Filtrar por status' },
      botaoFiltro('', 'Todos'), botaoFiltro('pendente', 'Pendentes'), botaoFiltro('aprovado', 'Aprovados'), botaoFiltro('recusado', 'Recusados')),
    lista);
  el.recarregar = carregar;
  return el;
}

async function telaPrecificacao() {
  const geracao = geracaoTela; // se o usuário trocar de aba antes de os dados chegarem, esta tela não desenha mais
  const [servicos, planos] = await Promise.all([api('GET', '/v1/servicos'), api('GET', '/v1/planos-agente')]);
  atualizarMotor();
  const o = lerOrcamento();
  // preço do catálogo mudou? o item já no orçamento mantém o que foi combinado (pode editar na linha)
  const mudou = () => { salvarOrcamento(o); desenharOrcamento(); };

  // ---- plano do agente (o preço do catálogo é o do semestral)
  const planoAtual = () => planos.find((p) => p.slug === o.plano) || planos.find((p) => p.slug === 'semestral');
  const chaveDo = (i) => (servicos.find((s) => s.id === i.servico_id) || {}).chave || '';
  const doAgente = (chave) => chave === 'agente_ia_simples' || chave.startsWith('func_');
  const temAgente = () => o.itens.some((i) => chaveDo(i) === 'agente_ia_simples');
  const calcular = () => ({ ...calcularOrcamento(o), plano: temAgente() ? planoAtual() : null });
  const escolherPlano = (p) => {
    const razao = p.fator / planoAtual().fator;
    o.itens.forEach((i) => { if (doAgente(chaveDo(i))) i.preco = Math.round(i.preco * razao * 100) / 100; });
    o.plano = p.slug; mudou();
  };

  const adicionar = (s) => {
    const ja = o.itens.find((i) => i.servico_id === s.id);
    if (ja) ja.qtd = Number(ja.qtd) + 1;
    else o.itens.push({ servico_id: s.id, nome: s.nome, cobranca: s.cobranca, unidade: s.unidade,
      preco: doAgente(s.chave || '') ? Math.round(s.preco * planoAtual().fator * 100) / 100 : s.preco, qtd: 1 });
    mudou();
    aviso(`${s.nome} no orçamento`);
  };

  // ---- catálogo
  const faixa = (s) => s.faixa_min != null && s.faixa_max != null
    ? `Mercado: ${moeda(s.faixa_min)} a ${moeda(s.faixa_max)}${UNIDADE_SERVICO[s.unidade]}`
    : (s.chave || '').startsWith('func_') ? 'Função adicional: soma à mensalidade do agente (preço do plano semestral)' : 'Sem pesquisa de mercado (criado por você)';
  const posicao = (s) => {
    if (s.faixa_min == null || s.faixa_max == null || s.faixa_max <= s.faixa_min) return null;
    const p = Math.max(0, Math.min(100, ((s.preco - s.faixa_min) / (s.faixa_max - s.faixa_min)) * 100));
    return h('span', { class: 'faixa', title: 'Onde o seu preço fica dentro da faixa do mercado' },
      h('span', { class: 'faixa-ponto', style: { left: `${p}%` } }));
  };
  const editarPreco = (s, el) => {
    const inp = h('input', { type: 'number', min: '0', step: '10', value: String(s.preco), class: 'preco-input', 'aria-label': `Seu preço para ${s.nome}` });
    const salvar = async () => {
      const v = Number(inp.value);
      if (!Number.isFinite(v) || v < 0 || v === s.preco) { el.replaceWith(linhaServico(s)); return; }
      try { Object.assign(s, await api('PATCH', `/v1/servicos/${s.id}`, { preco: v })); aviso('Preço atualizado'); }
      catch (e) { aviso(e.message); }
      el.replaceWith(linhaServico(s));
    };
    inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); inp.blur(); } if (ev.key === 'Escape') { inp.value = String(s.preco); inp.blur(); } });
    inp.addEventListener('blur', salvar, { once: true });
    el.querySelector('.preco-seu').replaceChildren(inp);
    inp.focus(); inp.select();
  };
  const linhaServico = (s) => {
    const el = h('div', { class: 'servico' },
      h('div', { class: 'servico-info' },
        h('div', { class: 'item-titulo' }, s.nome),
        s.descricao && h('div', { class: 'item-sub' }, s.descricao),
        h('div', { class: 'servico-mercado' }, h('span', { class: 'mono' }, faixa(s)), posicao(s)),
        (s.nota_mercado || (s.fontes || []).length) && h('details', { class: 'fontes' },
          h('summary', {}, 'Pesquisa e fontes'),
          s.nota_mercado && h('p', {}, s.nota_mercado),
          h('ul', {}, (s.fontes || []).map((f) => h('li', {}, linkSeguro(f.url, f.titulo)))))),
      h('div', { class: 'servico-acoes' },
        h('button', { type: 'button', class: 'preco-seu', title: 'Clique para mudar o seu preço', onclick: () => editarPreco(s, el) },
          h('span', { class: 'preco-rotulo mono' }, 'Seu preço'),
          h('span', { class: 'preco-valor' }, moeda(s.preco), h('small', {}, UNIDADE_SERVICO[s.unidade]))),
        h('button', { type: 'button', class: 'botao pequeno azul botao-mais', 'aria-label': `Adicionar ${s.nome}`, onclick: () => adicionar(s) }, '+')));
    return el;
  };
  const porCategoria = Object.keys(PRODUTOS).map((c) => [c, servicos.filter((s) => s.categoria === c)]).filter(([, l]) => l.length);

  const novoNome = h('input', { id: 'novo-serv-nome', maxlength: '120', placeholder: 'Ex.: Cardápio digital' });
  const novoCob = h('select', { id: 'novo-serv-cob' }, h('option', { value: 'unico' }, 'Pagamento único'), h('option', { value: 'mensal' }, 'Mensal'), h('option', { value: 'anual' }, 'Anual'));
  const novoPreco = h('input', { id: 'novo-serv-preco', type: 'number', min: '0', step: '10', placeholder: '0' });
  const formNovo = h('form', { class: 'novo-servico', onsubmit: async (ev) => {
    ev.preventDefault();
    if (!novoNome.value.trim() || novoPreco.value === '') { aviso('Informe nome e preço'); return; }
    try {
      const unidade = { unico: 'projeto', mensal: 'mes', anual: 'ano' }[novoCob.value];
      const s = await api('POST', '/v1/servicos', { nome: novoNome.value.trim(), cobranca: novoCob.value, unidade, preco: Number(novoPreco.value) });
      servicos.push(s); adicionar(s); render();
    } catch (e) { aviso(e.message); }
  } },
    h('div', { class: 'campo novo-servico-nome' }, h('label', { for: 'novo-serv-nome' }, 'Serviço que não está na lista'), novoNome),
    h('div', { class: 'campo' }, h('label', { for: 'novo-serv-cob' }, 'Cobrança'), novoCob),
    h('div', { class: 'campo' }, h('label', { for: 'novo-serv-preco' }, 'Preço (R$)'), novoPreco),
    h('button', { class: 'botao pequeno', type: 'submit' }, 'Criar e adicionar'));

  const catalogo = h('div', { class: 'pilha' },
    porCategoria.map(([c, lista]) => h('section', { class: 'cartao produto', 'aria-labelledby': `produto-${c}` },
      h('header', { class: 'produto-topo' },
        h('span', { class: 'produto-num mono' }, PRODUTOS[c].n),
        h('div', {},
          h('span', { class: 'produto-nome mono' }, PRODUTOS[c].titulo),
          h('h2', { id: `produto-${c}` }, PRODUTOS[c].chamada),
          h('p', { class: 'produto-resumo' }, PRODUTOS[c].resumo),
          PRODUTOS[c].texto && h('p', { class: 'legenda produto-texto' }, PRODUTOS[c].texto))),
      h('div', { class: 'servicos' }, lista.map(linhaServico)))),
    h('div', { class: 'cartao' }, h('h2', {}, 'Serviço ', h('em', {}, 'avulso')), formNovo,
      h('p', { class: 'ajuda', style: { marginTop: '10px' } }, 'Fica salvo no catálogo para os próximos orçamentos.')));

  // ---- orçamento
  const cartaoOrc = h('div', { class: 'cartao orcamento' });
  const totais = h('div', { class: 'totais' });
  const desenharTotais = () => {
    const c = calcularOrcamento(o);
    const linha = (rotulo, valor, cls) => h('div', { class: `total-linha${cls ? ` ${cls}` : ''}` }, h('span', {}, rotulo), h('span', { class: 'num' }, valor));
    totais.replaceChildren(...[
      c.unico ? linha('Implantação', moeda(c.unico)) : null,
      c.descUnico ? linha(`Desconto${o.desconto.tipo === 'pct' ? ` (${Math.min(o.desconto.valor, 100)}%)` : ` (${c.pctEfetivo.toLocaleString('pt-BR')}%)`}`, `−${moeda(c.descUnico)}`, 'desconto') : null,
      h('div', { class: 'total-grande' },
        h('div', { class: 'kpi-rotulo' }, c.unico ? 'Total da implantação' : 'Total'),
        h('div', { class: 'kpi-valor destaque' }, moeda(c.unico ? c.totalUnico : c.totalMensal))),
      c.descMensal ? linha(`Desconto na mensalidade (de ${moeda(c.mensal)})`, `−${moeda(c.descMensal)}/mês`, 'desconto') : null,
      c.mensal ? linha(c.descMensal ? 'Mensalidade com desconto' : 'Mensalidade', `${moeda(c.totalMensal)}/mês`) : null,
      c.anual ? linha('Anual', `${moeda(c.anual)}/ano`) : null,
      (c.mensal || c.anual) ? linha('Primeiro ano (implantação + 12 meses + anual)', moeda(c.primeiroAno), 'primeiro-ano') : null].filter(Boolean));
    acoesOrc.querySelectorAll('button[data-precisa]').forEach((b) => { b.disabled = o.itens.length === 0; });
  };

  const descValor = h('input', { id: 'desc-valor', type: 'number', min: '0', step: '1', value: o.desconto.valor ? String(o.desconto.valor) : '', placeholder: '0', inputmode: 'decimal' });
  const descMensal = h('input', { type: 'checkbox', id: 'desc-mensal', checked: o.desconto.mensal });
  const linhaMensal = h('label', { class: 'opcao-radio', hidden: o.desconto.tipo !== 'pct' }, descMensal, 'Aplicar também na mensalidade');
  const tipoBotao = (tipo, rotulo) => h('button', { type: 'button', class: `alternar-op${o.desconto.tipo === tipo ? ' ativa' : ''}`, 'aria-pressed': String(o.desconto.tipo === tipo),
    onclick: (ev) => {
      o.desconto.tipo = tipo;
      ev.currentTarget.parentElement.querySelectorAll('button').forEach((b) => { const on = b === ev.currentTarget; b.classList.toggle('ativa', on); b.setAttribute('aria-pressed', String(on)); });
      linhaMensal.hidden = tipo !== 'pct';
      descValor.max = tipo === 'pct' ? '100' : '';
      salvarOrcamento(o); desenharTotais();
    } }, rotulo);
  descValor.max = o.desconto.tipo === 'pct' ? '100' : '';
  descValor.addEventListener('input', () => { o.desconto.valor = Number(descValor.value) || 0; salvarOrcamento(o); desenharTotais(); });
  descMensal.addEventListener('change', () => { o.desconto.mensal = descMensal.checked; salvarOrcamento(o); desenharTotais(); });
  const blocoDesconto = h('div', { class: 'desconto' },
    h('label', { for: 'desc-valor' }, 'Desconto para o cliente'),
    h('div', { class: 'desconto-linha' }, h('div', { class: 'alternar', role: 'group', 'aria-label': 'Tipo de desconto' }, tipoBotao('pct', '%'), tipoBotao('valor', 'R$')), descValor),
    linhaMensal);

  const acoesOrc = h('div', { class: 'acoes acoes-orcamento' },
    h('button', { type: 'button', class: 'botao pequeno azul', 'data-precisa': '1', onclick: async () => {
      const op = await usarNaProposta(o, calcular());
      if (op) { aviso(`Proposta gravada em ${op.nome_fantasia}`); salvos.recarregar(); }
    } }, 'Usar numa proposta'),
    h('button', { type: 'button', class: 'botao pequeno', 'data-precisa': '1', onclick: async () => {
      const op = await usarNaProposta(o, calcular(), { soOrcamento: true });
      if (op) { aviso(`Orçamento salvo para ${op.nome_fantasia}`); salvos.recarregar(); }
    } }, 'Salvar orçamento'),
    h('button', { type: 'button', class: 'botao pequeno', 'data-precisa': '1', onclick: async () => {
      const texto = textoOrcamento(o, calcular());
      try { await navigator.clipboard.writeText(texto); aviso('Resumo copiado — é só colar no WhatsApp ou e-mail'); }
      catch {
        const ta = h('textarea', { style: { position: 'fixed', opacity: '0' } }, texto); document.body.append(ta); ta.select();
        try { document.execCommand('copy'); aviso('Resumo copiado'); } catch { aviso('Não deu para copiar'); } ta.remove();
      }
    } }, 'Copiar resumo'),
    h('button', { type: 'button', class: 'botao-texto', 'data-precisa': '1', onclick: () => {
      if (!o.itens.length) return;
      o.itens = []; o.desconto = { tipo: o.desconto.tipo, valor: 0, mensal: o.desconto.mensal }; descValor.value = ''; mudou();
    } }, 'Limpar'));

  const blocoPlano = () => {
    if (!temAgente()) return null;
    const p = planoAtual();
    return h('div', { class: 'desconto' }, h('span', { class: 'rotulo-campo' }, 'Plano do agente'),
      h('div', { class: 'alternar', role: 'group', 'aria-label': 'Plano do agente' }, planos.map((x) => h('button', {
        type: 'button', class: `alternar-op${x === p ? ' ativa' : ''}`, 'aria-pressed': String(x === p), onclick: () => { if (x !== p) escolherPlano(x); } }, x.nome))),
      h('small', { class: 'ajuda' }, p.fidelidade_meses ? `Primeiro mês grátis. Depois, fidelidade de ${p.fidelidade_meses} meses.` : 'Sem fidelidade e sem mês grátis.'));
  };

  function desenharOrcamento() {
    const itens = o.itens.map((i, idx) => {
      const qtd = h('input', { type: 'number', min: '1', step: '1', value: String(i.qtd), class: 'qtd-input', 'aria-label': `Quantidade de ${i.nome}` });
      const preco = h('input', { type: 'number', min: '0', step: '10', value: String(i.preco), class: 'preco-input', 'aria-label': `Preço de ${i.nome} neste orçamento` });
      const sub = h('span', { class: 'orc-sub num' });
      const atual = () => { sub.textContent = `${moeda((Number(i.preco) || 0) * (Number(i.qtd) || 0))}${i.cobranca === 'unico' ? '' : UNIDADE_SERVICO[i.unidade] || ''}`; };
      qtd.addEventListener('input', () => { i.qtd = Math.max(0, Math.floor(Number(qtd.value) || 0)); atual(); salvarOrcamento(o); desenharTotais(); });
      qtd.addEventListener('change', () => { if (!i.qtd) { o.itens.splice(idx, 1); mudou(); } });
      preco.addEventListener('input', () => { i.preco = Math.max(0, Number(preco.value) || 0); atual(); salvarOrcamento(o); desenharTotais(); });
      atual();
      return h('div', { class: 'orc-item' },
        h('div', { class: 'orc-nome' }, h('span', { class: 'item-titulo' }, i.nome),
          h('span', { class: `etiqueta ${i.cobranca === 'unico' ? '' : 'e-ok'}` }, i.cobranca === 'unico' ? 'único' : i.cobranca),
          h('button', { type: 'button', class: 'botao-texto remover', 'aria-label': `Tirar ${i.nome}`, title: 'Tirar do orçamento', onclick: () => { o.itens.splice(idx, 1); mudou(); } }, '×')),
        h('div', { class: 'orc-campos' },
          h('label', { class: 'orc-campo' }, h('span', {}, QTD_SERVICO[i.unidade] || 'qtd.'), qtd),
          h('label', { class: 'orc-campo orc-preco' }, h('span', {}, `R$${UNIDADE_SERVICO[i.unidade] || ''}`), preco),
          sub));
    });
    cartaoOrc.replaceChildren(
      h('div', { class: 'titulo-cartao' }, h('h2', { style: { margin: 0 } }, 'Orça', h('em', {}, 'mento')),
        o.itens.length ? h('span', { class: 'contador' }, o.itens.length) : null),
      o.itens.length ? h('div', { class: 'orc-itens' }, itens)
        : h('div', { class: 'hoje-vazio' }, 'Clique em + nos produtos para montar o orçamento.'),
      ...[blocoPlano(), blocoDesconto, totais, acoesOrc].filter(Boolean));
    desenharTotais();
  }
  const salvos = cartaoOrcamentosSalvos();
  desenharOrcamento();

  if (geracao !== geracaoTela) return;
  $app.replaceChildren(
    h('div', { class: 'cabecalho' }, h('div', {},
      h('span', { class: 'indice mono' }, '(05) — Proposta'),
      h('h1', {}, 'Precifi', h('em', {}, 'cação')),
      h('p', { class: 'legenda' }, 'Produtos prontos, com preço fechado. Some os produtos do cliente, aplique o desconto e leve para a proposta. A faixa de mercado vem de pesquisa com fonte (nov/2026); o seu preço você ajusta clicando nele.'))),
    h('div', { class: 'grade grade-2 precificacao' }, catalogo, h('div', { class: 'orcamento-coluna' }, cartaoOrc, salvos)));
}

async function telaEmpresa(id) {
  const geracao = geracaoTela; // se o usuário trocar de aba antes de os dados chegarem, esta tela não desenha mais
  const [f, demandasEmpresa] = await Promise.all([api('GET', `/v1/empresas/${id}`), api('GET', `/v1/demandas?empresa_id=${id}`).catch(() => [])]);
  const e = f.empresa;
  const p = f.presenca_digital;
  const ops = f.oportunidades.filter((o) => o.status !== 'descartada' && o.status !== 'obsoleta').sort((a, b) => (b.lead_score || 0) - (a.lead_score || 0));
  const op = ops[0] || f.oportunidades[0] || null;
  const verif = p ? p.verificacoes : null;

  const statusVerif = (r) => {
    if (!r) return '—';
    const txt = RESULTADO[r.status] || r.status;
    const cls = r.status === 'site_encontrado' ? 'e-alta' : r.status === 'erro' ? 'e-erro' : r.status === 'inconclusivo' ? 'e-alerta' : '';
    return h('span', { class: `etiqueta ${cls}` }, r.redes && r.redes.length ? `${txt}: ${r.redes.join(', ')}` : txt);
  };

  const acoes = op ? cartaoAcoes(op, e, f) : h('div', { class: 'cartao' }, h('h2', {}, 'Ações'),
    h('p', { class: 'legenda' }, p && p.classificacao === 'PENDENTE'
      ? 'A verificação está pendente: registre o que você encontrou em “Verificação manual” para concluir.'
      : 'Esta empresa ainda não tem uma oportunidade (por exemplo: tem site e ainda não passou pela auditoria).'));

  if (geracao !== geracaoTela) return;
  $app.replaceChildren(
    h('button', { class: 'voltar botao-texto', type: 'button', onclick: () => history.back() }, '← Voltar'),
    (f.nao_contatar || []).length === 0 ? '' : h('div', { class: 'faixa-nc', role: 'note' },
      ICONE_BLOQUEIO(26),
      h('div', {},
        h('strong', {}, 'Não contatar'),
        h('p', {}, `Registrado em ${quando(f.nao_contatar[0].registrado_em)}${f.nao_contatar[0].motivo ? ` · ${f.nao_contatar[0].motivo}` : ''}.`,
          ' A Julia não envia mensagens e a empresa não volta em buscas.'),
        h('p', { class: 'faixa-nc-alvos' }, 'Bloqueado: ', f.nao_contatar.map(rotuloBloqueio).join(' · ')))),
    h('div', { class: 'cabecalho' }, h('div', {},
      h('h1', {}, e.nome_fantasia),
      h('div', { class: 'legenda' }, [e.razao_social, e.cnpj && `CNPJ ${cnpjFmt(e.cnpj)}`, [e.bairro, e.cidade, e.uf].filter(Boolean).join(', ')].filter(Boolean).join(' · ')),
      h('div', { class: 'titulo-ficha' },
        chipCanal(f.neo && f.neo.whatsapp ? 'whatsapp' : (f.contatos.some((c) => c.tipo === 'telefone' || c.tipo === 'whatsapp') ? 'fixo' : (f.contatos.some((c) => c.tipo === 'email') ? 'email' : 'sem_contato')),
          f.neo && f.neo.whatsapp ? f.neo.whatsapp.numero : (f.contatos.find((c) => c.tipo === 'telefone') || {}).valor),
        op && h('span', { class: 'etiqueta e-alta' }, STATUS[op.status] || op.status),
        op && op.neo_pausado_em && h('span', { class: 'etiqueta e-alerta', title: `Desde ${quando(op.neo_pausado_em)}` }, 'Conversa com você · Julia pausada'),
        op && op.status === 'perdida' && op.motivo_perda && h('span', { class: 'etiqueta e-baixa', title: op.motivo_perda_obs || '' }, `Motivo: ${MOTIVOS_PERDA[op.motivo_perda].toLowerCase()}`),
        op && op.dias_na_etapa != null && h('span', { class: 'dias' }, op.dias_na_etapa < 1 ? 'nesta etapa desde hoje' : `nesta etapa há ${op.dias_na_etapa} d`),
        etiquetaClasse(p && p.classificacao),
        op && etiquetaPrioridade(op.prioridade),
        op && h('span', { class: 'etiqueta' }, `Score ${op.lead_score}`),
        op && h('span', { class: 'etiqueta' }, `Oportunidade: ${focoOferta(op.oferta && op.oferta.produto)}`),
        p && h('span', { class: 'etiqueta' }, `Confiabilidade ${p.confiabilidade}`)))),

    h('div', { class: 'grade grade-2' },
      h('div', { class: 'pilha' },
        cartaoReferencias(f),
        h('div', { class: 'cartao' },
          h('h2', {}, 'Presença digital'),
          p && p.url_site && h('dl', { class: 'dados' }, h('dt', {}, 'Site'), h('dd', {}, linkSeguro(p.url_site))),
          verif ? ['V1', 'V2', 'V3', 'V4', 'V5', 'V6'].map((k) => h('div', { class: 'verif' },
            h('code', {}, k), h('span', {}, VERIF[k], verif[k] && verif[k].url ? [' · ', linkSeguro(verif[k].url, 'abrir')] : ''), statusVerif(verif[k]))) :
            h('p', { class: 'legenda' }, 'Ainda não verificada.'),
          verif && verif.motivos && h('ul', { class: 'motivos' }, verif.motivos.map((m) => h('li', {}, m.replace(/\bV([1-6])\b/g, (_, n) => VERIF[`V${n}`]))))),

        cartaoAuditoria(f, e.id),
        op && h('div', { class: 'cartao' },
          h('h2', {}, `Lead Score · ${op.lead_score}`),
          (op.score_detalhe || []).map((l) => h('div', { class: 'linha-score' },
            h('span', {}, CRITERIO[l.criterio] || l.criterio),
            h('div', { class: 'trilho' }, h('span', { style: { width: `${(l.pontos / l.maximo) * 100}%` } })),
            h('span', { class: 'num' }, `${l.pontos}/${l.maximo}`),
            h('span', { class: 'motivo' }, l.motivo)))),

        h('div', { class: 'cartao' },
          h('h2', {}, 'Fontes e evidências'),
          f.validacao.evidencias.map((ev) => h('div', { class: 'evid' },
            h('span', { class: 'etiqueta fonte' }, { receita: 'Receita', osm: 'OpenStreetMap', fsq_os: 'Foursquare', http: 'Site/DNS', dns: 'DNS', busca_web: 'Busca web', manual: 'Manual', pagespeed: 'PageSpeed', crawler: 'Crawler', rdap: 'RDAP' }[ev.fonte] || ev.fonte),
            h('div', {},
              h('div', {}, ev.url ? linkSeguro(ev.url) : resumoEvidencia(ev)),
              h('div', { class: 'item-sub' }, `${quando(ev.coletado_em)} · confiabilidade ${ev.confiabilidade}${ev.operador ? ` · por ${ev.operador}` : ''}`)))))),

      h('div', { class: 'pilha' },
        acoes,
        controleNeo(f.neo, op),
        op && cartaoNegocio(op),
        op && cartaoTarefas(op),
        cartaoDemandasEmpresa(f.empresa, demandasEmpresa),
        linhaDoTempo(f, op),
        op && cartaoOferta(op),
        cartaoNeo(f.neo),
        h('div', { class: 'cartao' },
          h('h2', {}, 'Contatos'),
          f.contatos.length === 0 ? h('p', { class: 'legenda' }, 'Nenhum contato encontrado.') :
            f.contatos.map((c) => h('div', { class: 'contato' },
              h('div', {}, h('div', {}, /^https?:/.test(c.valor) ? linkSeguro(c.valor) : c.valor),
                h('small', {}, `${c.tipo} · fonte: ${c.fonte === 'receita' ? 'cadastro da Receita' : (c.fonte || '—')}`),
                c.suspeito && h('small', { class: 'contato-alerta' }, `Provavelmente não é da empresa: ${c.suspeito}. A Julia não usa este número.`),
                !c.suspeito && c.fonte === 'receita' && ['telefone', 'whatsapp'].includes(c.tipo) && h('small', { class: 'contato-nota' }, 'Telefone do cadastro: às vezes é do contador. Vale conferir.')),
              c.suspeito
                ? h('span', { class: 'etiqueta e-erro' }, 'de terceiro?')
                : h('span', { class: `etiqueta ${c.publico_comercial ? 'e-ok' : 'e-baixa'}`, title: c.publico_comercial ? '' : 'Pode ser contato pessoal (ex.: MEI). Não usar para abordagem sem confirmar.' },
                  c.publico_comercial ? 'comercial' : 'não confirmar'))),
          f.validacao.nao_encontrado.length > 0 && h('p', { class: 'ajuda', style: { marginTop: '12px' } },
            `Não encontrado: ${f.validacao.nao_encontrado.map((x) => x.replace('contato.', '')).join(', ')}`)),
        formVerificacaoManual(e.id))));
}

/** Histórico da oportunidade num lugar só: mensagens do Neo, respostas e anotações. */
function linhaDoTempo(f, op) {
  const eventos = [];
  (f.neo ? f.neo.envios : []).filter((x) => !x.teste && x.status === 'enviado').forEach((x) => eventos.push({
    quando: x.enviado_em, tipo: 'saida', titulo: x.tipo === 'primeira' ? 'Julia enviou a primeira mensagem' : 'Julia enviou o follow-up', texto: x.mensagem }));
  (op ? op.interacoes || [] : []).forEach((i) => {
    if (i.registrado_por === 'neo' && i.direcao === 'saida' && /^(Primeira mensagem|Follow-up):/.test(i.resumo)) return; // já aparece pelo envio
    const doNeo = i.registrado_por === 'neo' && i.direcao === 'saida';
    const respostaNeo = doNeo && i.resumo.startsWith('Neo: ');
    eventos.push({ quando: i.registrado_em, tipo: respostaNeo ? 'neo' : i.direcao,
      titulo: i.direcao === 'entrada' ? 'Mensagem da empresa' : respostaNeo ? 'Julia respondeu' : doNeo ? 'Julia' : i.resultado === 'contato_manual' ? 'Seu contato' : `Anotação · ${i.registrado_por}`,
      texto: respostaNeo ? i.resumo.slice(5) : i.resumo });
  });
  (op ? op.etapas || [] : []).forEach((x) => eventos.push({
    quando: x.em, tipo: 'etapa', titulo: `${STATUS[x.de] || x.de} → ${STATUS[x.para] || x.para}${x.por ? ` · ${x.por}` : ''}` }));
  eventos.sort((a, b) => new Date(b.quando) - new Date(a.quando));
  const registrar = h('textarea', { rows: '2', placeholder: 'Anotar: ligação, combinado, próximo passo…' });
  const salvar = h('button', { class: 'botao pequeno', onclick: async () => {
    const texto = registrar.value.trim();
    if (!texto || !op) return;
    try { await api('PATCH', `/v1/oportunidades/${op.id}`, { status: op.status, observacao: texto }); aviso('Anotação registrada.'); render(); }
    catch (e) { aviso(e.message); }
  } }, 'Registrar');
  return h('div', { class: 'cartao' },
    h('h2', {}, 'Linha do tempo'),
    eventos.length === 0 ? h('p', { class: 'legenda' }, 'Nenhuma conversa ainda.') :
      h('ol', { class: 'tempo' }, eventos.map((ev) => h('li', { class: `tempo-${ev.tipo}` },
        h('div', { class: 'tempo-titulo' }, ev.titulo, h('span', { class: 'item-sub' }, quando(ev.quando))),
        ev.texto && h('div', { class: 'tempo-texto' }, ev.texto)))),
    op && h('div', { class: 'anotar' }, registrar, salvar));
}

/** Quem conduz a conversa: o Neo ou uma pessoa. Aparece depois da primeira mensagem real do Neo. */
function controleNeo(neo, op) {
  if (!neo || !op) return null;
  const conversou = neo.envios.some((x) => !x.teste && x.status === 'enviado');
  const pausar = (pausado) => async () => {
    try {
      await api('POST', `/v1/oportunidades/${op.id}/neo`, { pausado });
      aviso(pausado ? 'Conversa assumida: a Julia parou de responder esta empresa.' : 'Conversa devolvida à Julia.');
      render();
    } catch (e) { aviso(e.message); }
  };
  if (!conversou) return null;
  return h('div', { class: `controle-neo${op.neo_pausado_em ? ' pausado' : ''}` },
    op.neo_pausado_em
      ? [h('div', {}, h('b', {}, 'A conversa está com você.'), h('div', { class: 'item-sub' }, `A Julia não responde nem manda follow-up desde ${quando(op.neo_pausado_em)}. Responda pelo WhatsApp da IONEXT.`)),
        h('button', { class: 'botao pequeno', type: 'button', onclick: pausar(false) }, 'Devolver à Julia')]
      : [h('div', {}, h('b', {}, 'A Julia está conduzindo.'), h('div', { class: 'item-sub' }, 'Assuma quando quiser falar você mesmo: ela para de responder esta empresa.')),
        h('button', { class: 'botao pequeno azul', type: 'button', onclick: pausar(true) }, 'Assumir conversa')]);
}

const OFERTA_CURTA = { site: 'site', atendimento: 'agente de atendimento', agendamento: 'agente de agendamento' };

/** O que o Neo oferece primeiro (e o que fica para depois), escolhido pelo tipo de negócio e pela presença digital. */
function cartaoOferta(op) {
  const o = op.oferta;
  if (!o) return null;
  return h('div', { class: 'cartao' },
    h('h2', {}, 'Oferta da Julia'),
    h('p', {}, h('b', {}, o.nome.charAt(0).toUpperCase() + o.nome.slice(1))),
    h('p', { class: 'legenda' }, o.porque),
    o.ganhos && h('ul', { class: 'oferta-ganhos' }, o.ganhos.map((g) => h('li', {}, g))),
    o.complementar && h('p', { class: 'item-sub' }, `Depois, se fizer sentido: ${o.complementar.nome}.`));
}

function cartaoNeo(neo) {
  if (!neo) return null;
  const rotulo = { reservado: 'na fila', enviado: 'enviado', falhou: 'falhou', cancelado: 'cancelado' };
  const classe = { reservado: 'e-media', enviado: 'e-ok', falhou: 'e-baixa', cancelado: 'e-baixa' };
  const semZap = neo.envios.find((x) => x.erro === 'número sem WhatsApp');
  return h('div', { class: 'cartao' },
    h('h2', {}, 'Julia (WhatsApp)'),
    neo.whatsapp
      ? h('p', {}, `Número para abordagem: ${neo.whatsapp.numero}`, h('br'), h('small', { class: 'legenda' }, `celular comercial · fonte: ${neo.whatsapp.fonte}`))
      : semZap
        ? h('p', { class: 'ajuda' }, `O número ${telFmt(semZap.telefone || semZap.destino)} não tem WhatsApp (conferido em ${quando(semZap.reservado_em)}). A Julia não vai abordar esta empresa; ligue ou procure outro contato.`)
        : h('p', { class: 'ajuda' }, 'Sem celular comercial confirmado. A Julia não aborda telefone fixo; mesmo aprovada, esta empresa não entra na fila.'),
    neo.envios.length === 0 ? h('p', { class: 'legenda' }, 'Nenhuma mensagem até agora.') :
      neo.envios.map((x) => h('div', { class: 'evid' },
        h('span', { class: `etiqueta ${classe[x.status] || ''}` }, rotulo[x.status] || x.status),
        h('div', {},
          h('div', {}, `${x.tipo === 'primeira' ? 'Primeira mensagem' : 'Follow-up'}${x.teste ? ' · teste (foi para o seu número)' : ''}`),
          x.mensagem && h('div', { class: 'item-sub', style: { whiteSpace: 'pre-wrap' } }, x.mensagem),
          x.erro && h('div', { class: 'item-sub' }, `Motivo: ${x.erro}`),
          h('div', { class: 'item-sub' }, quando(x.enviado_em || x.reservado_em))))));
}

// ------------------------------------------------------------------ referências para montar o site
const REDES_PAINEL = [
  [/(^|\.)instagram\.com$/, 'instagram', 'Instagram'],
  [/(^|\.)facebook\.com$|(^|\.)fb\.com$/, 'facebook', 'Facebook'],
  [/(^|\.)linktr\.ee$|(^|\.)linkr\.bio$|(^|\.)beacons\.ai$|(^|\.)bio\.link$/, 'linktree', 'Links da bio'],
  [/(^|\.)tiktok\.com$/, 'tiktok', 'TikTok'],
  [/(^|\.)linkedin\.com$/, 'linkedin', 'LinkedIn'],
  [/(^|\.)youtube\.com$/, 'youtube', 'YouTube'],
  [/^wa\.me$|(^|\.)whatsapp\.com$/, 'whatsapp', 'WhatsApp'],
];
const hostUrl = (u) => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ''); } catch { return null; } };
const ehMapa = (u) => { const x = hostUrl(u) || ''; return /^maps\.app\.goo\.gl$|^goo\.gl$|^g\.page$/.test(x) || (/(^|\.)google\.[a-z.]+$/.test(x) && /\/maps|[?&]cid=/.test(u)); };
const redeDaUrl = (u) => { const x = hostUrl(u); return x ? (REDES_PAINEL.find(([re]) => re.test(x)) || null) : null; };
/** "https://instagram.com/clinica.sorriso/" → "@clinica.sorriso" */
const rotuloLink = (u, rede) => {
  try {
    const url = new URL(u);
    const parte = url.pathname.split('/').filter(Boolean)[0];
    if (parte && ['instagram', 'tiktok'].includes(rede)) return `@${parte.replace(/^@/, '')}`;
    return (url.hostname.replace(/^www\./, '') + url.pathname).replace(/\/$/, '');
  } catch { return u; }
};

/**
 * Tudo o que serve de base para montar o site da empresa, num lugar só: site atual, Instagram,
 * Facebook, links da bio e perfil do Google. Junta contatos, verificações e evidências;
 * quando falta algo, oferece a busca pronta (marcada como "não confirmado") e um campo para colar o link.
 */
function cartaoReferencias(f) {
  const e = f.empresa;
  const p = f.presenca_digital;
  const links = new Map(); // url normalizada → { url, tipo, rotulo, fonte }
  const add = (url, tipo, rotulo, fonte) => {
    if (!/^https?:\/\//i.test(url || '')) return;
    const chave = url.toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/[?#].*$/, '').replace(/\/+$/, '');
    if (!links.has(chave)) links.set(chave, { url, tipo, rotulo, fonte });
  };
  const addAuto = (url, fonte) => {
    if (!/^https?:\/\//i.test(url || '')) return;
    const r = redeDaUrl(url);
    if (r) add(url, r[1], r[2], fonte);
    else if (ehMapa(url)) add(url, 'mapa', 'Google Maps', fonte);
  };

  if (p && p.url_site) add(p.url_site, 'site', 'Site atual', 'verificação de presença');
  (f.auditorias || []).forEach((a) => a.url && add(a.url, 'site', 'Site atual', 'auditoria'));
  const NOME_FONTE = { manual: 'você registrou', osm: 'OpenStreetMap', fsq_os: 'Foursquare', busca_web: 'busca web', receita: 'Receita', http: 'site/DNS' };
  (f.contatos || []).forEach((c) => addAuto(c.valor, NOME_FONTE[c.fonte] || c.fonte || 'contato'));
  (f.identificadores || []).forEach((i) => { if (i.fonte === 'google_maps_link') add(i.valor, 'mapa', 'Google Maps', 'você registrou'); });
  (f.validacao.evidencias || []).forEach((ev) => {
    if (ev.fonte !== 'manual' || !ev.url) return;
    const t = (ev.payload || {}).tipo;
    if (t === 'site_encontrado') add(ev.url, 'site', 'Site atual', 'você registrou');
    else if (t === 'perfil_google' || t === 'avaliacoes') { if (ehMapa(ev.url) || t === 'perfil_google') add(ev.url, 'mapa', 'Google Maps', 'você registrou'); }
    else addAuto(ev.url, 'você registrou');
  });

  const ordem = ['site', 'instagram', 'facebook', 'linktree', 'tiktok', 'youtube', 'linkedin', 'mapa', 'whatsapp'];
  const lista = [...links.values()].filter((l) => l.tipo !== 'whatsapp').sort((a, b) => ordem.indexOf(a.tipo) - ordem.indexOf(b.tipo));
  const tem = (t) => lista.some((l) => l.tipo === t);

  const copiar = async (texto, msg) => {
    try { await navigator.clipboard.writeText(texto); aviso(msg); } catch { aviso('Não deu para copiar. Selecione e copie manualmente.'); }
  };
  const linha = (l) => h('div', { class: `ref ref-${l.tipo}` },
    h('span', { class: 'ref-tipo' }, l.rotulo),
    h('div', { class: 'ref-link' }, linkSeguro(l.url, rotuloLink(l.url, l.tipo)), h('small', {}, `fonte: ${l.fonte}`)),
    h('button', { class: 'botao-texto', type: 'button', title: 'Copiar link', onclick: () => copiar(l.url, 'Link copiado') }, 'Copiar'));

  // buscas prontas para o que não foi encontrado (não são dados confirmados)
  const local = [e.cidade, e.uf].filter(Boolean).join(' ');
  const nome = e.nome_fantasia || e.razao_social || '';
  const google = (q) => `https://www.google.com/search?q=${encodeURIComponent(q)}`;
  const buscas = [
    !tem('instagram') && ['Procurar Instagram', google(`site:instagram.com "${nome}" ${e.cidade || ''}`.trim())],
    !tem('facebook') && ['Procurar Facebook', google(`site:facebook.com "${nome}" ${e.cidade || ''}`.trim())],
    !tem('site') && ['Procurar site', google(`"${nome}" ${[e.bairro, local].filter(Boolean).join(' ')}`)],
    !tem('mapa') && ['Abrir no Google Maps', `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([nome, e.endereco, e.bairro, local].filter(Boolean).join(', '))}`],
  ].filter(Boolean);

  // colar um link encontrado: o tipo é reconhecido pelo endereço
  const entrada = h('input', { type: 'url', placeholder: 'Achou? Cole aqui o link do Instagram, Facebook, site ou Google Maps' });
  const dica = h('small', { class: 'ref-dica' });
  const tipoDoLink = (u) => {
    if (!/^https?:\/\/\S+\.\S+/i.test(u)) return null;
    const r = redeDaUrl(u);
    if (r) return { tipo: 'rede_social', texto: `Vai salvar como ${r[2]}.` };
    if (ehMapa(u)) return { tipo: 'perfil_google', texto: 'Vai salvar como perfil no Google Maps.' };
    return { tipo: 'site_encontrado', texto: 'Vai salvar como site da empresa (a classificação passa para “Tem site”).' };
  };
  entrada.addEventListener('input', () => { const t = tipoDoLink(entrada.value.trim()); dica.textContent = t ? t.texto : ''; });
  const salvar = h('button', { class: 'botao pequeno', type: 'submit' }, 'Salvar');
  const form = h('form', { class: 'ref-form', onsubmit: async (ev) => {
    ev.preventDefault();
    let u = entrada.value.trim();
    if (u && !/^https?:\/\//i.test(u)) u = `https://${u}`;
    const t = tipoDoLink(u);
    if (!t) { aviso('Cole um link completo (ex.: https://instagram.com/empresa).'); entrada.focus(); return; }
    salvar.disabled = true;
    try { await api('POST', `/v1/empresas/${e.id}/evidencias-manuais`, { tipo: t.tipo, url: u }); aviso('Link salvo na ficha.'); render(); }
    catch (err) { aviso(err.message); salvar.disabled = false; }
  } }, entrada, salvar);

  // briefing para começar o site: dados da empresa + links
  const contato = (tipo) => (f.contatos || []).find((c) => c.tipo === tipo && !c.suspeito);
  const zap = f.neo && f.neo.whatsapp ? f.neo.whatsapp.numero : null;
  const tel = contato('telefone');
  const email = contato('email');
  const briefing = () => [
    `Empresa: ${nome}`,
    e.razao_social && e.razao_social !== nome && `Razão social: ${e.razao_social}`,
    e.cnpj && `CNPJ: ${cnpjFmt(e.cnpj)}`,
    `Segmento: ${nomeSegmento(e.segmento)}`,
    [e.endereco, e.bairro, local, e.cep].some(Boolean) && `Endereço: ${[e.endereco, e.bairro, local].filter(Boolean).join(', ')}${e.cep ? ` · CEP ${e.cep}` : ''}`,
    zap && `WhatsApp: ${telFmt(zap)}`,
    tel && (!zap || tel.valor_normalizado !== zap) && `Telefone: ${telFmt(tel.valor_normalizado || tel.valor)}`,
    email && `E-mail: ${email.valor}`,
    ...lista.map((l) => `${l.rotulo}: ${l.url}`),
  ].filter(Boolean).join('\n');

  return h('div', { class: 'cartao referencias' },
    h('div', { class: 'ref-cabecalho' },
      h('h2', {}, 'Referências para o site'),
      h('button', { class: 'botao pequeno', type: 'button', title: 'Nome, segmento, endereço, contatos e links, prontos para colar',
        onclick: () => copiar(briefing(), 'Dados da empresa copiados — é só colar no pedido do site') }, 'Copiar dados')),
    lista.length === 0
      ? h('p', { class: 'legenda' }, 'Ainda não há Instagram, site ou perfil do Google registrado para esta empresa.')
      : lista.map(linha),
    buscas.length > 0 && h('div', { class: 'ref-buscas' },
      h('small', {}, 'Buscar (não confirmado):'),
      buscas.map(([t, u]) => h('a', { class: 'ref-busca', href: u, target: '_blank', rel: 'noopener noreferrer' }, t))),
    form, dica);
}

function resumoEvidencia(ev) {
  const p = ev.payload || {};
  if (ev.fonte === 'receita') return `Base CNPJ ${p.referencia || ''} · CNAE ${p.cnae || ''} · ${p.situacao || ''}${p.porte ? ` · ${p.porte}` : ''}`;
  if (ev.fonte === 'busca_web') return `Busca: ${p.consulta || ''} · ${String(p.provedor || '').replace('cache:', '')} · ${(p.urls || []).length} links avaliados`;
  if (ev.fonte === 'http') return `${(p.checagens || []).length} domínios/sites testados: ${(p.checagens || []).map((c) => `${c.alvo} (${c.estado})`).join(', ')}`;
  if (ev.fonte === 'manual') return `Verificação manual: ${p.tipo || ''}${p.quantidade != null ? ` · ${p.quantidade} avaliações` : ''}${p.nota ? ` · nota ${p.nota}` : ''}${p.texto ? ` · ${p.texto}` : ''}`;
  return JSON.stringify(p).slice(0, 160);
}


const ICONE = (d, tam = 22) => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('width', String(tam)); svg.setAttribute('height', String(tam));
  svg.setAttribute('fill', 'none'); svg.setAttribute('stroke', 'currentColor'); svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round'); svg.setAttribute('stroke-linejoin', 'round'); svg.setAttribute('aria-hidden', 'true');
  for (const x of [].concat(d)) { const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', x); svg.append(p); }
  return svg;
};
const ICONE_BLOQUEIO = (t) => ICONE(['M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18Z', 'M5.6 5.6l12.8 12.8'], t);
const ICONE_OK = (t) => ICONE(['M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18Z', 'M8 12.5l2.6 2.6L16 9.5'], t);
const rotuloBloqueio = (b) => b.chave === 'cnpj' ? `CNPJ ${cnpjFmt(b.valor)}` : b.chave === 'telefone' ? `Telefone ${telFmt(b.valor)}` : b.chave === 'email' ? `E-mail ${b.valor}` : `Domínio ${b.valor}`;

/**
 * "Não contatar": pede confirmação num diálogo claro e, depois de gravado, mostra o comprovante do que foi
 * bloqueado. Resolve true se registrou.
 */
function confirmarNaoContatar(empresa, contatos) {
  return new Promise((resolver) => {
    const alvos = [empresa.cnpj && { chave: 'cnpj', valor: empresa.cnpj },
      ...contatos.filter((c) => ['telefone', 'whatsapp', 'email'].includes(c.tipo))
        .map((c) => ({ chave: c.tipo === 'email' ? 'email' : 'telefone', valor: c.valor_normalizado || c.valor }))].filter(Boolean);
    const unicos = [...new Map(alvos.map((a) => [`${a.chave}:${a.valor}`, a])).values()];
    const motivo = h('textarea', { id: 'nc-motivo', rows: '2', maxlength: '300', placeholder: 'Opcional. Ex.: respondeu “não tenho interesse, não me mandem mais mensagem”' });
    const erro = h('div', { class: 'erro', role: 'alert' });
    const confirmar = h('button', { class: 'botao pequeno perigo armado', type: 'submit' }, 'Sim, não contatar');
    let registrou = false;
    const form = h('form', { method: 'dialog', onsubmit: async (ev) => {
      ev.preventDefault();
      confirmar.disabled = true; confirmar.textContent = 'Registrando…'; erro.textContent = '';
      try {
        const r = await api('POST', `/v1/empresas/${empresa.id}/nao-contatar`, { motivo: motivo.value.trim() || undefined });
        registrou = true;
        mostrarComprovante(r);
      } catch (e) {
        erro.textContent = e.message; confirmar.disabled = false; confirmar.textContent = 'Sim, não contatar';
      }
    } },
      h('div', { class: 'nc-icone perigo' }, ICONE_BLOQUEIO(30)),
      h('h2', { id: 'dlg-nc-titulo' }, 'Não contatar ', h('em', {}, empresa.nome_fantasia), '?'),
      h('p', { class: 'legenda' }, 'Use quando a empresa pediu para não receber mensagens (LGPD). Ao confirmar:'),
      h('ul', { class: 'nc-efeitos' },
        h('li', {}, 'a Julia não manda mais nenhuma mensagem e a empresa sai da fila;'),
        h('li', {}, 'as oportunidades abertas dela são descartadas do funil;'),
        h('li', {}, 'ela não volta em buscas futuras.')),
        unicos.length ? h('div', { class: 'nc-alvos' }, h('span', { class: 'kpi-rotulo' }, 'Será bloqueado'),
        h('ul', {}, unicos.map((a) => h('li', {}, rotuloBloqueio(a)))))
        : h('p', { class: 'erro' }, 'Esta empresa não tem CNPJ, telefone nem e-mail cadastrados: não há o que bloquear.'),
      h('div', { class: 'campo' }, h('label', { for: 'nc-motivo' }, 'O que a empresa disse'), motivo),
      erro,
      h('div', { class: 'acoes' },
        h('button', { class: 'botao pequeno', type: 'button', onclick: () => fechar() }, 'Cancelar'),
        unicos.length ? confirmar : null));
    const dlg = h('dialog', { class: 'dialogo dialogo-largo dialogo-nc', 'aria-labelledby': 'dlg-nc-titulo' }, form);
    function mostrarComprovante(r) {
      dlg.replaceChildren(h('div', { class: 'nc-feito', role: 'status' },
        h('div', { class: 'nc-icone ok' }, ICONE_OK(34)),
        h('h2', { id: 'dlg-nc-titulo' }, 'Pronto: ', h('em', {}, 'não contatar'), ' registrado'),
        h('p', {}, `${r.nome} não receberá mais mensagens da IONEXT.`),
        h('ul', { class: 'nc-efeitos ok' },
          h('li', {}, r.bloqueados.length === 1 ? '1 contato bloqueado' : `${r.bloqueados.length} contatos bloqueados`, ': ', r.bloqueados.map(rotuloBloqueio).join(' · ')),
          h('li', {}, r.oportunidades_descartadas
            ? `${r.oportunidades_descartadas} oportunidade${r.oportunidades_descartadas === 1 ? '' : 's'} descartada${r.oportunidades_descartadas === 1 ? '' : 's'} — saiu da fila da Julia`
            : 'Nenhuma oportunidade aberta — já estava fora da fila da Julia'),
          r.outras_empresas ? h('li', {}, `${r.outras_empresas} outra${r.outras_empresas === 1 ? '' : 's'} empresa${r.outras_empresas === 1 ? '' : 's'} com o mesmo contato também saiu da fila`) : null,
          h('li', {}, `Registrado em ${quando(new Date().toISOString())} na linha do tempo.`)),
        h('div', { class: 'acoes' }, h('button', { class: 'botao pequeno azul', type: 'button', onclick: () => fechar(), autofocus: true }, 'Entendi'))));
      dlg.querySelector('button').focus();
    }
    let feito = false;
    const fechar = () => { if (feito) return; feito = true; dlg.close(); dlg.remove(); resolver(registrou); };
    dlg.addEventListener('cancel', (ev) => { ev.preventDefault(); fechar(); });
    document.body.append(dlg);
    dlg.showModal();
    motivo.focus();
  });
}

function cartaoAcoes(op, empresa, ficha) {
  const mudar = async (status, msg) => {
    let extra = {};
    if (status === 'perdida') {
      const m = await pedirMotivoPerda(empresa.nome_fantasia);
      if (!m) return;
      extra = m;
    }
    try { await api('PATCH', `/v1/oportunidades/${op.id}`, { status, ...extra }); aviso(msg); render(); } catch (e) { aviso(e.message); }
  };
  const bloqueada = (ficha.nao_contatar || []).length > 0;
  const confirmarOptOut = async () => {
    if (await confirmarNaoContatar(empresa, ficha.contatos || [])) render();
  };
  if (bloqueada) {
    return h('div', { class: 'cartao' }, h('h2', {}, 'Ações'),
      h('p', { class: 'legenda', style: { margin: 0 } }, 'Empresa marcada como “não contatar”: nenhuma ação de contato disponível.'));
  }
  return h('div', { class: 'cartao' },
    h('h2', {}, 'Ações'),
    h('p', { class: 'legenda', style: { marginTop: '-6px', marginBottom: '14px' } }, `Status: ${op.status === 'abordada' && op.contato_manual ? 'Contatada por você' : STATUS[op.status] || op.status}`,
      op.oferta ? ` · Sugestão: ${op.oferta.nome}` : ''),
    h('div', { class: 'acoes' },
      // antes do contato: revisar e aprovar para o Neo
      // o Neo aborda todos os tipos (A, B, C e D), cada um com a sua oferta
      ['nova', 'revisada'].includes(op.status) && h('button', { class: 'botao azul', onclick: () => mudar('aprovada_para_contato', 'Aprovada para a Julia.') }, 'Aprovar para a Julia'),
      ['nova', 'revisada', 'aprovada_para_contato', 'abordada'].includes(op.status) && !op.contato_manual
        && h('button', { class: 'botao', onclick: async () => { if (await registrarContatoProprio(op.id, empresa.nome_fantasia)) render(); } }, 'Eu entrei em contato'),
      op.status === 'nova' && h('button', { class: 'botao', onclick: () => mudar('revisada', 'Marcada como revisada.') }, 'Marcar revisada'),
      op.status === 'aprovada_para_contato' && h('button', { class: 'botao', onclick: () => mudar('revisada', 'Tirada da fila da Julia.') }, 'Tirar da fila da Julia'),
      // depois do contato: etapas do funil
      ['abordada', 'respondeu'].includes(op.status) && h('button', { class: 'botao azul', onclick: () => mudar('reuniao', 'Reunião marcada. Informe o dia em “Negócio”.') }, 'Reunião marcada'),
      ['abordada', 'respondeu', 'reuniao'].includes(op.status) && h('button', { class: op.status === 'reuniao' ? 'botao azul' : 'botao', onclick: () => mudar('proposta', 'Proposta enviada. Informe o valor em “Negócio”.') }, 'Proposta enviada'),
      ['reuniao', 'proposta'].includes(op.status) && h('button', { class: 'botao', onclick: () => mudar('ganha', 'Negócio ganho!') }, 'Ganha'),
      ['abordada', 'respondeu', 'reuniao', 'proposta'].includes(op.status) && h('button', { class: 'botao', onclick: () => mudar('perdida', 'Marcada como perdida.') }, 'Perdida'),
      ['nova', 'revisada', 'aprovada_para_contato'].includes(op.status) && h('button', { class: 'botao', onclick: () => mudar('descartada', 'Descartada.') }, 'Descartar'),
      ['descartada', 'perdida', 'obsoleta'].includes(op.status) && h('button', { class: 'botao', onclick: () => mudar('nova', 'Reaberta.') }, 'Reabrir'),
      op.status === 'abordada' && op.contato_manual && h('button', { class: 'botao', title: 'Marcou por engano: a Julia pode voltar a falar com esta empresa', onclick: async () => {
        try { await api('DELETE', `/v1/oportunidades/${op.id}/contato-manual`); aviso('Contato desfeito.'); render(); } catch (e) { aviso(e.message); }
      } }, 'Desfazer meu contato'),
      h('button', { class: 'botao perigo', onclick: confirmarOptOut }, ICONE_BLOQUEIO(15), 'Não contatar')),
    h('p', { class: 'ajuda', style: { marginTop: '12px' } }, op.contato_manual
      ? 'Contato feito por você: a Julia não fala com esta empresa.'
      : 'Nada é enviado automaticamente: a Julia só lê empresas aprovadas aqui.'));
}

/** Tarefas com data ("ligar terça", "enviar proposta"). As vencidas aparecem no "Para hoje". */

/** Demandas (trabalhos) ligadas à empresa, com atalho para criar outra já com o cliente preenchido. */
function cartaoDemandasEmpresa(e, lista) {
  if (!e) return null;
  const nova = async () => { if (await editarDemanda({ empresa_id: e.id, empresa_nome: e.nome_fantasia })) render(); };
  return h('div', { class: 'cartao' },
    h('div', { class: 'titulo-cartao' }, h('h2', { style: { margin: 0 } }, 'Demandas'),
      h('button', { class: 'botao pequeno', type: 'button', onclick: nova }, '+ Nova demanda')),
    lista.length === 0 ? h('p', { class: 'legenda', style: { margin: 0 } }, 'Nenhum trabalho registrado para esta empresa.')
      : h('div', { class: 'lista-demandas' }, lista.map((d) => {
        const p = prazoDemanda(d);
        return h('button', { type: 'button', class: 'linha-demanda', onclick: async () => { if (await editarDemanda(d)) render(); } },
          h('span', { class: 'item-titulo' }, d.titulo),
          h('span', { class: 'item-sub' }, [COLUNAS_DEMANDA.find(([k]) => k === d.status)[1], TIPOS_DEMANDA[d.tipo], p && p.texto].filter(Boolean).join(' · ')));
      })));
}

function cartaoTarefas(op) {
  const tarefas = op.tarefas || [];
  const diaMais = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const proxSegunda = () => { const d = new Date(); return diaMais(((8 - d.getDay()) % 7) || 7); };
  const titulo = h('input', { type: 'text', id: 'tarefa-titulo', maxlength: '200', placeholder: 'Ex.: ligar para a recepção' });
  const data = h('input', { type: 'date', id: 'tarefa-data', value: diaMais(1) });
  const atalho = (rotulo, valor) => h('button', { type: 'button', class: 'chip-data', onclick: () => { data.value = valor; titulo.focus(); } }, rotulo);
  const hoje = hojeISO();
  const situacao = (t) => t.concluida_em ? 'feita' : t.vence_em < hoje ? 'atrasada' : t.vence_em === hoje ? 'hoje' : '';
  const acao = async (fn, msg) => { try { await fn(); if (msg) aviso(msg); render(); } catch (e) { aviso(e.message); } };
  return h('div', { class: 'cartao' },
    h('h2', {}, 'Tarefas'),
    tarefas.length === 0 ? h('p', { class: 'legenda' }, 'Nenhuma tarefa. Crie uma para não esquecer o próximo passo.') :
      h('ul', { class: 'tarefas' }, tarefas.map((t) => h('li', { class: `tarefa ${situacao(t)}` },
        h('input', { type: 'checkbox', class: 'marcar', checked: !!t.concluida_em, 'aria-label': `Concluir: ${t.titulo}`,
          onchange: (ev) => acao(() => api('PATCH', `/v1/tarefas/${t.id}`, { concluida: ev.target.checked }), ev.target.checked ? 'Tarefa concluída.' : null) }),
        h('div', { class: 'tarefa-texto' }, h('div', {}, t.titulo),
          h('div', { class: 'item-sub' }, situacao(t) === 'atrasada' ? `Atrasada · era ${dataCurta(t.vence_em)}` : situacao(t) === 'hoje' ? 'Hoje' : dataCurta(t.vence_em))),
        h('button', { class: 'botao-texto', type: 'button', 'aria-label': `Apagar: ${t.titulo}`, title: 'Apagar', onclick: () => acao(() => api('DELETE', `/v1/tarefas/${t.id}`)) }, '×')))),
    h('form', { class: 'nova-tarefa', onsubmit: (ev) => {
      ev.preventDefault();
      if (!titulo.value.trim() || !data.value) { titulo.focus(); return; }
      acao(() => api('POST', `/v1/oportunidades/${op.id}/tarefas`, { titulo: titulo.value.trim(), vence_em: data.value }), 'Tarefa criada.');
    } },
      h('div', { class: 'nova-tarefa-linha' }, titulo, data, h('button', { class: 'botao pequeno', type: 'submit' }, 'Adicionar')),
      h('div', { class: 'chips-data' }, atalho('Hoje', diaMais(0)), atalho('Amanhã', diaMais(1)), atalho('Em 3 dias', diaMais(3)), atalho('Próxima segunda', proxSegunda()))));
}

const CLASSE_SITE = { B: ['Desatualizado', 'e-erro'], C: ['Funciona, com problemas', 'e-alerta'], D: ['Moderno', 'e-ok'] };
const GRAVIDADE = { grave: 'Grave', moderado: 'Moderado', oportunidade: 'Oportunidade', info: 'Observação' };

/** Relatório do Motor 02: notas do PageSpeed, prints, problemas com evidência, pontos positivos e o que a IONEXT resolve. */
function cartaoAuditoria(f, empresaId) {
  const p = f.presenca_digital;
  const a = (f.auditorias || [])[0];
  const pedido = f.auditoria_pedido;
  if (!a && !(p && p.url_site)) return null;
  const auditarDeNovo = h('button', { class: 'botao pequeno', type: 'button', onclick: async () => {
    try { await api('POST', `/v1/empresas/${empresaId}/auditar`); aviso('Na fila: o motor audita em instantes.'); render(); } catch (e) { aviso(e.message); }
  } }, a ? 'Auditar de novo' : 'Auditar agora');
  const estadoFila = pedido && h('p', { class: 'ajuda', style: { margin: '0 0 12px' } },
    pedido.reservado_em ? 'Auditando agora…'
      : pedido.ultimo_erro ? `Na fila. A última tentativa falhou (${pedido.ultimo_erro}); nova tentativa ${quando(pedido.proxima_tentativa)}.`
        : `Na fila de auditoria desde ${quando(pedido.pedido_em)}.`);
  if (!a) {
    return h('div', { class: 'cartao' },
      h('div', { class: 'titulo-cartao' }, h('h2', {}, 'Auditoria do site')),
      estadoFila || h('p', { class: 'legenda' }, 'Ainda não auditado. O Motor 02 audita os sites encontrados automaticamente.'),
      h('div', { class: 'acoes' }, !pedido && auditarDeNovo));
  }
  const nota = (v) => h('span', { class: `nota-psi ${v == null ? '' : v >= 90 ? 'boa' : v >= 50 ? 'media' : 'ruim'}` }, v ?? '—');
  const colunaPsi = (m, rotulo) => m && h('div', { class: 'psi-coluna' },
    h('div', { class: 'kpi-rotulo' }, rotulo),
    h('div', { class: 'psi-notas' },
      [['Desempenho', m.desempenho], ['SEO', m.seo], ['Acessibilidade', m.acessibilidade], ['Boas práticas', m.boas_praticas]]
        .map(([r, v]) => h('div', { class: 'psi-nota' }, nota(v), h('span', {}, r)))),
    m.lcp_ms != null && h('div', { class: 'item-sub' }, `Conteúdo principal em ${(m.lcp_ms / 1000).toFixed(1)} s`));
  const problemas = (a.achados || []).filter((x) => x.gravidade === 'grave' || x.gravidade === 'moderado');
  const outros = (a.achados || []).filter((x) => x.gravidade === 'oportunidade' || x.gravidade === 'info');
  const achado = (x) => h('li', { class: `achado achado-${x.gravidade}` },
    h('div', { class: 'achado-topo' }, h('span', { class: `razao razao-${x.gravidade}` }, GRAVIDADE[x.gravidade]), h('b', {}, x.titulo)),
    h('div', {}, x.detalhe),
    (x.pagina || x.evidencia) && h('div', { class: 'achado-evid' }, x.pagina ? linkSeguro(x.pagina, x.pagina.replace(/^https?:\/\/(www\.)?/, '').slice(0, 60)) : '', x.evidencia ? h('code', {}, x.evidencia) : ''),
    h('div', { class: 'item-sub' }, `Recomendação: ${x.recomendacao}`));
  const [rotulo, cls] = CLASSE_SITE[a.classe] || [a.classe, ''];
  return h('div', { class: 'cartao auditoria' },
    h('div', { class: 'titulo-cartao' }, h('h2', {}, 'Auditoria do site'), h('span', { class: `etiqueta ${cls}` }, `${a.classe} · ${rotulo}`)),
    h('p', { class: 'legenda', style: { margin: '-6px 0 12px' } }, `${quando(a.executada_em)} · `, linkSeguro(a.url_final || a.url, (a.url_final || a.url).replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')),
      ` · ${(a.paginas || []).length} página(s) lidas`),
    a.resumo && h('p', { class: 'resumo-auditoria' }, a.resumo),
    estadoFila,
    (a.psi && (a.psi.mobile || a.psi.desktop)) ? h('div', { class: 'psi' }, colunaPsi(a.psi.mobile, 'PageSpeed · celular'), colunaPsi(a.psi.desktop, 'PageSpeed · computador'))
      : h('p', { class: 'ajuda' }, 'Sem notas do PageSpeed nesta auditoria (o Google não respondeu); a classe saiu só da leitura do site.'),
    (a.screenshots || []).length > 0 && h('div', { class: 'prints' }, a.screenshots.map((src, i) => h('img', { src, alt: i === 0 ? 'Página no celular (PageSpeed)' : 'Página no computador (PageSpeed)', loading: 'lazy', class: i === 0 ? 'print-celular' : 'print-desktop' }))),
    problemas.length ? [h('h3', {}, `Problemas (${problemas.length})`), h('ul', { class: 'achados' }, problemas.map(achado))]
      : h('p', { class: 'legenda' }, 'Nenhum problema relevante encontrado.'),
    outros.length > 0 && [h('h3', {}, 'Oportunidades e observações'), h('ul', { class: 'achados' }, outros.map(achado))],
    (a.pontos_positivos || []).length > 0 && [h('h3', {}, 'Pontos positivos'),
      h('div', { class: 'positivos' }, a.pontos_positivos.map((x) => h('span', { class: 'etiqueta e-ok', title: x.detalhe }, x.titulo)))],
    (a.servicos_recomendados || []).length > 0 && [h('h3', {}, 'O que a IONEXT pode resolver'),
      h('div', { class: 'positivos' }, a.servicos_recomendados.map((x) => h('span', { class: 'etiqueta' }, x)))],
    h('div', { class: 'acoes', style: { marginTop: '14px' } }, !pedido && auditarDeNovo,
      h('span', { class: 'ajuda' }, 'Nunca diga ao cliente que o site é "ruim": use os pontos positivos e fale de oportunidade.')));
}

const SOLUCOES = ['Site institucional', 'Landing page', 'Reformulação do site', 'Sistema personalizado', 'Atendimento com IA no WhatsApp', 'Automação comercial'];

/** Reunião, proposta e previsão de fechamento. Aparece quando a conversa começa ou quando já há algo preenchido. */
function cartaoNegocio(op) {
  const temAlgo = op.reuniao_em || op.proposta_valor != null || op.proposta_solucao || op.previsao_fechamento;
  if (!temAlgo && !['respondeu', 'reuniao', 'proposta', 'ganha', 'perdida'].includes(op.status)) return null;
  const local = (iso) => {
    if (!iso) return '';
    const d = new Date(iso); const z = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`;
  };
  const reuniao = h('input', { type: 'datetime-local', id: 'neg-reuniao', value: local(op.reuniao_em) });
  const valor = h('input', { type: 'number', id: 'neg-valor', min: '0', step: '0.01', inputmode: 'decimal', placeholder: 'ex.: 2500', value: op.proposta_valor ?? '' });
  const solucao = h('input', { type: 'text', id: 'neg-solucao', maxlength: '300', list: 'neg-solucoes', placeholder: 'ex.: Site institucional', value: op.proposta_solucao || '' });
  const previsao = h('input', { type: 'date', id: 'neg-previsao', value: op.previsao_fechamento || '' });
  const erro = h('div', { class: 'erro', role: 'alert' });
  const ganha = op.status === 'ganha';
  const salvar = h('button', { class: 'botao pequeno primario', type: 'submit' }, 'Salvar');
  const campo = (rotulo, el, dica) => h('div', { class: 'campo' }, h('label', { for: el.id }, rotulo), el, dica && h('small', { class: 'ajuda' }, dica));
  return h('div', { class: 'cartao' },
    h('h2', {}, 'Negócio'),
    h('form', { class: 'form-negocio', onsubmit: async (ev) => {
      ev.preventDefault(); erro.textContent = '';
      const v = valor.value.trim() === '' ? null : Number(valor.value);
      if (v != null && (!Number.isFinite(v) || v < 0)) { erro.textContent = 'Valor inválido.'; valor.focus(); return; }
      salvar.disabled = true;
      try {
        await api('PATCH', `/v1/oportunidades/${op.id}/negocio`, {
          reuniao_em: reuniao.value ? new Date(reuniao.value).toISOString() : null,
          proposta_valor: v,
          proposta_solucao: solucao.value.trim() || null,
          previsao_fechamento: previsao.value || null,
        });
        aviso('Negócio atualizado.'); render();
      } catch (e) { erro.textContent = e.message; salvar.disabled = false; }
    } },
      h('div', { class: 'grade-campos' },
        campo('Reunião', reuniao),
        campo(ganha ? 'Valor fechado (R$)' : 'Valor da proposta (R$)', valor),
        campo('Solução proposta', solucao),
        campo('Previsão de fechamento', previsao, ganha ? null : 'Aparece em “Para hoje” quando a data chegar.')),
      h('datalist', { id: 'neg-solucoes' }, SOLUCOES.map((x) => h('option', { value: x }))),
      erro,
      h('div', { class: 'acoes' }, salvar)));
}

function formVerificacaoManual(empresaId) {
  const tipo = h('select', {},
    h('option', { value: 'perfil_google' }, 'Perfil no Google Maps'),
    h('option', { value: 'avaliacoes' }, 'Avaliações (quantidade e nota)'),
    h('option', { value: 'atividade_recente' }, 'Atividade recente (post/avaliação)'),
    h('option', { value: 'link_bio' }, 'Link na bio do Instagram'),
    h('option', { value: 'site_encontrado' }, 'Encontrei o site da empresa'),
    h('option', { value: 'rede_social' }, 'Encontrei o Instagram/Facebook da empresa'),
    h('option', { value: 'observacao' }, 'Observação'));
  const url = h('input', { type: 'url', placeholder: 'https://…' });
  const quantidade = h('input', { type: 'number', min: 0, placeholder: 'ex.: 84' });
  const nota = h('input', { type: 'number', min: 0, max: 5, step: '0.1', placeholder: 'ex.: 4.8' });
  const data = h('input', { type: 'date' });
  const texto = h('textarea', { rows: 2, placeholder: 'Detalhes (opcional)' });
  const cQtd = h('div', { class: 'campo' }, h('label', {}, 'Avaliações'), quantidade);
  const cNota = h('div', { class: 'campo' }, h('label', {}, 'Nota'), nota);
  const cData = h('div', { class: 'campo' }, h('label', {}, 'Data'), data);
  const cUrl = h('div', { class: 'campo' }, h('label', {}, 'Link'), url);
  const ajustar = () => {
    const t = tipo.value;
    cQtd.hidden = cNota.hidden = t !== 'avaliacoes';
    cData.hidden = t !== 'atividade_recente';
    cUrl.hidden = t === 'observacao';
  };
  tipo.addEventListener('change', ajustar);
  ajustar();
  const botao = h('button', { class: 'botao primario', type: 'submit' }, 'Registrar');
  return h('form', {
    class: 'cartao',
    onsubmit: async (ev) => {
      ev.preventDefault();
      botao.disabled = true;
      const corpo = { tipo: tipo.value };
      if (!cUrl.hidden && url.value) corpo.url = url.value.trim();
      if (!cQtd.hidden && quantidade.value) corpo.quantidade = Number(quantidade.value);
      if (!cNota.hidden && nota.value) corpo.nota = Number(nota.value);
      if (!cData.hidden && data.value) corpo.data = data.value;
      if (texto.value.trim()) corpo.texto = texto.value.trim();
      try {
        const r = await api('POST', `/v1/empresas/${empresaId}/evidencias-manuais`, corpo);
        aviso(`Registrado. Score agora: ${r.lead_score ?? '—'}`);
        render();
      } catch (e) { aviso(e.message); } finally { botao.disabled = false; }
    },
  },
    h('h2', {}, 'Verificação manual'),
    h('p', { class: 'legenda', style: { marginTop: '-6px', marginBottom: '14px' } }, 'Abra o Google Maps ou o Instagram no navegador e registre aqui o que viu. Isso sobe a confiabilidade e o score.'),
    h('div', { class: 'pilha' },
      h('div', { class: 'campo' }, h('label', {}, 'O que você verificou'), tipo),
      cUrl,
      h('div', { class: 'grade', style: { gridTemplateColumns: '1fr 1fr' } }, cQtd, cNota),
      cData,
      h('div', { class: 'campo' }, h('label', {}, 'Observação'), texto),
      h('div', {}, botao)));
}

// ------------------------------------------------------------------ roteamento
let timerAtualizacao = null;

let ultimaTela = null;
/** Sobe a cada render(): tela que terminou de carregar depois de outra navegação não pinta por cima da atual. */
let geracaoTela = 0;
let timerCarregando = null;
async function render() {
  clearInterval(timerAtualizacao);
  clearTimeout(timerCarregando);
  const minha = ++geracaoTela;
  const [caminho, qs] = (location.hash.slice(1) || '/').split('?');
  const novoEndereco = location.hash !== render.hash;
  render.hash = location.hash;
  const entrando = caminho !== ultimaTela;
  const primeira = ultimaTela === null;
  ultimaTela = caminho;
  const filtrando = !entrando && novoEndereco;
  if (!semMovimento()) {
    if (entrando) $app.classList.add('saindo');
    else if (filtrando) $app.classList.add('trocando');
    lembrarAbaCanal();
  }
  // tela nova demorando: em vez de deixar a anterior parada na frente, mostra que está carregando
  if (entrando && !primeira) {
    timerCarregando = setTimeout(() => {
      if (minha !== geracaoTela) return;
      $app.classList.remove('saindo');
      $app.replaceChildren(h('div', { class: 'vazio carregando' }, 'Carregando…'));
    }, 250);
  }
  const params = new URLSearchParams(qs || '');
  document.querySelectorAll('.abas a').forEach((a) => a.classList.toggle('ativa',
    (a.dataset.aba === 'inicio' && caminho === '/') || (a.dataset.aba === 'empresas' && caminho.startsWith('/empresa'))
    || (a.dataset.aba === 'funil' && caminho === '/funil') || (a.dataset.aba === 'resultados' && caminho === '/resultados') || (a.dataset.aba === 'precificacao' && caminho === '/precificacao') || (a.dataset.aba === 'demandas' && caminho === '/demandas') || (a.dataset.aba === 'calendario' && caminho === '/calendario')));
  moverIndicador(!primeira);
  // filtro na mesma tela: a pílula vai para a opção clicada na hora, antes dos dados chegarem
  if (filtrando && !semMovimento()) {
    const canalNovo = params.get('canal') || params.get('periodo') || '';
    const opcoes = $app.querySelectorAll('.abas-canal [data-canal]');
    if (opcoes.length) {
      opcoes.forEach((o) => o.classList.toggle('ativa', o.dataset.canal === canalNovo));
      deslizarAbaCanal(true);
      lembrarAbaCanal();
    }
  }
  try {
    if (caminho === '/') {
      await telaInicio();
      if (minha === geracaoTela) timerAtualizacao = setInterval(() => {
        const editando = formBuscaCache && (formBuscaCache.contains(document.activeElement) || formBuscaCache.querySelector('.seletor.aberto'));
        if (!document.hidden && !editando) telaInicio().catch(() => {});
      }, 10_000);
    } else if (caminho === '/empresas') await telaEmpresas(params);
    else if (caminho === '/funil') await telaFunil();
    else if (caminho === '/demandas') await telaDemandas(params);
    else if (caminho === '/calendario') await telaCalendario(params);
    else if (caminho === '/resultados') await telaResultados(params);
    else if (caminho === '/precificacao') await telaPrecificacao();
    else if (caminho.startsWith('/empresa/')) await telaEmpresa(caminho.split('/')[2]);
    else location.hash = '#/';
    clearTimeout(timerCarregando);
    if (minha !== geracaoTela) return; // outra aba foi aberta enquanto esta carregava
    if (caminho !== '/funil' && caminho !== '/demandas' && caminho !== '/calendario') $app.classList.remove('largo'); // só depois de a tela nova estar pronta (evita o pulo lateral)
    if (novoEndereco) window.scrollTo({ top: 0 });
    if (entrando) {
      if (!semMovimento()) {
        $app.classList.remove('entrando');
        void $app.offsetWidth; // reinicia a animação
        $app.classList.add('entrando');
        contarNumeros($app);
        clearTimeout(render.t);
        render.t = setTimeout(() => $app.classList.remove('entrando'), 1200);
      }
    } else if (filtrando && !semMovimento()) {
      $app.classList.remove('filtrando');
      void $app.offsetWidth;
      $app.classList.add('filtrando');
      clearTimeout(render.t);
      render.t = setTimeout(() => $app.classList.remove('filtrando'), 900);
    }
    deslizarAbaCanal(false);
  } catch (e) {
    if (minha !== geracaoTela) return;
    clearTimeout(timerCarregando);
    if (e.message !== 'sessão expirada') $app.replaceChildren(h('div', { class: 'vazio' }, `Erro: ${e.message}`));
  } finally {
    if (minha === geracaoTela) $app.classList.remove('saindo', 'trocando');
  }
}

async function iniciar() {
  const s = await api('GET', '/painel/sessao');
  if (!s.habilitado) {
    $app.replaceChildren(h('div', { class: 'login' }, h('div', { class: 'cartao' },
      h('span', { class: 'marca-ionext' }, 'ionext'),
      h('p', { class: 'legenda' }, 'Painel desligado. Defina PAINEL_SENHA no arquivo .env e reinicie.'))));
    return;
  }
  if (!s.logado) return telaLogin();
  document.getElementById('topo').hidden = false;
  SEGMENTOS = await api('GET', '/v1/segmentos');
  render();
}

// tema claro/escuro (tema.js já aplicou o salvo antes de pintar)
const corTema = () => document.querySelector('meta[name=theme-color]')
  .setAttribute('content', document.documentElement.dataset.theme === 'light' ? '#f4f2ee' : '#0a0a0c');
corTema();
document.getElementById('tema').addEventListener('click', (ev) => {
  const raiz = document.documentElement;
  const novo = raiz.dataset.theme === 'light' ? 'dark' : 'light';
  const aplicar = () => {
    raiz.dataset.theme = novo;
    try { localStorage.setItem('ionext-tema', novo); } catch { /* sem storage */ }
    corTema();
  };
  if (semMovimento()) return aplicar();
  if (!document.startViewTransition) {
    raiz.classList.add('trocando-tema'); aplicar();
    return setTimeout(() => raiz.classList.remove('trocando-tema'), 400);
  }
  const r = ev.currentTarget.getBoundingClientRect();
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  raiz.style.setProperty('--tema-x', `${x}px`);
  raiz.style.setProperty('--tema-y', `${y}px`);
  raiz.style.setProperty('--tema-r', `${Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))}px`);
  raiz.classList.add('revelando-tema');
  document.startViewTransition(aplicar).finished.finally(() => raiz.classList.remove('revelando-tema'));
});

// busca rápida no topo; atalho "/"
const campoBusca = document.getElementById('busca-rapida-campo');
document.getElementById('busca-rapida').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const t = campoBusca.value.trim();
  location.hash = t ? `#/empresas?q=${encodeURIComponent(t)}` : '#/empresas';
  campoBusca.blur();
});
document.addEventListener('keydown', (ev) => {
  if (ev.key !== '/' || ev.ctrlKey || ev.metaKey || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) return;
  if (getComputedStyle(campoBusca.parentElement).display === 'none') return;
  ev.preventDefault(); campoBusca.focus();
});

window.addEventListener('hashchange', render);
document.getElementById('sair').addEventListener('click', async () => { await api('POST', '/painel/sair'); telaLogin(); });
iniciar();
