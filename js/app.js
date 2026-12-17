import * as api from './api.js';
import * as C from './calc.js';
import { linhas, colunas, barrasHorizontais } from './charts.js';
import * as Rel from './relatorio.js';

// Trocada automaticamente pelo tools/publicar.mjs a cada publicação.
const VERSAO_APP = '2026-12-16-2349';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const N = C.num;
const SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const ddmm = (isoS) => (isoS ? `${isoS.slice(8, 10)}/${isoS.slice(5, 7)}` : '');
const dataLonga = (isoS) => { const d = C.deIso(isoS); return `${SEMANA[d.getDay()]}, ${ddmm(isoS)}`; };
const hojeIso = () => C.iso(new Date());
const kg = (v) => `${N(v)} kg`;

/* ============================== estado ============================== */

const K_PREFS = api.chave('treino_prefs'), K_SESSAO = api.chave('treino_sessao');
const PREFS_PADRAO = { aluno: '', local: '', metaSemanal: 4, descanso: 90, repsAlvo: 12, passo: 2.5, cor: 'laranja', fonte: 'm' };
// Cor do app. c = preenchimento dos botões (texto branco, >= 4,5:1) e texto no tema claro;
// e = texto e ícones no tema escuro (>= 4,5:1 sobre #1c1c1e); t/f = imagem do relatório.
const CORES = {
  laranja: { nome: 'Laranja', c: '#c2410c', e: '#ff8a4c', t: '#ff8a4c', f: '#2a1206' },
  vermelho: { nome: 'Vermelho', c: '#c92a2a', e: '#ff6b6b', t: '#ff8787', f: '#2a0b0b' },
  rosa: { nome: 'Rosa', c: '#c2255c', e: '#f783ac', t: '#f783ac', f: '#2a0a18' },
  roxo: { nome: 'Roxo', c: '#7048e8', e: '#a68bfb', t: '#b197fc', f: '#160f2e' },
  azul: { nome: 'Azul', c: '#1864ab', e: '#4dabf7', t: '#74c0fc', f: '#0a1a2e' },
  verde: { nome: 'Verde', c: '#237a36', e: '#51cf66', t: '#69db7c', f: '#0b2412' },
  grafite: { nome: 'Grafite', c: '#495057', e: '#adb5bd', t: '#ced4da', f: '#1a1c1f' },
};
const temaEscuro = matchMedia('(prefers-color-scheme: dark)');
// Tamanho do texto: multiplica todas as fontes do app (variável CSS --esc).
const FONTES = { p: { nome: 'Pequeno', e: 0.9 }, m: { nome: 'Padrão', e: 1 }, g: { nome: 'Grande', e: 1.15 }, gg: { nome: 'Maior', e: 1.3 } };
const lerJSON = (k, pad) => { try { return JSON.parse(localStorage.getItem(k)) ?? pad; } catch { return pad; } };

const estado = {
  dados: api.lerCache('dados'),   // { cadastro, series (compacto), lidoEm }
  prefs: { ...PREFS_PADRAO, ...lerJSON(K_PREFS, {}) },
  sessao: lerJSON(K_SESSAO, null), // treino em andamento
  view: 'inicio',
  rascunho: {},                    // inputs digitados no Treinar (sobrevivem a re-render)
  histFiltro: '',
  sessaoAberta: null,              // chave da sessão aberta no Histórico
  progAba: 'geral',
  progEx: '',
  fichaEdit: null,                 // { treino, exercicios, nova }
  descansoFim: 0,
};


function salvarPrefs() { localStorage.setItem(K_PREFS, JSON.stringify(estado.prefs)); }

/** Aplica a cor escolhida (por planilha). O index.html lê 'treino_cor' antes do CSS para não piscar. */
function aplicarCor() {
  const cor = CORES[estado.prefs.cor] || CORES.laranja;
  const atual = temaEscuro.matches ? cor.e : cor.c;
  document.documentElement.style.setProperty('--accent', atual);
  document.documentElement.style.setProperty('--accent-fill', cor.c);
  Rel.usarCor(cor);
  // Ícone do app na cor escolhida (vale para a próxima instalação / atualização do ícone).
  const id = CORES[estado.prefs.cor] ? estado.prefs.cor : 'laranja';
  document.querySelector('link[rel="manifest"]')?.setAttribute('href', id === 'laranja' ? 'manifest.webmanifest' : `manifest-${id}.webmanifest`);
  document.querySelector('link[rel="apple-touch-icon"]')?.setAttribute('href', `icons/${id}-180.png`);
  localStorage.setItem('treino_cor', JSON.stringify({ c: cor.c, e: cor.e, id }));
}
function aplicarFonte() {
  const e = (FONTES[estado.prefs.fonte] || FONTES.m).e;
  document.documentElement.style.setProperty('--esc', e);
  localStorage.setItem('treino_fonte', String(e));
}
aplicarFonte();
aplicarCor();
temaEscuro.addEventListener?.('change', aplicarCor);
function salvarSessao() {
  if (estado.sessao) localStorage.setItem(K_SESSAO, JSON.stringify(estado.sessao));
  else localStorage.removeItem(K_SESSAO);
}

/* ---------- dados atuais = planilha + o que ainda está na fila ---------- */

let memo = { chave: '', series: [], sess: [], rec: null };
function chaveMemo() { return (estado.dados?.lidoEm || '') + '|' + api.filaCrua(); }

function series() {
  const k = chaveMemo();
  if (memo.chave === k) return memo.series;
  const lista = C.expandir(estado.dados?.series);
  const porId = new Map(lista.map((s) => [s.id, s]));
  for (const item of api.fila()) {
    const d = item.dados || {};
    if (item.acao === 'addSerie' && !porId.has(d.id)) {
      const s = { ...d, serie: Number(d.serie), reps: Number(d.reps), peso: Number(d.peso), pendente: true, erro: item.erro };
      lista.push(s); porId.set(d.id, s);
    } else if (item.acao === 'editarSerie' && porId.has(d.id)) {
      Object.assign(porId.get(d.id), { ...d, serie: Number(d.serie), reps: Number(d.reps), peso: Number(d.peso), pendente: true });
    } else if (item.acao === 'apagarSerie') {
      const i = lista.findIndex((s) => s.id === d.id);
      if (i >= 0) { lista.splice(i, 1); porId.delete(d.id); }
    }
  }
  memo = { chave: k, series: lista, sess: null, rec: null };
  return lista;
}
function sessoes() { series(); return memo.sess || (memo.sess = C.sessoes(memo.series)); }
function recordes() { series(); return memo.rec || (memo.rec = C.recordes(memo.series)); }

function cadastro() {
  const base = estado.dados?.cadastro || { alunos: [], locais: [], treinos: [], exercicios: [], fichas: [] };
  const cad = JSON.parse(JSON.stringify(base));
  const addLista = (lista, nome) => { if (nome && !lista.some((x) => x.toLowerCase() === nome.toLowerCase())) lista.push(nome); };
  for (const item of api.fila()) {
    const d = item.dados || {};
    if (item.acao === 'salvarFicha') {
      addLista(cad.treinos, d.treino);
      d.exercicios.forEach((x) => addLista(cad.exercicios, x));
      const f = cad.fichas.find((x) => x.treino === d.treino);
      if (f) f.exercicios = [...d.exercicios]; else cad.fichas.push({ treino: d.treino, exercicios: [...d.exercicios] });
    } else if (item.acao === 'apagarFicha') {
      cad.fichas = cad.fichas.filter((x) => x.treino !== d.treino);
      cad.treinos = cad.treinos.filter((x) => x !== d.treino);
    } else if (item.acao === 'addCadastro') {
      addLista({ aluno: cad.alunos, local: cad.locais, treino: cad.treinos, exercicio: cad.exercicios }[d.tipo] || [], d.nome);
    }
  }
  return cad;
}
/** Treinos na ordem das fichas (a ordem da rotação). */
function ordemTreinos() {
  const cad = cadastro();
  const nomes = cad.fichas.filter((f) => f.exercicios.length).map((f) => f.treino);
  cad.treinos.forEach((t) => { if (!nomes.includes(t) && cad.fichas.some((f) => f.treino === t)) nomes.push(t); });
  return nomes;
}
function fichaDe(treino) { return cadastro().fichas.find((f) => f.treino === treino)?.exercicios || []; }
/*
 * Cada planilha é independente: aluno e local padrão só valem se existirem no Cadastro
 * DESTA planilha. Sem preferência válida, usa o local cadastrado por último. O local
 * escolhido ao começar um treino vira o padrão.
 */
function alunoPadrao() { const l = cadastro().alunos, p = estado.prefs.aluno; return (p && l.includes(p)) ? p : (l[0] || ''); }
function localPadrao() {
  const l = cadastro().locais, p = estado.prefs.local;
  if (p && l.includes(p)) return p;
  return l[l.length - 1] || ''; // o último do Cadastro é o local cadastrado mais recentemente
}
/** Locais do Cadastro desta planilha. */
function locais() { return cadastro().locais; }

/* ============================== util UI ============================== */

function toast(msg, { acao, onAcao, erro, tempo = 3500 } = {}) {
  const t = $('#toast');
  t.className = 'toast' + (erro ? ' erro' : '');
  t.innerHTML = `<span>${esc(msg)}</span>${acao ? `<button>${esc(acao)}</button>` : ''}`;
  t.hidden = false;
  if (acao) $('button', t).onclick = () => { t.hidden = true; onAcao(); };
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { t.hidden = true; }, tempo);
}
function setCarregando(sim) { $('#barra-carregando').hidden = !sim; }

function atualizarBadgeFila() {
  const f = api.fila();
  const pend = f.filter((x) => !x.erro).length, erros = f.filter((x) => x.erro).length;
  const b = $('#fila-badge');
  b.hidden = !(pend || erros);
  b.textContent = erros ? `${erros} com erro` : `${pend} enviando…`;
  b.classList.toggle('erro', !!erros);
}

function abrirDialogo(html, aoMontar) {
  const d = $('#dialogo');
  d.innerHTML = `<div class="folha">${html}</div>`;
  $$('[data-fechar]', d).forEach((b) => { b.onclick = () => d.close(); });
  aoMontar?.(d);
  if (!d.open) d.showModal();
  return d;
}
const topoDialogo = (t) => `<div class="folha-topo"><h2>${esc(t)}</h2><button class="fechar" data-fechar aria-label="Fechar">✕</button></div>`;

function digitando() {
  const a = document.activeElement;
  return a && ['INPUT', 'SELECT', 'TEXTAREA'].includes(a.tagName) && ($('#conteudo').contains(a) || $('#tela-ex').contains(a));
}

/* ============================== dados ============================== */

async function carregarDados() {
  const d = await api.chamar('dados');
  estado.dados = d;
  api.gravarCache('dados', d);
}

async function atualizarTudo() {
  if (!api.conectado()) return;
  setCarregando(true);
  try {
    await sincronizar(false);
    await carregarDados();
    if (!digitando()) render();
  } catch (e) {
    toast(e instanceof api.ErroRede ? 'Sem conexão. Mostrando os últimos dados salvos.' : e.message, { erro: true });
  } finally { setCarregando(false); }
}

let recarregarDepois = null;
/** Envia a fila; depois relê a planilha (sem atrapalhar quem está digitando). */
async function sincronizar(recarregar = true) {
  atualizarBadgeFila();
  if (!api.fila().some((x) => !x.erro)) return;
  try {
    const { enviados, recusados } = await api.enviarFila();
    recusados.forEach((x) => toast(`Não salvou "${x.resumo || x.acao}": ${x.erro}`, { erro: true, tempo: 6000 }));
    if (recarregar && enviados.length) {
      clearTimeout(recarregarDepois);
      recarregarDepois = setTimeout(() => carregarDados().then(() => { if (!digitando()) render(); }).catch(() => null), 1500);
    }
  } catch (e) {
    if (!(e instanceof api.ErroRede)) toast(e.message, { erro: true });
  } finally { atualizarBadgeFila(); }
}

/** Grava (fila) e mostra na tela na hora, antes da planilha confirmar. */
function gravar(acao, dados, resumo) {
  api.enfileirar(acao, dados, resumo);
  render();
  sincronizar();
}

/* ============================== navegação ============================== */

const VIEWS = {
  inicio: { titulo: 'Início', render: viewInicio },
  treinar: { titulo: 'Treinar', render: viewTreinar },
  historico: { titulo: 'Histórico', render: viewHistorico },
  progresso: { titulo: 'Progresso', render: viewProgresso },
  fichas: { titulo: 'Fichas', render: viewFichas },
  config: { titulo: 'Configurações', render: viewConfig },
};

function irPara(v) {
  if (!VIEWS[v]) v = 'inicio';
  if (v !== estado.view) { estado.sessaoAberta = null; estado.fichaEdit = null; }
  estado.view = v;
  if (location.hash !== '#' + v) history.replaceState(null, '', '#' + v);
  render();
  window.scrollTo({ top: 0 });
}

function render() {
  if (!api.conectado() && estado.view !== 'config') estado.view = 'config';
  $$('[data-view]').forEach((b) => {
    const on = b.dataset.view === estado.view;
    b.classList.toggle('ativo', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  $('#titulo').textContent = estado.view === 'treinar' && estado.sessao ? estado.sessao.treino : VIEWS[estado.view].titulo;
  const c = $('#conteudo');
  const y = window.scrollY;
  c.innerHTML = '';
  VIEWS[estado.view].render(c);
  window.scrollTo({ top: y });
  desenharTelaEx();
  atualizarBadgeFila();
  manterTelaLigada();
}

/* ============================== Início ============================== */

function viewInicio(c) {
  const sess = sessoes();
  const hoje = new Date();
  const meta = Number(estado.prefs.metaSemanal) || 4;
  const sems = C.semanas(sess, hoje, 12);
  const semAtual = sems[sems.length - 1];
  const seq = C.sequencia(sems, meta);
  const vols = C.volumeSemanal(series(), hoje, 2);
  const prox = C.proximoTreino(sess, ordemTreinos());
  const ult = sess[0];
  const dias = Math.round((C.deIso(hojeIso()) - (ult ? C.deIso(ult.data) : 0)) / 864e5);
  const rec = recordes().eventos.slice(0, 6);

  c.innerHTML = `
    ${estado.sessao ? `<button class="aviso aviso-btn" data-ir="treinar">🏋️ Treino <b>${esc(estado.sessao.treino)}</b> em andamento. Toque para continuar.</button>` : ''}
    ${pedidoInstalar ? '<button class="aviso aviso-btn" id="btn-instalar">📲 Toque aqui para instalar o app no celular</button>' : ''}
    <div class="card destaque-card">
      <div class="linha-entre"><div>
        <span class="muted">Próximo treino sugerido</span>
        <div class="grande">${esc(prox || 'Crie uma ficha')}</div>
        <small class="muted">${ult ? `Último: ${esc(ult.treino)} · ${dias === 0 ? 'hoje' : dias === 1 ? 'ontem' : `há ${dias} dias`}` : 'Nenhum treino registrado ainda.'}</small>
      </div>
      <button class="btn-primario" id="btn-comecar">${estado.sessao ? 'Continuar' : 'Treinar'}</button></div>
    </div>
    <div class="tiles">
      <div class="tile"><span>Esta semana</span><b>${semAtual.dias} de ${meta}</b>${medidor(semAtual.dias, meta)}</div>
      <div class="tile"><span>Sequência</span><b>${seq} ${seq === 1 ? 'semana' : 'semanas'}</b><small class="muted">com a meta batida</small></div>
      <div class="tile"><span>Volume da semana</span><b>${N(vols[1].volume / 1000)} t</b>
        <small class="muted">semana passada: ${N(vols[0].volume / 1000)} t</small></div>
      <div class="tile"><span>Treinos no total</span><b>${sess.length}</b><small class="muted">${series().length} séries</small></div>
    </div>
    <div class="grade-inicio">
      <div class="card"><h3>Últimas 12 semanas</h3><p class="muted">Dias treinados por semana (meta: ${meta})</p>${calendario(sess, hoje)}</div>
      <div class="card"><h3>Recordes recentes</h3>${rec.length ? `<ul class="lista">${rec.map((r) => `
        <li class="item" data-ex="${esc(r.exercicio)}"><div class="avatar">🏆</div><div class="item-txt"><b>${esc(r.exercicio)}</b>
        <small>${ddmm(r.data)} · ${r.tipo === 'carga' ? 'carga' : '1RM estimado'} ${kg(r.antes)} → ${kg(r.valor)}</small></div></li>`).join('')}</ul>`
        : '<p class="vazio">Os recordes aparecem aqui quando você supera uma carga.</p>'}</div>
    </div>
    <div class="card"><div class="linha-entre"><h3>Últimos treinos</h3><button class="link" data-ir="historico">Ver todos</button></div>
      ${listaSessoes(sess.slice(0, 5))}</div>`;

  ligarInstalar(c);
  $('#btn-comecar', c).onclick = () => {
    if (!estado.sessao && prox) iniciarSessao({ treino: prox });
    irPara('treinar');
  };
  ligarComuns(c);
}

function medidor(v, meta) {
  const p = meta > 0 ? Math.min(100, (v / meta) * 100) : 0;
  return `<div class="meter" role="progressbar" aria-valuenow="${Math.round(p)}" aria-valuemin="0" aria-valuemax="100"><div style="width:${p}%"></div></div>`;
}

/** Grade de 12 semanas x 7 dias; cada quadrado é um dia, cheio = treinou. */
function calendario(sess, hoje) {
  const porDia = new Map();
  sess.forEach((s) => { if (!porDia.has(s.data)) porDia.set(s.data, []); porDia.get(s.data).push(s.treino); });
  const ini = C.somarDias(C.inicioSemana(hoje), -7 * 11);
  const hj = hojeIso();
  // Uma grade só (7 linhas): os rótulos dos dias ficam sempre alinhados com os quadrados.
  let html = '<div class="cal" role="img" aria-label="Dias treinados nas últimas 12 semanas">';
  html += ['S', 'T', 'Q', 'Q', 'S', 'S', 'D'].map((d) => `<span class="cal-rot">${d}</span>`).join('');
  for (let w = 0; w < 12; w++) {
    for (let d = 0; d < 7; d++) {
      const dia = C.iso(C.somarDias(ini, w * 7 + d));
      const t = porDia.get(dia);
      const fut = dia > hj;
      html += `<span class="cal-dia${t ? ' on' : ''}${fut ? ' fut' : ''}${dia === hj ? ' hoje' : ''}" title="${ddmm(dia)}${t ? ': ' + esc(t.join(', ')) : ''}"></span>`;
    }
  }
  return html + '</div>';
}

function listaSessoes(lista) {
  if (!lista.length) return '<p class="vazio">Nenhum treino ainda.</p>';
  return `<ul class="lista">${lista.map((s) => `
    <li class="item" data-sessao="${esc(s.chave)}">
      <div class="avatar">${esc(s.treino.slice(0, 2))}</div>
      <div class="item-txt"><b>${esc(s.treino)}</b><small>${dataLonga(s.data)} · ${s.exercicios.length} exercícios · ${s.nSeries} séries${s.series.some((x) => x.pendente) ? ' · enviando' : ''}</small></div>
      <div class="item-valor">${N(s.volume / 1000)} t</div>
    </li>`).join('')}</ul>`;
}

/** Cliques comuns: data-ir (navegar), data-sessao (abrir no histórico), data-ex (abrir progresso). */
function ligarComuns(c) {
  $$('[data-ir]', c).forEach((b) => { b.onclick = () => irPara(b.dataset.ir); });
  $$('[data-sessao]', c).forEach((b) => {
    b.onclick = () => {
      if (estado.view !== 'historico') irPara('historico');
      estado.sessaoAberta = b.dataset.sessao;
      render(); window.scrollTo({ top: 0 });
    };
  });
  $$('[data-ex]', c).forEach((b) => { b.onclick = () => { estado.progAba = 'exercicio'; estado.progEx = b.dataset.ex; irPara('progresso'); }; });
}

/* ============================== Treinar ============================== */

function iniciarSessao({ treino, data = hojeIso(), local = localPadrao(), aluno = alunoPadrao() }) {
  estado.sessao = { treino, data, local, aluno, inicio: Date.now(), extras: [] };
  estado.rascunho = {};
  salvarSessao();
}

function seriesDaSessao() {
  const s = estado.sessao;
  if (!s) return [];
  return series().filter((x) => x.data === s.data && x.treino === s.treino && (x.aluno || '') === (s.aluno || ''));
}

function viewTreinar(c) {
  if (!estado.sessao) return viewEscolherTreino(c);
  const s = estado.sessao;
  const feitas = seriesDaSessao();
  const todos = [...fichaDe(s.treino)];
  for (const x of [...(s.extras || []), ...feitas.map((f) => f.exercicio)]) if (!todos.includes(x)) todos.push(x);
  const nomes = todos.filter((n) => !C.ehCardio(n));
  const cardiosDaFicha = [...fichaDe(s.treino), ...(s.extras || [])].filter((n) => C.ehCardio(n));
  const forca = feitas.filter((f) => !C.ehCardio(f.exercicio));
  const vol = forca.reduce((a, x) => a + C.volume(x), 0);
  const exFeitos = new Set(forca.map((f) => f.exercicio)).size;

  c.innerHTML = `
    <div class="card sessao-topo">
      <div class="linha-entre">
        <div><b>${dataLonga(s.data)}</b>${s.data !== hojeIso() ? ' <span class="tag">outro dia</span>' : ''}<br>
          <small class="muted">${esc(s.local || 'Sem local')}${cadastro().alunos.length > 1 ? ' · ' + esc(s.aluno) : ''}</small><br><small class="muted" id="cronometro">${textoCronometro()}</small></div>
        <button class="btn" id="btn-sessao-cfg">Editar</button>
      </div>
      <div class="sessao-nums"><span><b>${exFeitos}/${nomes.length}</b> exercícios</span><span><b>${forca.length}</b> séries</span><span><b>${N(vol, 0)}</b> kg de volume</span></div>
      ${medidor(exFeitos, nomes.length)}
    </div>
    <p class="secao">Exercícios</p>
    <div id="exercicios" class="lista-ex"></div>
    <button class="btn largo" id="btn-add-ex">+ Adicionar exercício</button>
    <p class="secao">Cardio</p>
    <div id="cardio"></div>
    <div class="acoes fim-treino"><button class="btn-primario largo" id="btn-finalizar">Finalizar treino</button></div>`;

  const host = $('#exercicios', c);
  nomes.forEach((nome) => host.appendChild(cartaoExercicio(nome, feitas.filter((f) => f.exercicio === nome))));
  $('#cardio', c).appendChild(cartaoCardio(cardiosDaFicha, feitas.filter((f) => C.ehCardio(f.exercicio))));

  $('#btn-add-ex', c).onclick = () => escolherExercicio((nome, naFicha) => {
    s.extras = [...(s.extras || []), nome];
    salvarSessao();
    if (C.ehCardio(nome)) estado.cardioSel = nome; else estado.exAberto = nome;
    if (naFicha) gravar('salvarFicha', { treino: s.treino, exercicios: [...fichaDe(s.treino), nome] }, `Ficha ${s.treino}`);
    else render();
  });
  $('#btn-finalizar', c).onclick = finalizarSessao;
  $('#btn-sessao-cfg', c).onclick = editarSessao;
}

/** Abre a tela de um exercício (por cima do treino, como o descanso). */
function abrirExercicio(nome) {
  estado.exAberto = nome;
  estado.telaRolagem = 0;
  desenharTelaEx();
}
function fecharExercicio() {
  estado.exAberto = null;
  desenharTelaEx();
  render();
}

/*
 * Tempo do treino separado do cardio: musculação vai do início até a última série
 * de força (ou até agora, se ainda não teve cardio); cardio é o tempo informado.
 * Total = musculação + cardio.
 */
function temposSessao(s = estado.sessao, feitas = seriesDaSessao()) {
  const cardio = Math.round(feitas.filter((f) => C.ehCardio(f.exercicio)).reduce((a, f) => a + (Number(f.peso) || 0), 0));
  const temForca = feitas.some((f) => !C.ehCardio(f.exercicio));
  const corrido = (Date.now() - s.inicio) / 60000;
  let musc;
  if (!cardio) musc = corrido;
  else if (!temForca) musc = 0;
  else if (s.ultimaForca) musc = (s.ultimaForca - s.inicio) / 60000;
  else musc = corrido - cardio;
  musc = Math.max(0, Math.floor(musc));
  return { musc, cardio, total: musc + cardio };
}
function textoCronometro() {
  const t = temposSessao();
  return t.cardio ? `Musculação ${duracaoTexto(t.musc)} · Cardio ${duracaoTexto(t.cardio)}` : `⏱ ${duracaoTexto(t.musc)}`;
}

/** Linha da lista de exercícios: só o nome e quantas séries já foram. Toque abre a tela. */
function cartaoExercicio(nome, feitas) {
  const ult = C.ultimaVez(series(), nome, estado.sessao.data);
  const alvo = ult ? ult.series.length : 3;
  const concluido = feitas.length >= alvo;
  const el = document.createElement('section');
  el.className = 'card ex' + (concluido ? ' concluido' : '');
  el.dataset.nome = nome;
  const status = concluido ? `✓ ${feitas.length} ${feitas.length === 1 ? 'série' : 'séries'}` : feitas.length ? `${feitas.length} de ${alvo} séries` : `${alvo} séries`;
  el.innerHTML = `<button type="button" class="ex-cab"><span class="ex-nome">${esc(nome)}</span><span class="ex-status">${status}</span><span class="chev" aria-hidden="true">›</span></button>`;
  $('.ex-cab', el).onclick = () => abrirExercicio(nome);
  return el;
}

/** Sessões anteriores do exercício, mais recente primeiro: [{data, series}] */
function historicoEx(nome, antesDe, max = 8) {
  const porDia = new Map();
  series().forEach((x) => {
    if (x.exercicio !== nome || x.data >= antesDe) return;
    if (!porDia.has(x.data)) porDia.set(x.data, []);
    porDia.get(x.data).push(x);
  });
  return [...porDia.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1)).slice(0, max)
    .map(([data, ss]) => ({ data, series: ss.sort((a, b) => a.serie - b.serie) }));
}

/*
 * Tela de um exercício: o que fazer hoje (sugestão e lançamento da série), a última
 * vez por série e o histórico das sessões anteriores. Fica por cima do treino.
 */
function desenharTelaEx() {
  const t = $('#tela-ex');
  const s = estado.sessao;
  const nome = estado.exAberto;
  if (!nome || !s || estado.view !== 'treinar') {
    if (!t.hidden) { t.hidden = true; t.innerHTML = ''; document.body.classList.remove('com-tela'); }
    return;
  }
  const painelAntes = $('.tela-painel', t);
  if (painelAntes && painelAntes.dataset.nome === nome) estado.telaRolagem = painelAntes.scrollTop;

  const feitas = seriesDaSessao().filter((f) => f.exercicio === nome).sort((a, b) => a.serie - b.serie);
  const recorde = recordes().porEx[nome];
  const ult = C.ultimaVez(series(), nome, s.data);
  const hist = historicoEx(nome, s.data);
  const alvo = ult ? ult.series.length : 3;
  const sug = C.sugestao(ult, { repsAlvo: Number(estado.prefs.repsAlvo) || 12, passo: Number(estado.prefs.passo) || 2.5 });
  const prox = (feitas[feitas.length - 1]?.serie || 0) + 1;
  const pre = C.preencher(ult, prox);
  if (!ult && feitas.length) Object.assign(pre, { reps: feitas[feitas.length - 1].reps, peso: feitas[feitas.length - 1].peso });
  const rasc = estado.rascunho[nome] || {};
  const reps = rasc.reps ?? pre.reps, peso = rasc.peso ?? pre.peso;
  const antes = ult?.series.find((x) => x.serie === prox);
  const status = feitas.length >= alvo ? `✓ ${feitas.length} ${feitas.length === 1 ? 'série feita' : 'séries feitas'}` : `${feitas.length} de ${alvo} séries`;

  t.innerHTML = `<div class="tela-painel" role="dialog" aria-modal="true" aria-labelledby="tela-tit" data-nome="${esc(nome)}">
    <div class="tela-topo">
      <div><h2 id="tela-tit">${esc(nome)}</h2><p class="muted">${status}${recorde?.carga ? ` · 🏆 recorde ${kg(recorde.carga)}` : ''}</p></div>
      <button class="fechar" data-fechar-ex aria-label="Fechar">✕</button>
    </div>

    <p class="tela-secao">Hoje</p>
    ${sug ? `<p class="sugestao">↑ ${esc(sug.texto)}</p>` : ''}
    <div class="series">
      ${feitas.map((f) => `
        <button class="serie feita${f.pendente ? ' pendente' : ''}${f.erro ? ' com-erro' : ''}" data-id="${esc(f.id)}">
          <span class="serie-n">${f.serie}</span>
          <span>${fmtSerie(f)} ${comparar(f, ult?.series.find((x) => x.serie === f.serie))}</span>
          <span class="serie-ok">${f.erro ? '⚠️' : f.pendente ? '⏳' : '✓'}</span>
        </button>`).join('')}
      <form class="serie nova">
        <span class="serie-n">${prox}</span>
        <label><input name="reps" type="number" inputmode="numeric" min="0" step="1" value="${esc(reps)}" placeholder="reps" aria-label="Repetições"><small>reps</small></label>
        <label><input name="peso" type="number" inputmode="decimal" min="0" step="any" value="${esc(peso)}" placeholder="kg" aria-label="Peso em kg"><small>kg</small></label>
        <button class="btn-ok" aria-label="Salvar série ${prox}">✓</button>
      </form>
      ${antes ? `<p class="antes">Na última vez, ${prox}ª série: <b>${fmtSerie(antes)}</b></p>` : ''}
    </div>

    <p class="tela-secao">Último treino</p>
    ${ult ? `<div class="ultima-box"><div class="ultima-tit">${dataLonga(ult.data)} · ${ult.series.length} ${ult.series.length === 1 ? 'série' : 'séries'}</div>
      <div class="ultima-grade">${ult.series.map((x) => `<span${x.serie === prox ? ' class="agora"' : ''}><small>${x.serie}ª série</small>${fmtSerie(x)}</span>`).join('')}</div></div>`
      : '<p class="ultima">Primeira vez neste exercício.</p>'}

    ${hist.length > 1 ? `<p class="tela-secao">Histórico</p>
      <ul class="hist-ex">${hist.slice(1).map((h) => `<li><span class="hist-data">${ddmm(h.data)}</span>
        <span class="hist-series">${h.series.map((x) => `${N(x.reps)}×${N(x.peso)}`).join(' · ')} <small>kg</small></span></li>`).join('')}</ul>` : ''}

    <button type="button" class="btn largo" data-prog>Ver gráfico de evolução</button>
  </div>`;

  const painel = $('.tela-painel', t);
  const form = $('form', t);
  form.oninput = () => { estado.rascunho[nome] = { reps: form.reps.value, peso: form.peso.value }; };
  form.onsubmit = (e) => {
    e.preventDefault();
    const r = Number(form.reps.value), p = Number(String(form.peso.value).replace(',', '.'));
    if (!(r > 0)) { form.reps.focus(); return toast('Informe as repetições.', { erro: true }); }
    if (duploToque(nome, r, p)) return;
    $('.btn-ok', form).disabled = true;
    const dados = { id: api.novoId(), data: s.data, aluno: s.aluno, local: s.local, treino: s.treino, exercicio: nome, serie: prox, reps: r, peso: p || 0 };
    delete estado.rascunho[nome];
    s.ultimaForca = Date.now();
    salvarSessao();
    const bateu = recorde && p > recorde.carga;
    gravar('addSerie', dados, `${nome} ${r}×${p}`);
    if (bateu) toast(`🏆 Novo recorde em ${nome}: ${kg(p)}!`, { tempo: 5000 });
    escolherDescanso(nome, prox + 1 > alvo ? '' : `${nome}: ${prox + 1}ª série`);
  };
  $$('.serie.feita', t).forEach((b) => { b.onclick = () => editarSerie(series().find((x) => x.id === b.dataset.id)); });
  $('[data-fechar-ex]', t).onclick = fecharExercicio;
  $('[data-prog]', t).onclick = () => { estado.exAberto = null; estado.progAba = 'exercicio'; estado.progEx = nome; irPara('progresso'); };
  t.onclick = (e) => { if (e.target === t) fecharExercicio(); };
  const novo = t.hidden;
  t.hidden = false;
  document.body.classList.add('com-tela');
  painel.scrollTop = estado.telaRolagem || 0;
  if (novo) $('.fechar', t).focus({ preventScroll: true });
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && estado.exAberto && !$('#tela-ex').hidden && !$('#dialogo').open && $('#descanso').hidden) fecharExercicio();
});

/**
 * Evita série duplicada por toque duplo: a mesma carga e reps no mesmo exercício
 * em menos de 3 s é ignorada (a API também recusa a mesma série com outro ID).
 */
let ultimoEnvio = { chave: '', t: 0 };
function duploToque(nome, a, b) {
  const chave = `${nome}|${a}|${b}`, agora = Date.now();
  const repetido = ultimoEnvio.chave === chave && agora - ultimoEnvio.t < 3000;
  ultimoEnvio = { chave, t: agora };
  return repetido;
}

/* ---------------------------- cardio ---------------------------- */

const CARDIO_PADRAO = ['Esteira', 'Bicicleta (spinning)', 'Bicicleta ergométrica'];
const fmtCardio = (x) => {
  const v = C.kmh(x.reps, x.peso);
  return `${N(x.peso)} min${x.reps > 0 ? ` · ${N(x.reps, 2)} km` : ''}${v ? ` · ${N(v)} km/h` : ''}`;
};

/** Cartão de cardio no fim do treino: qual aparelho, minutos e distância. */
function cartaoCardio(daFicha, feitas) {
  const s = estado.sessao;
  const catalogo = cadastro().exercicios.filter((x) => C.ehCardio(x));
  const tipos = [...new Set([...daFicha, ...CARDIO_PADRAO, ...catalogo])];
  const sel = tipos.includes(estado.cardioSel) ? estado.cardioSel : (daFicha[0] || tipos[0]);
  estado.cardioSel = sel;
  const ult = C.historicoCardio(series().filter((x) => x.data < s.data), sel).at(-1);
  const rasc = estado.rascunho['cardio:' + sel] || {};
  const el = document.createElement('section');
  el.className = 'card cardio';
  el.innerHTML = `
    ${daFicha.length ? `<p class="muted">Na ficha: <b>${daFicha.map(esc).join(', ')}</b></p>` : ''}
    ${feitas.length ? `<div class="series">${feitas.map((f) => `
      <button class="serie feita${f.pendente ? ' pendente' : ''}${f.erro ? ' com-erro' : ''}" data-id="${esc(f.id)}">
        <span class="serie-n">🏃</span><span><b>${esc(f.exercicio)}</b> · ${fmtCardio(f)}</span>
        <span class="serie-ok">${f.erro ? '⚠️' : f.pendente ? '⏳' : '✓'}</span></button>`).join('')}</div>` : ''}
    <div class="chips" role="radiogroup" aria-label="Aparelho de cardio">
      ${tipos.map((t) => `<button type="button" class="chip${t === sel ? ' ativo' : ''}" data-cardio="${esc(t)}" role="radio" aria-checked="${t === sel}">${esc(t)}</button>`).join('')}
      <button type="button" class="chip" data-outro>+ Outro</button>
    </div>
    <p class="ultima">${ult ? `Última vez (${ddmm(ult.data)}): <b>${fmtCardio({ peso: ult.min, reps: ult.km })}</b>` : `Primeira vez em ${esc(sel)}.`}</p>
    <form class="cardio-form">
      <label><span>Tempo</span><input name="min" type="number" inputmode="decimal" min="0" step="any" value="${esc(rasc.min ?? ult?.min ?? '')}" placeholder="0" aria-label="Minutos"><small>min</small></label>
      <label><span>Distância</span><input name="km" type="number" inputmode="decimal" min="0" step="any" value="${esc(rasc.km ?? (ult?.km || ''))}" placeholder="0" aria-label="Distância em km"><small>km</small></label>
      <button class="btn-primario">Salvar cardio</button>
    </form>`;

  $$('[data-cardio]', el).forEach((b) => { b.onclick = () => { estado.cardioSel = b.dataset.cardio; render(); }; });
  $('[data-outro]', el).onclick = () => escolherExercicio((nome) => {
    s.extras = [...new Set([...(s.extras || []), nome])];
    salvarSessao();
    estado.cardioSel = nome;
    render();
  }, { mostrarFicha: false, titulo: 'Outro cardio' });
  const form = $('form', el);
  form.oninput = () => { estado.rascunho['cardio:' + sel] = { min: form.min.value, km: form.km.value }; };
  form.onsubmit = (e) => {
    e.preventDefault();
    const min = Number(String(form.min.value).replace(',', '.')), km = Number(String(form.km.value).replace(',', '.')) || 0;
    if (!(min > 0)) { form.min.focus(); return toast('Informe o tempo em minutos.', { erro: true }); }
    if (duploToque(sel, min, km)) return;
    const n = feitas.filter((f) => f.exercicio === sel).reduce((m, f) => Math.max(m, f.serie), 0) + 1;
    delete estado.rascunho['cardio:' + sel];
    gravar('addSerie', { id: api.novoId(), data: s.data, aluno: s.aluno, local: s.local, treino: s.treino, exercicio: sel, serie: n, reps: km, peso: min }, `${sel} ${min} min`);
    toast(`${sel}: ${fmtCardio({ peso: min, reps: km })} salvo.`);
  };
  $$('.serie.feita', el).forEach((b) => { b.onclick = () => editarSerie(series().find((x) => x.id === b.dataset.id)); });
  return el;
}

const fmtSerie = (x, cardio = C.ehCardio(x.exercicio)) => (cardio ? fmtCardio(x) : `${N(x.reps)} reps × ${kg(x.peso)}`);

/** Diferença para a mesma série da última vez: carga primeiro, depois reps. */
function comparar(at, ant) {
  if (!ant) return '';
  const dp = (at.peso || 0) - (ant.peso || 0), dr = (at.reps || 0) - (ant.reps || 0);
  const tag = (v, txt) => `<small class="dif ${v > 0 ? 'pos' : 'neg'}">${v > 0 ? '▲ +' : '▼ −'}${txt}</small>`;
  if (dp) return tag(dp, `${N(Math.abs(dp))} kg`);
  if (dr) return tag(dr, `${Math.abs(dr)} ${Math.abs(dr) === 1 ? 'rep' : 'reps'}`);
  return '<small class="dif muted">= igual</small>';
}

function viewEscolherTreino(c) {
  const ordem = ordemTreinos();
  const sess = sessoes();
  const prox = C.proximoTreino(sess, ordem);
  const cad = cadastro();
  const hoje = sess.filter((s) => s.data === hojeIso());
  c.innerHTML = `
    ${hoje.length ? `<div class="card"><h3>Treinos de hoje</h3>${hoje.map((s) => `<button class="btn largo mt-p" data-continuar="${esc(s.chave)}">Continuar ${esc(s.treino)} (${s.nSeries} séries)</button>`).join('')}</div>` : ''}
    <form class="card folha-inline" id="form-comecar">
      <h3>Qual treino hoje?</h3>
      <div class="chips grandes">${ordem.map((t) => `<button type="button" class="chip${t === prox ? ' ativo' : ''}" data-treino="${esc(t)}">${esc(t)}${t === prox ? ' <small>sugerido</small>' : ''}</button>`).join('') || '<p class="vazio">Crie uma ficha em Fichas para começar.</p>'}</div>
      <div class="duas">
        <label>Data<input type="date" name="data" value="${hojeIso()}" max="${hojeIso()}"></label>
        <label>Local<select name="local">${opcoes(locais(), localPadrao())}</select></label>
      </div>
      ${cad.alunos.length > 1 ? `<label>Aluno<select name="aluno">${opcoes(cad.alunos, alunoPadrao())}</select></label>` : ''}
      <button class="btn-primario largo" ${ordem.length ? '' : 'disabled'}>Começar treino</button>
    </form>
    <div class="card"><h3>Fichas</h3>${ordem.map((t) => `<p class="ficha-resumo"><b>${esc(t)}</b><br><small class="muted">${fichaDe(t).map(esc).join(' · ')}</small></p>`).join('')}</div>`;

  let escolhido = prox;
  $$('[data-treino]', c).forEach((b) => {
    b.onclick = () => { escolhido = b.dataset.treino; $$('[data-treino]', c).forEach((x) => x.classList.toggle('ativo', x === b)); };
  });
  $('#form-comecar', c).onsubmit = (e) => {
    e.preventDefault();
    const f = e.target;
    if (!escolhido) return;
    iniciarSessao({ treino: escolhido, data: f.data.value || hojeIso(), local: f.local.value, aluno: f.aluno?.value || alunoPadrao() });
    if (f.local.value && f.local.value !== estado.prefs.local) { estado.prefs.local = f.local.value; salvarPrefs(); }
    render();
  };
  $$('[data-continuar]', c).forEach((b) => {
    b.onclick = () => { const s = sess.find((x) => x.chave === b.dataset.continuar); continuarSessao(s); };
  });
}

function continuarSessao(s) {
  estado.sessao = { treino: s.treino, data: s.data, local: s.local, aluno: s.aluno, inicio: Date.now(), extras: [] };
  salvarSessao();
  irPara('treinar');
}

const opcoes = (lista, sel) => lista.map((x) => `<option${x === sel ? ' selected' : ''}>${esc(x)}</option>`).join('') || '<option value="">—</option>';

function editarSessao() {
  const s = estado.sessao, cad = cadastro();
  const feitas = seriesDaSessao();
  abrirDialogo(`${topoDialogo('Treino em andamento')}
    <form id="f">
      <label>Treino<select name="treino">${opcoes([...new Set([...ordemTreinos(), s.treino])], s.treino)}</select></label>
      <div class="duas"><label>Data<input type="date" name="data" value="${s.data}"></label>
      <label>Local<select name="local">${opcoes([...new Set([s.local, ...locais()])], s.local)}</select></label></div>
      ${feitas.length ? `<p class="dica">As ${feitas.length} séries já salvas também mudam de treino/data/local.</p>` : ''}
      <div class="acoes folha-acoes"><button type="button" class="btn perigo" id="descartar">Descartar treino</button><button class="btn-primario">Salvar</button></div>
    </form>`, (d) => {
    $('#f', d).onsubmit = (e) => {
      e.preventDefault();
      const f = e.target;
      const novo = { treino: f.treino.value, data: f.data.value, local: f.local.value };
      if (feitas.length && (novo.treino !== s.treino || novo.data !== s.data || novo.local !== s.local)) {
        feitas.forEach((x) => api.enfileirar('editarSerie', { ...x, ...novo, pendente: undefined, erro: undefined }, `Editar ${x.exercicio}`));
      }
      Object.assign(s, novo);
      salvarSessao();
      d.close();
      render(); sincronizar();
    };
    $('#descartar', d).onclick = () => {
      if (feitas.length && !confirm(`Apagar as ${feitas.length} séries deste treino da planilha?`)) return;
      feitas.forEach((x) => api.enfileirar('apagarSerie', { id: x.id }, `Apagar ${x.exercicio}`));
      estado.sessao = null; salvarSessao(); pararDescanso();
      d.close(); render(); sincronizar();
    };
  });
}

function finalizarSessao() {
  const s = estado.sessao;
  const feitas = seriesDaSessao();
  const forca = feitas.filter((f) => !C.ehCardio(f.exercicio));
  const vol = forca.reduce((a, x) => a + C.volume(x), 0);
  const tempos = temposSessao(s, feitas);
  const novos = recordes().eventos.filter((e) => e.data === s.data && feitas.some((f) => f.exercicio === e.exercicio) && e.tipo === 'carga');
  abrirDialogo(`${topoDialogo('Finalizar treino?')}
    <div class="tiles">
      ${tempos.cardio ? `<div class="tile"><span>Tempo total</span><b>${duracaoTexto(tempos.total)}</b></div>
      <div class="tile"><span>Musculação</span><b>${duracaoTexto(tempos.musc)}</b><small class="muted">sem o cardio</small></div>
      <div class="tile"><span>Cardio</span><b>${duracaoTexto(tempos.cardio)}</b></div>`
      : `<div class="tile"><span>Duração</span><b>${duracaoTexto(tempos.musc)}</b></div>`}
      <div class="tile"><span>Séries</span><b>${forca.length}</b></div>
      <div class="tile"><span>Exercícios</span><b>${new Set(forca.map((f) => f.exercicio)).size}</b></div>
      <div class="tile"><span>Volume</span><b>${N(vol, 0)} kg</b></div>
    </div>
    ${novos.length ? `<h3>🏆 Recordes de hoje</h3><ul class="lista">${novos.map((r) => `<li class="item"><div class="item-txt"><b>${esc(r.exercicio)}</b><small>${kg(r.antes)} → ${kg(r.valor)}</small></div></li>`).join('')}</ul>` : ''}
    ${!feitas.length ? '<p class="aviso">Nenhuma série registrada neste treino.</p>' : ''}
    ${feitas.length ? '<p class="dica">Ao finalizar, o relatório para o GymRats aparece para baixar ou compartilhar.</p>' : ''}
    <div class="acoes folha-acoes"><button class="btn" data-fechar>Voltar ao treino</button><button class="btn-primario" id="ok">Finalizar treino</button></div>`, (d) => {
    const encerrar = () => {
      if (feitas.length) guardarDuracao(`${s.data}|${s.treino}|${s.aluno || ''}`, tempos);
      estado.sessao = null; estado.rascunho = {}; estado.exAberto = null; salvarSessao(); pararDescanso();
    };
    $('#ok', d).onclick = () => {
      const chave = `${s.data}|${s.treino}|${s.aluno || ''}`;
      encerrar(); d.close(); irPara('inicio');
      if (feitas.length) abrirRelatorio(chave, 'Treino concluído 💪');
    };
  });
}

/** Diálogo para escolher um exercício do catálogo (ou criar um novo). */
function escolherExercicio(aoEscolher, { mostrarFicha = true, titulo = 'Adicionar exercício' } = {}) {
  const cad = cadastro();
  const uso = new Map();
  series().forEach((s) => uso.set(s.exercicio, (uso.get(s.exercicio) || 0) + 1));
  const todos = [...new Set([...cad.exercicios, ...uso.keys()])].sort((a, b) => (uso.get(b) || 0) - (uso.get(a) || 0) || a.localeCompare(b));
  abrirDialogo(`${topoDialogo(titulo)}
    <div class="filtro"><input id="busca" type="search" placeholder="Buscar ou digitar um novo" autocomplete="off"></div>
    ${mostrarFicha ? '<label class="check-txt"><input type="checkbox" id="na-ficha"> Incluir na ficha deste treino</label>' : ''}
    <ul class="lista lista-rolavel" id="lista"></ul>`, (d) => {
    const busca = $('#busca', d), lista = $('#lista', d);
    const norm = (t) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    const desenhar = () => {
      const q = norm(busca.value.trim());
      const achados = todos.filter((x) => norm(x).includes(q));
      const exato = achados.some((x) => norm(x) === q);
      lista.innerHTML = (q && !exato ? `<li class="item" data-novo><div class="avatar">＋</div><div class="item-txt"><b>Criar "${esc(busca.value.trim())}"</b><small>Novo exercício no cadastro</small></div></li>` : '') +
        achados.map((x) => `<li class="item" data-nome="${esc(x)}"><div class="item-txt"><b>${esc(x)}</b><small>${uso.get(x) ? `${uso.get(x)} séries registradas` : 'nunca feito'}</small></div></li>`).join('');
      $$('[data-nome]', lista).forEach((li) => { li.onclick = () => { d.close(); aoEscolher(li.dataset.nome, $('#na-ficha', d)?.checked); }; });
      const novo = $('[data-novo]', lista);
      if (novo) novo.onclick = () => {
        const nome = busca.value.trim();
        api.enfileirar('addCadastro', { tipo: 'exercicio', nome }, `Exercício ${nome}`);
        d.close(); aoEscolher(nome, $('#na-ficha', d)?.checked);
      };
    };
    busca.oninput = desenhar;
    desenhar();
    setTimeout(() => busca.focus(), 50);
  });
}

/** Editar ou apagar uma série (do treino atual ou do histórico). */
function editarSerie(s) {
  if (!s) return;
  const cardio = C.ehCardio(s.exercicio);
  const cad = cadastro();
  abrirDialogo(`${topoDialogo(s.exercicio)}
    <form id="f">
      <div class="duas">
        <label>Série nº<input name="serie" type="number" inputmode="numeric" min="1" value="${s.serie}"></label>
        <label>Data<input name="data" type="date" value="${s.data}"></label>
      </div>
      <div class="duas">
        <label>${cardio ? 'Distância (km)' : 'Repetições'}<input name="reps" type="number" inputmode="${cardio ? 'decimal' : 'numeric'}" min="0" step="any" value="${s.reps}"></label>
        <label>${cardio ? 'Tempo (min)' : 'Peso (kg)'}<input name="peso" type="number" inputmode="decimal" min="0" step="any" value="${s.peso}"></label>
      </div>
      <label>Exercício<select name="exercicio">${opcoes([...new Set([s.exercicio, ...cad.exercicios])], s.exercicio)}</select></label>
      <label>Observação<input name="obs" value="${esc(s.obs || '')}" placeholder="opcional"></label>
      ${s.erro ? `<p class="aviso">A planilha recusou: ${esc(s.erro)}</p>` : ''}
      <div class="acoes folha-acoes"><button type="button" class="btn perigo" id="apagar">Apagar</button><button class="btn-primario">Salvar</button></div>
    </form>`, (d) => {
    $('#f', d).onsubmit = (e) => {
      e.preventDefault();
      const f = e.target;
      const dados = { id: s.id, data: f.data.value, aluno: s.aluno, local: s.local, treino: s.treino, exercicio: f.exercicio.value,
        serie: Number(f.serie.value) || 1, reps: Number(String(f.reps.value).replace(',', '.')) || 0, peso: Number(String(f.peso.value).replace(',', '.')) || 0, obs: f.obs.value.trim() };
      api.fila().filter((x) => x.erro && x.dados?.id === s.id).forEach((x) => api.tentarDeNovo(x.id));
      d.close();
      gravar('editarSerie', dados, `Editar ${s.exercicio}`);
    };
    $('#apagar', d).onclick = () => {
      d.close();
      gravar('apagarSerie', { id: s.id }, `Apagar ${s.exercicio}`);
      toast('Série apagada.');
    };
  });
}

/* ---------------------------- relatório ---------------------------- */

const K_DURACAO = api.chave('treino_duracoes');
/** Guarda {total, musc, cardio} em minutos (versões antigas guardavam só um número). */
function guardarDuracao(chave, tempos) {
  const d = lerJSON(K_DURACAO, {});
  d[chave] = tempos;
  const ks = Object.keys(d);
  if (ks.length > 200) ks.slice(0, ks.length - 200).forEach((k) => delete d[k]);
  localStorage.setItem(K_DURACAO, JSON.stringify(d));
}
function duracoesRelatorio(t) {
  if (t == null) return { duracao: '' };
  if (typeof t === 'number') return { duracao: duracaoTexto(t) };
  return t.cardio
    ? { duracao: duracaoTexto(t.musc), duracaoCardio: duracaoTexto(t.cardio), duracaoTotal: duracaoTexto(t.total) }
    : { duracao: duracaoTexto(t.musc) };
}
function duracaoTexto(min) {
  if (min == null) return '';
  return min >= 60 ? `${Math.floor(min / 60)}h${String(min % 60).padStart(2, '0')}` : `${min} min`;
}

/** Monta e mostra o relatório de uma sessão (imagem + texto) para compartilhar. */
async function abrirRelatorio(chave, titulo = 'Relatório do treino') {
  const s = sessoes().find((x) => x.chave === chave);
  if (!s) return toast('Treino não encontrado.', { erro: true });
  const prs = new Set(recordes().eventos.filter((e) => e.data === s.data && e.tipo === 'carga').map((e) => e.exercicio));
  const r = {
    treino: s.treino, dataTxt: dataLonga(s.data), local: s.local,
    ...duracoesRelatorio(lerJSON(K_DURACAO, {})[chave]),
    nSeries: s.nSeries, volume: s.volume,
    exercicios: s.exercicios.map((e) => ({ nome: e.nome, cardio: C.ehCardio(e.nome), recorde: prs.has(e.nome), series: e.series })),
  };
  const cv = Rel.imagem(r);
  const blob = await Rel.blobDe(cv);
  const arquivo = new File([blob], `treino-${s.data}.png`, { type: 'image/png' });
  const url = URL.createObjectURL(blob);
  const txt = Rel.texto(r);
  const podeCompartilhar = navigator.canShare?.({ files: [arquivo] });
  abrirDialogo(`${topoDialogo(titulo)}
    <img class="rel-img" src="${url}" alt="Relatório do treino ${esc(s.treino)}">
    <div class="acoes">
      ${podeCompartilhar ? '<button class="btn-primario" id="r-share">Compartilhar imagem</button>' : ''}
      <a class="btn" id="r-baixar" href="${url}" download="treino-${s.data}.png">Baixar imagem</a>
      <button class="btn" id="r-texto">Copiar texto</button>
    </div>
    <p class="dica">No GymRats: toque em <b>Compartilhar imagem</b> e escolha o GymRats, ou baixe a imagem e anexe no check-in. O texto vai junto como legenda.</p>`, (d) => {
    const sh = $('#r-share', d);
    if (sh) sh.onclick = async () => {
      try { await navigator.share({ files: [arquivo], text: txt }); } catch (e) { if (e.name !== 'AbortError') toast('Não deu para compartilhar. Use Baixar imagem.', { erro: true }); }
    };
    $('#r-texto', d).onclick = async () => {
      try { await navigator.clipboard.writeText(txt); toast('Texto copiado.'); } catch { prompt('Copie o texto:', txt); }
    };
    d.addEventListener('close', () => URL.revokeObjectURL(url), { once: true });
  });
}

/* ---------------------------- descanso ---------------------------- */

let tick = null;
const TEMPOS_DESCANSO = [90, 120, 150, 180];
const K_DESCANSO_EX = api.chave('treino_descanso_ex');
const mmss = (t) => `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;

/**
 * Depois de cada série: painel no centro da tela com os tempos de descanso. O tempo
 * só começa quando você escolhe um; o último tempo usado no exercício fica destacado.
 * Contando, o painel mostra o tempo grande e pode ser minimizado numa cápsula.
 */
function escolherDescanso(nome, proximo) {
  pararDescanso();
  const sug = lerJSON(K_DESCANSO_EX, {})[nome] || Number(estado.prefs.descanso) || 90;
  const b = $('#descanso');
  b.className = 'descanso central';
  b.dataset.modo = 'escolher';
  b.innerHTML = `<div class="desc-painel" role="dialog" aria-modal="false" aria-labelledby="desc-tit">
      <p class="desc-tit" id="desc-tit">Tempo de descanso</p>
      ${proximo ? `<p class="desc-prox">Próxima: ${esc(proximo)}</p>` : '<p class="desc-prox">Exercício concluído</p>'}
      <div class="desc-tempos">${TEMPOS_DESCANSO.map((t) => `<button data-t="${t}" class="${t === sug ? 'sug' : ''}">${mmss(t)}</button>`).join('')}</div>
      <button class="desc-sem" data-x>Sem descanso</button>
    </div>`;
  $$('[data-t]', b).forEach((x) => {
    x.onclick = () => {
      const t = Number(x.dataset.t);
      const m = lerJSON(K_DESCANSO_EX, {}); m[nome] = t; localStorage.setItem(K_DESCANSO_EX, JSON.stringify(m));
      iniciarDescanso(t, proximo);
    };
  });
  $('[data-x]', b).onclick = () => pararDescanso();
  b.onclick = (e) => { if (e.target === b) pararDescanso(); };
  b.hidden = false;
  document.body.classList.add('com-descanso');
}

function iniciarDescanso(seg, proximo = '') {
  seg = seg ?? (Number(estado.prefs.descanso) || 90);
  if (seg <= 0) return;
  estado.descansoFim = Date.now() + seg * 1000;
  estado.descansoTotal = seg;
  estado.descansoProximo = proximo;
  estado.descansoMin = false;
  pedirPermissaoAviso();
  agendarAviso();
  desenharDescanso();
  clearInterval(tick);
  tick = setInterval(desenharDescanso, 250);
}
function pararDescanso(cancelarAviso = true) {
  estado.descansoFim = 0; clearInterval(tick);
  const b = $('#descanso');
  b.hidden = true; b.dataset.modo = ''; b.onclick = null;
  document.body.classList.remove('com-descanso');
  if (cancelarAviso) mensagemSW({ tipo: 'cancelar-descanso' });
}

/*
 * Aviso com o app em segundo plano: quem conta o tempo é o service worker, que
 * mostra uma notificação do sistema (vibra e aparece por cima de outro app).
 * Com o app na tela, o próprio app apita e vibra.
 */
function mensagemSW(msg) {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.ready.then((r) => r.active?.postMessage(msg)).catch(() => null);
}
function agendarAviso() {
  if (!estado.descansoFim) return;
  mensagemSW({ tipo: 'descanso', fim: estado.descansoFim, texto: estado.descansoProximo ? `Próxima: ${estado.descansoProximo}` : 'Hora da próxima série' });
}
function statusAviso() {
  if (!('Notification' in window)) return 'Este navegador não mostra notificações.';
  return { granted: '✅ Notificações liberadas.', denied: '⛔ Notificações bloqueadas para este app.', default: 'O app vai pedir permissão no primeiro descanso.' }[Notification.permission];
}
function pedirPermissaoAviso() {
  if (!('Notification' in window) || Notification.permission !== 'default') return;
  Notification.requestPermission().then((p) => {
    if (p !== 'granted') toast('Sem permissão de notificação, o fim do descanso só avisa com o app aberto.', { tempo: 6000 });
  }).catch(() => null);
}
function desenharDescanso() {
  const b = $('#descanso');
  const resta = Math.ceil((estado.descansoFim - Date.now()) / 1000);
  if (resta <= 0) { pararDescanso(false); if (document.visibilityState === 'visible') avisarFimDescanso(); return; }
  const modo = estado.descansoMin ? 'mini' : 'contar';
  const ajustar = (d) => { estado.descansoFim += d * 1000; estado.descansoTotal = Math.max(estado.descansoTotal + d, 1); agendarAviso(); desenharDescanso(); };
  if (b.dataset.modo !== modo) {
    b.dataset.modo = modo;
    if (modo === 'mini') {
      b.className = 'descanso mini';
      b.innerHTML = `<button class="desc-abrir" aria-label="Abrir o descanso"><span>Descanso</span><b class="desc-t"></b></button>
        <button data-d="15" aria-label="Mais 15 segundos">+15</button><button data-d="x">Pular</button>`;
      b.onclick = null;
      $('.desc-abrir', b).onclick = () => { estado.descansoMin = false; desenharDescanso(); };
    } else {
      b.className = 'descanso central';
      b.innerHTML = `<div class="desc-painel" role="timer" aria-live="off" aria-labelledby="desc-tit">
          <p class="desc-tit" id="desc-tit">Descansando</p>
          <div class="desc-anel"><svg viewBox="0 0 120 120" aria-hidden="true"><circle class="trilha" cx="60" cy="60" r="54"/><circle class="prog" cx="60" cy="60" r="54" pathLength="100"/></svg><b class="desc-t"></b></div>
          ${estado.descansoProximo ? `<p class="desc-prox">Próxima: ${esc(estado.descansoProximo)}</p>` : ''}
          <div class="desc-acoes"><button data-d="-15" aria-label="Menos 15 segundos">−15 s</button><button data-d="15" aria-label="Mais 15 segundos">+15 s</button></div>
          <div class="desc-acoes"><button data-min>Minimizar</button><button data-d="x" class="prim">Pular</button></div>
        </div>`;
      $('[data-min]', b).onclick = () => { estado.descansoMin = true; desenharDescanso(); };
      b.onclick = (e) => { if (e.target === b) { estado.descansoMin = true; desenharDescanso(); } };
    }
    $$('[data-d]', b).forEach((x) => { x.onclick = () => (x.dataset.d === 'x' ? pararDescanso() : ajustar(Number(x.dataset.d))); });
    b.hidden = false;
    document.body.classList.add('com-descanso');
  }
  $('.desc-t', b).textContent = mmss(resta);
  const prog = $('.prog', b);
  if (prog) prog.style.strokeDashoffset = String(100 - Math.min(100, (resta / (estado.descansoTotal || resta)) * 100));
  const cron = $('#cronometro');
  if (cron && estado.sessao) cron.textContent = textoCronometro();
}
function avisarFimDescanso() {
  navigator.vibrate?.([250, 120, 250]);
  try {
    const ac = new (window.AudioContext || window.webkitAudioContext)();
    [0, 0.25].forEach((t) => {
      const o = ac.createOscillator(), g = ac.createGain();
      o.frequency.value = 880; o.connect(g); g.connect(ac.destination);
      g.gain.setValueAtTime(0.25, ac.currentTime + t); g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + t + 0.2);
      o.start(ac.currentTime + t); o.stop(ac.currentTime + t + 0.2);
    });
  } catch { /* sem áudio */ }
  toast('Descanso acabou. Próxima série!');
}

/* Tela ligada enquanto o treino está aberto (o celular não apaga entre as séries). */
let wakeLock = null;
async function manterTelaLigada() {
  const quer = estado.view === 'treinar' && !!estado.sessao && document.visibilityState === 'visible';
  try {
    if (quer && !wakeLock && 'wakeLock' in navigator) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!quer && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { wakeLock = null; }
}

/* ============================== Histórico ============================== */

function viewHistorico(c) {
  if (estado.sessaoAberta) return viewSessao(c);
  const todas = sessoes();
  const treinos = [...new Set(todas.map((s) => s.treino))];
  const lista = estado.histFiltro ? todas.filter((s) => s.treino === estado.histFiltro) : todas;
  const porMes = new Map();
  lista.forEach((s) => { const k = s.data.slice(0, 7); if (!porMes.has(k)) porMes.set(k, []); porMes.get(k).push(s); });
  c.innerHTML = `
    <div class="abas">${['', ...treinos].map((t) => `<button class="${t === estado.histFiltro ? 'ativo' : ''}" data-f="${esc(t)}">${esc(t || 'Todos')} <small>${t ? todas.filter((s) => s.treino === t).length : todas.length}</small></button>`).join('')}</div>
    ${[...porMes].map(([k, ss]) => `<div class="card"><h3 class="cap">${MESES[Number(k.slice(5)) - 1]} ${k.slice(0, 4)} <small class="muted">· ${ss.length} treinos</small></h3>${listaSessoes(ss)}</div>`).join('') || '<p class="vazio">Nenhum treino registrado.</p>'}`;
  $$('[data-f]', c).forEach((b) => { b.onclick = () => { estado.histFiltro = b.dataset.f; render(); }; });
  ligarComuns(c);
}

function viewSessao(c) {
  const s = sessoes().find((x) => x.chave === estado.sessaoAberta);
  if (!s) { estado.sessaoAberta = null; return viewHistorico(c); }
  const rec = recordes().eventos.filter((e) => e.data === s.data && e.tipo === 'carga');
  c.innerHTML = `
    <button class="link voltar" id="voltar">‹ Histórico</button>
    <div class="card">
      <h3>${esc(s.treino)} · ${dataLonga(s.data)}</h3>
      <p class="muted">${esc(s.local)} · ${s.exercicios.length} exercícios · ${s.nSeries} séries · ${N(s.volume, 0)} kg de volume</p>
      <div class="acoes"><button class="btn" id="relatorio">📸 Relatório</button><button class="btn" id="continuar">Adicionar séries</button><button class="btn perigo" id="apagar">Apagar treino</button></div>
    </div>
    ${s.exercicios.map((ex) => `
      <div class="card">
        <div class="linha-entre"><h3>${esc(ex.nome)}</h3>${rec.some((r) => r.exercicio === ex.nome) ? '<span class="tag">🏆 recorde</span>' : ''}</div>
        <div class="series">${ex.series.map((f) => `
          <button class="serie feita${f.pendente ? ' pendente' : ''}" data-id="${esc(f.id)}"><span class="serie-n">${f.serie}</span>
          <span>${C.ehCardio(ex.nome) ? fmtCardio(f) : `${N(f.reps)} reps × ${kg(f.peso)}`}${f.obs ? ` <small class="muted">· ${esc(f.obs)}</small>` : ''}</span><span class="serie-ok">✎</span></button>`).join('')}</div>
        <button class="link mt-p" data-ex="${esc(ex.nome)}">Ver progresso ›</button>
      </div>`).join('')}`;
  $('#voltar', c).onclick = () => { estado.sessaoAberta = null; render(); };
  $('#continuar', c).onclick = () => continuarSessao(s);
  $('#relatorio', c).onclick = () => abrirRelatorio(s.chave);
  $('#apagar', c).onclick = () => {
    if (!confirm(`Apagar as ${s.nSeries} séries deste treino da planilha?`)) return;
    s.series.forEach((x) => api.enfileirar('apagarSerie', { id: x.id }, `Apagar ${x.exercicio}`));
    estado.sessaoAberta = null;
    render(); sincronizar();
  };
  $$('.serie.feita', c).forEach((b) => { b.onclick = () => editarSerie(series().find((x) => x.id === b.dataset.id)); });
  ligarComuns(c);
}

/* ============================== Progresso ============================== */

function viewProgresso(c) {
  c.innerHTML = `<div class="seg"><button data-aba="geral">Geral</button><button data-aba="exercicio">Por exercício</button></div><div id="prog"></div>`;
  $$('[data-aba]', c).forEach((b) => {
    b.classList.toggle('ativo', b.dataset.aba === estado.progAba);
    b.onclick = () => { estado.progAba = b.dataset.aba; render(); };
  });
  const host = $('#prog', c);
  if (estado.progAba === 'exercicio') progressoExercicio(host); else progressoGeral(host);
}

function progressoGeral(c) {
  const ss = series(), sess = sessoes(), hoje = new Date();
  const meta = Number(estado.prefs.metaSemanal) || 4;
  const sems = C.semanas(sess, hoje, 12);
  const vols = C.volumeSemanal(ss, hoje, 12);
  const mes = hojeIso().slice(0, 7);
  const doMes = sess.filter((s) => s.data.startsWith(mes));
  const media = sems.reduce((a, s) => a + s.dias, 0) / sems.length;
  const desde = C.iso(C.somarDias(hoje, -90));
  const porTreino = new Map();
  sess.filter((s) => s.data >= desde).forEach((s) => porTreino.set(s.treino, (porTreino.get(s.treino) || 0) + 1));
  const porEx = new Map();
  ss.filter((s) => s.data >= desde && !C.ehCardio(s.exercicio)).forEach((s) => porEx.set(s.exercicio, (porEx.get(s.exercicio) || 0) + 1));

  c.innerHTML = `
    <div class="tiles">
      <div class="tile"><span>Treinos em ${MESES[hoje.getMonth()]}</span><b>${doMes.length}</b></div>
      <div class="tile"><span>Séries em ${MESES[hoje.getMonth()]}</span><b>${doMes.reduce((a, s) => a + s.nSeries, 0)}</b></div>
      <div class="tile"><span>Média por semana</span><b>${N(media)} dias</b><small class="muted">últimas 12 semanas</small></div>
      <div class="tile"><span>Exercícios diferentes</span><b>${new Set(ss.map((s) => s.exercicio)).size}</b></div>
    </div>
    <div class="grade-inicio">
      <div class="card"><h3>Dias treinados por semana</h3><p class="muted">Meta: ${meta} por semana</p><div id="g-dias"></div></div>
      <div class="card"><h3>Volume por semana</h3><p class="muted">Soma de reps × kg (sem cardio)</p><div id="g-vol"></div></div>
    </div>
    <div class="grade-inicio">
      <div class="card"><h3>Treinos por tipo</h3><p class="muted">Últimos 90 dias</p><div id="g-tipo"></div></div>
      <div class="card"><h3>Exercícios mais feitos</h3><p class="muted">Séries nos últimos 90 dias · toque para ver</p><div id="g-ex"></div></div>
    </div>`;
  const rot = sems.map((s) => ddmm(s.inicio));
  colunas($('#g-dias', c), { rotulos: rot, valores: sems.map((s) => s.dias), destaque: sems.length - 1, formato: (v) => `${v} ${v === 1 ? 'dia' : 'dias'}`, escala: { topo: 7, passo: 1 } });
  colunas($('#g-vol', c), { rotulos: rot, valores: vols.map((v) => v.volume), destaque: vols.length - 1, unidade: 'kg' });
  barrasHorizontais($('#g-tipo', c), { itens: [...porTreino].map(([rotulo, valor]) => ({ rotulo: esc(rotulo), valor })), formato: (v) => `${v} treinos`, vazio: 'Nenhum treino nos últimos 90 dias.' });
  barrasHorizontais($('#g-ex', c), {
    itens: [...porEx].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([rotulo, valor]) => ({ rotulo: esc(rotulo), valor, nome: rotulo })),
    formato: (v) => `${v} séries`, vazio: 'Nenhuma série nos últimos 90 dias.',
    onClick: (it) => { estado.progEx = it.nome; estado.progAba = 'exercicio'; render(); },
  });
}

function progressoExercicio(c) {
  const ss = series();
  const uso = new Map();
  ss.forEach((s) => uso.set(s.exercicio, (uso.get(s.exercicio) || 0) + 1));
  const nomes = [...uso.keys()].sort((a, b) => a.localeCompare(b));
  if (!nomes.length) { c.innerHTML = '<p class="vazio">Registre um treino para ver o progresso.</p>'; return; }
  if (!uso.has(estado.progEx)) estado.progEx = [...uso].sort((a, b) => b[1] - a[1])[0][0];
  const nome = estado.progEx;
  const cardio = C.ehCardio(nome);
  if (cardio) return progressoCardio(c, nomes, uso, nome);
  const h = C.historicoExercicio(ss, nome);
  const rec = recordes().porEx[nome];
  const ult = h[h.length - 1];
  const primeiro = h[0];
  const ganho = primeiro && ult && primeiro.cargaMax ? ((ult.cargaMax - primeiro.cargaMax) / primeiro.cargaMax) * 100 : null;

  c.innerHTML = `
    <label class="seletor-ex"><span class="rotulo">Exercício</span>
      <select id="sel-ex">${nomes.map((n) => `<option${n === nome ? ' selected' : ''} value="${esc(n)}">${esc(n)} (${uso.get(n)})</option>`).join('')}</select></label>
    <div class="tiles">
      ${cardio ? `
        <div class="tile"><span>Maior tempo</span><b>${N(Math.max(...h.map((d) => d.cargaMax)))} min</b></div>
        <div class="tile"><span>Sessões</span><b>${h.length}</b></div>` : `
        <div class="tile"><span>Recorde de carga</span><b>${kg(rec?.carga)}</b></div>
        <div class="tile"><span>1RM estimado</span><b>${kg(rec?.rm1)}</b><small class="muted">fórmula de Epley</small></div>
        <div class="tile"><span>Sessões</span><b>${h.length}</b><small class="muted">desde ${ddmm(primeiro.data)}/${primeiro.data.slice(2, 4)}</small></div>
        <div class="tile"><span>Evolução da carga</span><b class="${ganho > 0 ? 'pos' : ganho < 0 ? 'neg' : ''}">${ganho == null ? '—' : `${ganho >= 0 ? '+' : ''}${N(ganho, 0)}%`}</b><small class="muted">1ª x última sessão</small></div>`}
    </div>
    <div class="card"><h3>${cardio ? 'Tempo por sessão' : 'Carga ao longo do tempo'}</h3><div id="g-carga"></div></div>
    ${cardio ? '' : '<div class="card"><h3>Volume por sessão</h3><p class="muted">Soma de reps × kg</p><div id="g-vol"></div></div>'}
    <div class="grade-inicio">
      <div class="card"><h3>Sessões</h3>
        <table><thead><tr><th>Data</th><th>Séries</th><th>Máx.</th></tr></thead><tbody>
        ${[...h].reverse().slice(0, 30).map((d) => `<tr><td>${ddmm(d.data)}/${d.data.slice(2, 4)}</td><td>${d.series.map((x) => cardio ? N(x.peso) : `${N(x.reps)}×${N(x.peso)}`).join(' · ')}</td><td>${N(d.cargaMax)}</td></tr>`).join('')}
        </tbody></table></div>
      ${cardio ? '' : `<div class="card"><h3>Média por nº da série</h3><p class="muted">Mesma conta da tabela do Dashboard</p>
        <table><thead><tr><th>Série</th><th>Vezes</th><th>Reps</th><th>Peso</th></tr></thead><tbody>
        ${C.mediaPorSerie(ss.filter((s) => s.exercicio === nome)).map((m) => `<tr><td>${m.serie}ª</td><td>${m.n}</td><td>${N(m.reps)}</td><td>${kg(m.peso)}</td></tr>`).join('')}
        </tbody></table></div>`}
    </div>`;
  $('#sel-ex', c).onchange = (e) => { estado.progEx = e.target.value; render(); };
  const rot = h.map((d) => ddmm(d.data));
  if (cardio) {
    linhas($('#g-carga', c), { rotulos: rot, series: [{ nome: 'Minutos', cor: 'var(--s1)', valores: h.map((d) => d.cargaMax) }], unidade: 'min' });
  } else {
    linhas($('#g-carga', c), {
      rotulos: rot, unidade: 'kg',
      series: [{ nome: 'Carga máxima', cor: 'var(--s1)', valores: h.map((d) => d.cargaMax) },
        { nome: '1RM estimado', cor: 'var(--s2)', valores: h.map((d) => Math.round(d.rm1 * 10) / 10) }],
    });
    colunas($('#g-vol', c), { rotulos: rot, valores: h.map((d) => d.volume), unidade: 'kg' });
  }
}

/** Progresso de um cardio: distância, velocidade média e tempo por sessão (um gráfico por medida). */
function progressoCardio(c, nomes, uso, nome) {
  const h = C.historicoCardio(series(), nome);
  const comKm = h.filter((d) => d.km > 0);
  const melhorKm = comKm.length ? Math.max(...comKm.map((d) => d.km)) : null;
  const vel = h.filter((d) => d.kmh);
  const melhorVel = vel.length ? Math.max(...vel.map((d) => d.kmh)) : null;
  const totalMin = h.reduce((a, d) => a + d.min, 0);
  c.innerHTML = `
    <label class="seletor-ex"><span class="rotulo">Exercício</span>
      <select id="sel-ex">${nomes.map((n) => `<option${n === nome ? ' selected' : ''} value="${esc(n)}">${esc(n)} (${uso.get(n)})</option>`).join('')}</select></label>
    <div class="tiles">
      <div class="tile"><span>Maior distância</span><b>${melhorKm == null ? '—' : `${N(melhorKm, 2)} km`}</b></div>
      <div class="tile"><span>Melhor velocidade</span><b>${melhorVel == null ? '—' : `${N(melhorVel)} km/h`}</b><small>média da sessão</small></div>
      <div class="tile"><span>Sessões</span><b>${h.length}</b></div>
      <div class="tile"><span>Tempo total</span><b>${duracaoTexto(Math.round(totalMin))}</b></div>
    </div>
    ${comKm.length ? '<div class="card"><h3>Distância por sessão</h3><div id="g-km"></div></div>' : ''}
    ${vel.length ? '<div class="card"><h3>Velocidade média</h3><p class="muted">km/h = distância ÷ tempo</p><div id="g-vel"></div></div>' : ''}
    <div class="card"><h3>Tempo por sessão</h3><div id="g-min"></div></div>
    ${!comKm.length ? '<p class="dica">Informe a distância no cardio para ver a evolução de distância e velocidade.</p>' : ''}
    <div class="card"><h3>Sessões</h3>
      <table><thead><tr><th>Data</th><th>Tempo</th><th>Distância</th><th>km/h</th></tr></thead><tbody>
      ${[...h].reverse().slice(0, 30).map((d) => `<tr><td>${ddmm(d.data)}/${d.data.slice(2, 4)}</td><td>${N(d.min)} min</td><td>${d.km ? `${N(d.km, 2)} km` : '—'}</td><td>${d.kmh ? N(d.kmh) : '—'}</td></tr>`).join('')}
      </tbody></table></div>`;
  $('#sel-ex', c).onchange = (e) => { estado.progEx = e.target.value; render(); };
  if (comKm.length) linhas($('#g-km', c), { rotulos: comKm.map((d) => ddmm(d.data)), series: [{ nome: 'Distância', cor: 'var(--s1)', valores: comKm.map((d) => Math.round(d.km * 100) / 100) }], unidade: 'km' });
  if (vel.length) linhas($('#g-vel', c), { rotulos: vel.map((d) => ddmm(d.data)), series: [{ nome: 'Velocidade', cor: 'var(--s1)', valores: vel.map((d) => Math.round(d.kmh * 10) / 10) }], unidade: 'km/h' });
  colunas($('#g-min', c), { rotulos: h.map((d) => ddmm(d.data)), valores: h.map((d) => d.min), unidade: 'min' });
}

/* ============================== Fichas ============================== */

function viewFichas(c) {
  if (estado.fichaEdit) return viewEditarFicha(c);
  const cad = cadastro();
  const ordem = ordemTreinos();
  const uso = new Map();
  series().forEach((s) => uso.set(s.exercicio, (uso.get(s.exercicio) || 0) + 1));
  c.innerHTML = `
    <div class="acoes topo-acoes"><button class="btn-primario" id="nova">+ Nova ficha</button></div>
    <div class="grade-fichas">${ordem.map((t, i) => `
      <div class="card">
        <div class="linha-entre"><h3>${i + 1}. ${esc(t)}</h3><button class="btn" data-editar="${esc(t)}">Editar</button></div>
        <ol class="ficha">${fichaDe(t).map((x) => `<li>${esc(x)}</li>`).join('')}</ol>
        <button class="btn largo mt-p" data-treinar="${esc(t)}">Treinar ${esc(t)}</button>
      </div>`).join('')}</div>
    <p class="dica">A ordem das fichas é a ordem da rotação: o app sugere o treino seguinte ao último que você fez.</p>
    <div class="grade-inicio mt">
      <div class="card"><div class="linha-entre"><h3>Exercícios cadastrados <small class="muted">${cad.exercicios.length}</small></h3><button class="btn" id="add-ex">+ Novo</button></div>
        <ul class="lista lista-rolavel">${cad.exercicios.map((x) => `<li class="item" data-ex="${esc(x)}"><div class="item-txt"><b>${esc(x)}</b><small>${uso.get(x) ? `${uso.get(x)} séries` : 'nunca feito'}</small></div></li>`).join('')}</ul></div>
      <div class="card"><div class="linha-entre"><h3>Locais</h3><button class="btn" id="add-local">+ Novo</button></div>
        <ul class="lista">${cad.locais.map((x) => `<li class="item"><div class="item-txt"><b>${esc(x)}</b></div></li>`).join('')}</ul>
        <div class="linha-entre mt"><h3>Alunos</h3><button class="btn" id="add-aluno">+ Novo</button></div>
        <ul class="lista">${cad.alunos.map((x) => `<li class="item"><div class="item-txt"><b>${esc(x)}</b></div></li>`).join('')}</ul></div>
    </div>`;
  $('#nova', c).onclick = () => { estado.fichaEdit = { treino: '', exercicios: [], nova: true }; render(); };
  $$('[data-editar]', c).forEach((b) => { b.onclick = () => { estado.fichaEdit = { treino: b.dataset.editar, exercicios: [...fichaDe(b.dataset.editar)], nova: false }; render(); }; });
  $$('[data-treinar]', c).forEach((b) => {
    b.onclick = () => {
      if (estado.sessao && !confirm(`Há um treino ${estado.sessao.treino} em andamento. Trocar por ${b.dataset.treinar}?`)) return;
      iniciarSessao({ treino: b.dataset.treinar }); irPara('treinar');
    };
  });
  const novoNome = (tipo, rotulo) => () => {
    const nome = prompt(rotulo)?.trim();
    if (nome) gravar('addCadastro', { tipo, nome }, `${rotulo} ${nome}`);
  };
  $('#add-ex', c).onclick = novoNome('exercicio', 'Nome do exercício');
  $('#add-local', c).onclick = novoNome('local', 'Nome do local');
  $('#add-aluno', c).onclick = novoNome('aluno', 'Nome do aluno');
  ligarComuns(c);
}

function viewEditarFicha(c) {
  const f = estado.fichaEdit;
  c.innerHTML = `
    <button class="link voltar" id="voltar">‹ Fichas</button>
    <div class="card">
      ${f.nova ? '<label class="form-l">Nome do treino<input id="nome" placeholder="Ex.: Push, Upper, A" value="' + esc(f.treino) + '"></label>' : `<h3>${esc(f.treino)}</h3>`}
      <p class="muted">Ordem em que você faz os exercícios.</p>
      <ul class="lista">${f.exercicios.map((x, i) => `
        <li class="item"><span class="avatar">${i + 1}</span><div class="item-txt"><b>${esc(x)}</b></div>
          <button class="icone peq" data-mover="${i}" data-d="-1" aria-label="Subir" ${i === 0 ? 'disabled' : ''}>↑</button>
          <button class="icone peq" data-mover="${i}" data-d="1" aria-label="Descer" ${i === f.exercicios.length - 1 ? 'disabled' : ''}>↓</button>
          <button class="icone peq" data-tirar="${i}" aria-label="Tirar da ficha">✕</button></li>`).join('') || '<p class="vazio">Nenhum exercício ainda.</p>'}</ul>
      <button class="btn largo mt-p" id="add">+ Adicionar exercício</button>
      <div class="acoes folha-acoes">${f.nova ? '' : '<button class="btn perigo" id="apagar">Apagar ficha</button>'}<button class="btn-primario" id="salvar">Salvar ficha</button></div>
    </div>`;
  const nomeIn = $('#nome', c);
  if (nomeIn) nomeIn.oninput = () => { f.treino = nomeIn.value; };
  $('#voltar', c).onclick = () => { estado.fichaEdit = null; render(); };
  $$('[data-mover]', c).forEach((b) => {
    b.onclick = () => { const i = +b.dataset.mover, j = i + +b.dataset.d; [f.exercicios[i], f.exercicios[j]] = [f.exercicios[j], f.exercicios[i]]; render(); };
  });
  $$('[data-tirar]', c).forEach((b) => { b.onclick = () => { f.exercicios.splice(+b.dataset.tirar, 1); render(); }; });
  $('#add', c).onclick = () => escolherExercicio((nome) => { if (!f.exercicios.includes(nome)) f.exercicios.push(nome); render(); }, { mostrarFicha: false });
  $('#salvar', c).onclick = () => {
    const treino = f.treino.trim();
    if (!treino) return toast('Dê um nome ao treino.', { erro: true });
    if (f.nova && ordemTreinos().some((t) => t.toLowerCase() === treino.toLowerCase())) return toast('Já existe uma ficha com esse nome.', { erro: true });
    estado.fichaEdit = null;
    gravar('salvarFicha', { treino, exercicios: f.exercicios }, `Ficha ${treino}`);
    toast('Ficha salva.');
  };
  const ap = $('#apagar', c);
  if (ap) ap.onclick = () => {
    if (!confirm(`Apagar a ficha ${f.treino}? O histórico dos treinos continua na planilha.`)) return;
    estado.fichaEdit = null;
    gravar('apagarFicha', { treino: f.treino }, `Apagar ficha ${f.treino}`);
  };
}

/* ============================== instalar ============================== */

let pedidoInstalar = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); pedidoInstalar = e; if (estado.view === 'config' || estado.view === 'inicio') render(); });
window.addEventListener('appinstalled', () => { pedidoInstalar = null; toast('App instalado!'); render(); });

function instalado() { return matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; }

/** Card com o jeito de instalar no aparelho atual (vazio se já está instalado). */
function cardInstalar() {
  if (instalado()) return '';
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const dentroDeApp = /FBAN|FBAV|Instagram|WhatsApp|Line\/|; wv\)/i.test(ua);
  let corpo;
  if (pedidoInstalar) {
    corpo = '<p class="muted">Instale para abrir em tela cheia, pelo ícone, e funcionar sem internet.</p><button class="btn-primario largo" id="btn-instalar">📲 Instalar app</button>';
  } else if (dentroDeApp) {
    corpo = '<p class="muted">Você abriu o link dentro de outro app (WhatsApp, Instagram...), que não instala. Toque em <b>⋮</b> e escolha <b>Abrir no Chrome</b> (ou no Safari, no iPhone). Lá aparece a opção de instalar.</p>';
  } else if (ios) {
    corpo = '<p class="muted">No iPhone, abra este endereço no <b>Safari</b>, toque em <b>Compartilhar</b> (o quadrado com a seta) e depois em <b>Adicionar à Tela de Início</b>.</p>'
      + (api.conectado() ? '<p class="muted">O app instalado começa desconectado (o iPhone separa os dados do Safari). Antes de instalar, toque em <b>Copiar link de acesso</b>; depois abra o app pelo ícone e toque em <b>Colar link de acesso</b>.</p><button type="button" class="btn" data-copiar-acesso>🔗 Copiar link de acesso</button>' : '');
  } else {
    corpo = '<p class="muted">No Chrome, toque em <b>⋮</b> e depois em <b>Instalar app</b> ou <b>Adicionar à tela inicial</b>. Se não aparecer, navegue um pouco no app e tente de novo: o Chrome só libera a opção depois de alguns segundos de uso.</p>';
  }
  return `<div class="card"><h3>Instalar no celular</h3>${corpo}</div>`;
}

function ligarInstalar(c) {
  const b = $('#btn-instalar', c);
  if (b) b.onclick = async () => {
    const p = pedidoInstalar;
    pedidoInstalar = null;
    try {
      await p.prompt();
      const { outcome } = await p.userChoice;
      toast(outcome === 'accepted'
        ? 'Instalando… o ícone "Treino" aparece na tela inicial em alguns segundos.'
        : 'Instalação cancelada. Dá para instalar depois pelo menu ⋮ > Instalar app.', { tempo: 7000 });
    } catch (e) {
      toast('O Chrome não abriu a instalação. Use o menu ⋮ > Instalar app.', { erro: true, tempo: 7000 });
    }
    render();
  };
}

/* ============================== perfis ============================== */

function cardPerfis() {
  const { lista, ativo } = api.perfis();
  return `<div class="card"><div class="linha-entre"><h3>Planilhas</h3><button class="btn" id="perfil-novo">+ Adicionar</button></div>
    <p class="muted">Cada planilha é de uma pessoa. Troque para ver ou montar o treino de outra pessoa.</p>
    <ul class="lista">${lista.map((x) => `<li class="item">
      <div class="avatar">${x.id === ativo ? '✓' : esc((x.nome || '?').slice(0, 2))}</div>
      <div class="item-txt"><b>${esc(x.nome || 'Sem nome')}</b><small>${x.id === ativo ? 'em uso' : x.url ? 'conectada' : 'sem conexão'}</small></div>
      ${x.id === ativo ? '' : `<button class="btn" data-perfil-usar="${x.id}">Usar</button>`}
      ${lista.length > 1 ? `<button class="btn perigo" data-perfil-tirar="${x.id}" aria-label="Remover ${esc(x.nome)}">✕</button>` : ''}
    </li>`).join('')}</ul></div>`;
}

function trocarPerfil(id, view = 'inicio') {
  api.ativarPerfil(id);
  // Recarrega: estado, fila e cache são lidos de novo, agora do perfil escolhido.
  location.replace(location.pathname + '#' + view);
  location.reload();
}

function ligarPerfis(c) {
  $('#perfil-novo', c).onclick = () => {
    const nome = prompt('Nome da planilha (ex.: o nome da pessoa):')?.trim();
    if (!nome) return;
    trocarPerfil(api.novoPerfil({ nome }), 'config');
  };
  $$('[data-perfil-usar]', c).forEach((b) => { b.onclick = () => trocarPerfil(b.dataset.perfilUsar); });
  $$('[data-perfil-tirar]', c).forEach((b) => {
    b.onclick = () => {
      const x = api.perfis().lista.find((p) => p.id === b.dataset.perfilTirar);
      if (!confirm(`Tirar "${x.nome}" deste aparelho? A planilha não é apagada, só a conexão (e envios pendentes dela).`)) return;
      const eraAtivo = api.perfis().ativo === x.id;
      api.removerPerfil(x.id);
      if (eraAtivo) trocarPerfil(api.perfis().ativo, 'config'); else render();
    };
  });
}

/* ============================== Configurações ============================== */

function viewConfig(c) {
  const cx = api.conexao(), p = estado.prefs, cad = cadastro();
  const f = api.fila();
  c.innerHTML = `
    ${!api.conectado() ? `<div class="card form acesso">
      <h3>Recebeu um link de acesso?</h3>
      <p class="muted">Copie o link (no WhatsApp: segure a mensagem e toque em <b>Copiar</b>) e depois toque no botão.</p>
      <button type="button" class="btn-primario largo" id="colar-acesso">📋 Colar link de acesso</button>
      <label>Ou cole aqui<input id="link-acesso" placeholder="https://natan-machado.github.io/treino/#config?..." autocomplete="off"></label>
    </div>` : ''}
    <form class="card form" id="f-prefs">
      <h3>Preferências do usuário</h3>
      <span class="rotulo">Tamanho do texto</span>
      <div class="seg" role="radiogroup" aria-label="Tamanho do texto">${Object.entries(FONTES).map(([id, f]) => `<button type="button" class="${(p.fonte || 'm') === id ? 'ativo' : ''}" data-fonte="${id}" role="radio" aria-checked="${(p.fonte || 'm') === id}" style="font-size:${Math.round(15 * f.e)}px">${f.nome}</button>`).join('')}</div>
      <div class="duas">
        <label>Aluno<select name="aluno">${opcoes(cad.alunos, alunoPadrao())}</select></label>
        <label>Local padrão<select name="local">${opcoes(locais(), localPadrao())}</select></label>
      </div>
      <div class="duas">
        <label>Meta de dias por semana<input name="metaSemanal" type="number" min="1" max="7" value="${p.metaSemanal}"></label>
        <label>Descanso entre séries (s)<input name="descanso" type="number" min="0" step="15" value="${p.descanso}"></label>
      </div>
      <div class="duas">
        <label>Reps para subir a carga<input name="repsAlvo" type="number" min="1" value="${p.repsAlvo}"></label>
        <label>Quanto subir (kg)<input name="passo" type="number" min="0.5" step="0.5" value="${p.passo}"></label>
      </div>
      <p class="dica">Quando você bate as reps em todas as séries, o app sugere subir a carga na próxima vez.</p>
      <div class="acoes"><button class="btn-primario">Salvar</button></div>
    </form>
    <div class="card">
      <h3>Cor do app</h3>
      <div class="cores" role="radiogroup" aria-label="Cor do app">
        ${Object.entries(CORES).map(([id, k]) => `<button type="button" class="cor${p.cor === id ? ' ativa' : ''}" data-cor="${id}" role="radio" aria-checked="${p.cor === id}" style="--c:${k.c}">
          <span class="bolinha"></span>${k.nome}</button>`).join('')}
      </div>
      <p class="dica">Vale para esta planilha neste aparelho.</p>
    </div>
    <div class="card">
      <h3>Aviso do fim do descanso</h3>
      <p class="muted" id="aviso-status">${statusAviso()}</p>
      <button class="btn" id="testar-aviso">Testar aviso (5 s)</button>
      <p class="dica">Toque em testar e saia do app (vá para outro app ou bloqueie a tela): em 5 segundos chega a notificação.</p>
    </div>
    ${cardInstalar()}
    ${cardPerfis()}
    <div class="card">
      <h3>Envios pendentes</h3>
      ${f.length ? `<ul class="lista">${f.map((x) => `<li class="item"><div class="item-txt"><b>${esc(x.resumo || x.acao)}</b><small>${x.erro ? `<span class="neg">${esc(x.erro)}</span>` : 'aguardando conexão'}</small></div>
        ${x.erro ? `<button class="btn" data-de-novo="${x.id}">Tentar</button>` : ''}<button class="btn perigo" data-descartar="${x.id}">Descartar</button></li>`).join('')}</ul>` : '<p class="vazio">Tudo enviado para a planilha.</p>'}
    </div>
    <form class="card form" id="f-con">
      <h3>Conexão com a planilha</h3>
      <label>Nome (para você reconhecer)<input name="nome" value="${esc(cx.nome || '')}" placeholder="Ex.: Minha planilha, Ana" autocomplete="off"></label>
      <label>Endereço da API (termina em /exec)<input name="url" value="${esc(cx.url || '')}" placeholder="https://script.google.com/macros/s/.../exec" autocomplete="off"></label>
      <label>Token<input name="token" value="${esc(cx.token || '')}" type="password" autocomplete="off"></label>
      <div class="acoes"><button class="btn-primario">Salvar e testar</button>${api.conectado() ? '<button type="button" class="btn" data-copiar-acesso>🔗 Copiar link de acesso</button>' : ''}</div>
      ${api.conectado() ? '<p class="dica">O link de acesso abre o app já conectado nesta planilha. Mande só para a dona da planilha.</p>' : ''}
    </form>
    <p class="dica">Versão ${esc(VERSAO_APP)}${estado.dados?.lidoEm ? ` · dados lidos em ${new Date(estado.dados.lidoEm).toLocaleString('pt-BR')}` : ''}</p>`;

  ligarInstalar(c);
  ligarPerfis(c);
  ligarAcesso(c);
  $$('[data-fonte]', c).forEach((b) => {
    b.onclick = () => {
      estado.prefs.fonte = b.dataset.fonte;
      salvarPrefs();
      aplicarFonte();
      $$('[data-fonte]', c).forEach((x) => { const on = x === b; x.classList.toggle('ativo', on); x.setAttribute('aria-checked', on); });
    };
  });
  $$('[data-cor]', c).forEach((b) => {
    b.onclick = () => {
      estado.prefs.cor = b.dataset.cor;
      salvarPrefs();
      aplicarCor();
      $$('[data-cor]', c).forEach((x) => { const on = x === b; x.classList.toggle('ativa', on); x.setAttribute('aria-checked', on); });
    };
  });
  $('#testar-aviso', c).onclick = async () => {
    if (!('Notification' in window)) return toast('Este navegador não tem notificações.', { erro: true });
    if (Notification.permission === 'default') await Notification.requestPermission();
    $('#aviso-status', c).textContent = statusAviso();
    if (Notification.permission !== 'granted') return toast('Notificações bloqueadas: libere em Configurações do Android > Apps > Treino (ou Chrome) > Notificações.', { erro: true, tempo: 8000 });
    mensagemSW({ tipo: 'descanso', fim: Date.now() + 5000, texto: 'Teste: o aviso está funcionando', sempre: true });
    toast('Aviso marcado para daqui a 5 s. Pode sair do app.');
  };
  $('#f-con', c).onsubmit = async (e) => {
    e.preventDefault();
    api.salvarConexao(e.target.url.value, e.target.token.value, e.target.nome.value);
    setCarregando(true);
    try {
      await carregarDados();
      toast(`Conectado! ${estado.dados.series.length} séries carregadas.`);
      irPara('inicio');
    } catch (err) { toast(err.message, { erro: true, tempo: 6000 }); } finally { setCarregando(false); }
  };
  $('#f-prefs', c).onsubmit = (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    for (const [k, v] of fd) estado.prefs[k] = ['aluno', 'local', 'fonte', 'cor'].includes(k) ? v : Number(v);
    salvarPrefs();
    toast('Preferências salvas.');
  };
  $$('[data-descartar]', c).forEach((b) => { b.onclick = () => { if (confirm('Descartar este envio? Ele não vai para a planilha.')) { api.descartar(b.dataset.descartar); render(); } }; });
  $$('[data-de-novo]', c).forEach((b) => { b.onclick = () => { api.tentarDeNovo(b.dataset.deNovo); sincronizar(); render(); }; });
}

/* ============================== início ============================== */

async function verificarVersao() {
  if (VERSAO_APP === 'dev') return;
  try {
    const r = await fetch('version.json', { cache: 'no-store' });
    const { versao } = await r.json();
    if (versao && versao !== VERSAO_APP && sessionStorage.getItem('treino_recarregou') !== versao) {
      sessionStorage.setItem('treino_recarregou', versao);
      if (api.fila().some((x) => !x.erro)) await sincronizar(false).catch(() => null);
      location.reload();
    }
  } catch { /* offline */ }
}

/**
 * Link de configuração: #config?url=...&token=...&nome=... (o que vem depois do #
 * não vai para servidor nenhum). Se a planilha já está no aparelho, só passa a
 * usá-la; se é nova, vira um perfil novo (o perfil vazio é reaproveitado).
 * Retorna true quando vai recarregar a página.
 */
function lerLinkConfig() {
  if (!/^#config\?/.test(location.hash)) return false;
  const a = acessoDoTexto(location.hash);
  if (!a) return false;
  usarAcesso(a);
  return true;
}

/** Acha url/token/nome num link de acesso (o link inteiro ou só o trecho #config?...). */
function acessoDoTexto(texto) {
  const m = String(texto || '').match(/#config\?([^\s]+)/);
  if (!m) return null;
  const p = new URLSearchParams(m[1]);
  const url = (p.get('url') || '').trim(), token = (p.get('token') || '').trim();
  return url && token ? { url, token, nome: p.get('nome') || '' } : null;
}

/** Link que abre o app já conectado na planilha ativa (é a senha dela: só para a própria pessoa). */
function linkAcesso() {
  const cx = api.conexao();
  return `${location.origin}${location.pathname}#config?url=${encodeURIComponent(cx.url)}&token=${encodeURIComponent(cx.token)}&nome=${encodeURIComponent(cx.nome || '')}`;
}

function usarAcesso({ url, token, nome }) {
  const { lista } = api.perfis();
  const ja = lista.find((x) => x.url === url.trim());
  const atual = api.perfilAtivo();
  if (ja) {
    api.ativarPerfil(ja.id);
    if (token !== ja.token || nome) { api.salvarConexao(url, token, nome); }
  } else if (!atual.url) {
    api.salvarConexao(url, token, nome || atual.nome);
  } else {
    api.novoPerfil({ nome: nome || 'Nova planilha', url, token });
  }
  sessionStorage.setItem('treino_link_ok', '1');
  location.replace(location.pathname + '#inicio');
  location.reload();
}

function ligarAcesso(c) {
  $$('[data-copiar-acesso]', c).forEach((b) => {
    b.onclick = async () => {
      try { await navigator.clipboard.writeText(linkAcesso()); toast('Link copiado. Mande só para a pessoa: ele dá acesso à planilha.', { tempo: 6000 }); }
      catch { prompt('Copie o link de acesso:', linkAcesso()); }
    };
  });
  const usar = (texto) => {
    const a = acessoDoTexto(texto);
    if (a) usarAcesso(a); else toast('Isso não parece um link de acesso do app.', { erro: true });
  };
  const colar = $('#colar-acesso', c);
  if (colar) colar.onclick = async () => {
    try { usar(await navigator.clipboard.readText()); }
    catch { toast('Não consegui ler o que foi copiado. Cole o link no campo abaixo.', { erro: true, tempo: 6000 }); $('#link-acesso', c)?.focus(); }
  };
  const campo = $('#link-acesso', c);
  if (campo) campo.oninput = () => { if (acessoDoTexto(campo.value)) usar(campo.value); };
}

function iniciar() {
  if (lerLinkConfig()) return;
  if (sessionStorage.getItem('treino_link_ok')) { sessionStorage.removeItem('treino_link_ok'); setTimeout(() => toast(`Conectado: ${api.conexao().nome}`), 300); }
  $$('[data-view]').forEach((b) => { b.onclick = (e) => { e.preventDefault(); irPara(b.dataset.view); }; });
  $('#btn-atualizar').onclick = () => atualizarTudo();
  $('#fila-badge').onclick = () => irPara('config');
  window.addEventListener('online', () => sincronizar());
  window.addEventListener('hashchange', () => { if (!lerLinkConfig()) irPara(location.hash.slice(1)); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') { sincronizar(); verificarVersao(); if (estado.descansoFim) desenharDescanso(); }
    wakeLock = null;
    manterTelaLigada();
  });
  setInterval(() => { const cr = $('#cronometro'); if (cr && estado.sessao) cr.textContent = textoCronometro(); }, 30000);
  estado.view = VIEWS[location.hash.slice(1)] ? location.hash.slice(1) : 'inicio';
  render();
  atualizarTudo();
  verificarVersao();
  if ('serviceWorker' in navigator && VERSAO_APP !== 'dev') navigator.serviceWorker.register('sw.js').catch(() => null);
}

iniciar();
