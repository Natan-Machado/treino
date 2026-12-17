// Cálculos do app, sem DOM (testados em tests/calc.test.mjs).

/** Converte as linhas compactas da API em objetos. */
export function expandir(linhas) {
  return (linhas || []).map(([id, data, aluno, local, treino, exercicio, serie, reps, peso, obs]) =>
    ({ id, data, aluno, local, treino, exercicio, serie, reps, peso, obs }));
}

const CARDIO = /escada|esteira|bike|bicicleta|spinning|ergom[eé]tric|el[ií]ptic|corrida|caminhada|remo erg|transport|cardio/i;
/** Cardio: "peso" guarda os minutos e "reps" a distância em km (0 = não informada). */
export const ehCardio = (nome) => CARDIO.test(nome || '');

/** 1RM estimado (Epley). Só faz sentido até ~15 repetições. */
export function rm1(peso, reps) {
  if (!peso || !reps) return 0;
  if (reps === 1) return peso;
  return peso * (1 + Math.min(reps, 15) / 30);
}

export const volume = (s) => (ehCardio(s.exercicio) ? 0 : (s.reps || 0) * (s.peso || 0));

const chaveSessao = (s) => `${s.data}|${s.treino}|${s.aluno || ''}`;

/**
 * Agrupa séries em sessões (mesma data + treino + aluno).
 * Retorna da mais recente para a mais antiga:
 * [{chave, data, treino, aluno, local, series, exercicios:[{nome, series}], volume, nSeries}]
 */
export function sessoes(series) {
  const mapa = new Map();
  for (const s of series) {
    const k = chaveSessao(s);
    if (!mapa.has(k)) mapa.set(k, { chave: k, data: s.data, treino: s.treino, aluno: s.aluno, local: s.local, series: [] });
    const ses = mapa.get(k);
    ses.series.push(s);
  }
  const out = [...mapa.values()];
  for (const ses of out) {
    const porEx = new Map();
    for (const s of ses.series) {
      if (!porEx.has(s.exercicio)) porEx.set(s.exercicio, []);
      porEx.get(s.exercicio).push(s);
    }
    ses.exercicios = [...porEx].map(([nome, ss]) => ({ nome, series: ss.sort((a, b) => a.serie - b.serie) }));
    ses.volume = ses.series.reduce((a, s) => a + volume(s), 0);
    ses.nSeries = ses.series.length;
  }
  // Mais recente primeiro; no mesmo dia, o que foi registrado por último vem antes.
  const ult = new Map();
  series.forEach((s, i) => ult.set(chaveSessao(s), i));
  return out.sort((a, b) => (a.data < b.data ? 1 : a.data > b.data ? -1 : ult.get(b.chave) - ult.get(a.chave)));
}

/**
 * Histórico de um exercício, por dia (mais antigo primeiro):
 * [{data, series, cargaMax, rm1, volume, repsTotal}]
 */
export function historicoExercicio(series, nome) {
  const porDia = new Map();
  for (const s of series) {
    if (s.exercicio !== nome) continue;
    if (!porDia.has(s.data)) porDia.set(s.data, []);
    porDia.get(s.data).push(s);
  }
  return [...porDia].sort(([a], [b]) => (a < b ? -1 : 1)).map(([data, ss]) => {
    ss.sort((a, b) => a.serie - b.serie);
    return {
      data,
      series: ss,
      cargaMax: Math.max(0, ...ss.map((s) => s.peso || 0)),
      rm1: Math.max(0, ...ss.map((s) => rm1(s.peso, s.reps))),
      volume: ss.reduce((a, s) => a + volume(s), 0),
      repsTotal: ss.reduce((a, s) => a + (s.reps || 0), 0),
    };
  });
}

/** Último dia em que o exercício foi feito antes de `antesDe` (ISO, exclusivo). */
export function ultimaVez(series, nome, antesDe) {
  const h = historicoExercicio(series, nome).filter((d) => !antesDe || d.data < antesDe);
  return h[h.length - 1] || null;
}

/**
 * Recordes: para cada exercício, o dia em que bateu a maior carga e o maior 1RM.
 * Também lista os "eventos" de recorde (cada vez que o recorde subiu), para
 * mostrar os mais recentes.
 */
export function recordes(series) {
  const nomes = [...new Set(series.map((s) => s.exercicio))];
  const porEx = {}, eventos = [];
  for (const nome of nomes) {
    if (ehCardio(nome)) continue;
    const h = historicoExercicio(series, nome);
    let melhorCarga = 0, melhorRm = 0;
    for (const d of h) {
      if (d.cargaMax > melhorCarga) {
        if (melhorCarga > 0) eventos.push({ exercicio: nome, data: d.data, tipo: 'carga', valor: d.cargaMax, antes: melhorCarga });
        melhorCarga = d.cargaMax;
      }
      if (d.rm1 > melhorRm + 0.01) {
        if (melhorRm > 0) eventos.push({ exercicio: nome, data: d.data, tipo: '1rm', valor: d.rm1, antes: melhorRm });
        melhorRm = d.rm1;
      }
    }
    porEx[nome] = { carga: melhorCarga, rm1: melhorRm, sessoes: h.length };
  }
  eventos.sort((a, b) => (a.data < b.data ? 1 : -1));
  return { porEx, eventos };
}

/**
 * Sugestão de carga (progressão dupla): se na última vez todas as séries
 * chegaram em `repsAlvo`, sugere subir `passo` kg.
 */
export function sugestao(ultima, { repsAlvo = 12, passo = 2.5 } = {}) {
  if (!ultima || !ultima.series.length) return null;
  const validas = ultima.series.filter((s) => s.reps > 0);
  if (!validas.length) return null;
  if (validas.every((s) => s.reps >= repsAlvo)) {
    return { tipo: 'subir', texto: `Bateu ${repsAlvo} reps em todas: tente +${num(passo)} kg` };
  }
  return null;
}

/** Valores para pré-preencher a série n (1, 2, ...) a partir da última vez. */
export function preencher(ultima, n) {
  if (!ultima) return { reps: '', peso: '' };
  const s = ultima.series.find((x) => x.serie === n) || ultima.series[ultima.series.length - 1];
  return { reps: s?.reps || '', peso: s?.peso || '' };
}

/** Próximo treino da rotação: o que vem depois do último treino feito, na ordem das fichas. */
export function proximoTreino(sess, ordem) {
  if (!ordem.length) return null;
  const ult = sess.find((s) => ordem.includes(s.treino));
  if (!ult) return ordem[0];
  return ordem[(ordem.indexOf(ult.treino) + 1) % ordem.length];
}

/* ---------------------------- datas ---------------------------- */

export function iso(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export function deIso(s) { const [a, m, d] = s.split('-').map(Number); return new Date(a, m - 1, d, 12); }
/** Segunda-feira da semana da data. */
export function inicioSemana(d) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}
export function somarDias(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }

/**
 * Dias treinados por semana (segunda a domingo), das últimas `n` semanas
 * até a semana de `hoje`. [{inicio: ISO, dias: n}]
 */
export function semanas(sess, hoje, n = 12) {
  const dias = new Set(sess.map((s) => s.data));
  const fim = inicioSemana(hoje);
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const ini = somarDias(fim, -7 * i);
    let c = 0;
    for (let k = 0; k < 7; k++) if (dias.has(iso(somarDias(ini, k)))) c++;
    out.push({ inicio: iso(ini), dias: c });
  }
  return out;
}

/** Semanas seguidas (terminando na anterior à atual, ou na atual se já bateu) com meta atingida. */
export function sequencia(sems, meta) {
  let c = 0;
  const lista = [...sems];
  const atual = lista.pop();
  if (atual && atual.dias >= meta) c++;
  for (let i = lista.length - 1; i >= 0; i--) {
    if (lista[i].dias >= meta) c++; else break;
  }
  return c;
}

/** Volume (kg) por semana nas últimas n semanas. */
export function volumeSemanal(series, hoje, n = 12) {
  const fim = inicioSemana(hoje);
  const ini = somarDias(fim, -7 * (n - 1));
  const out = Array.from({ length: n }, (_, i) => ({ inicio: iso(somarDias(ini, 7 * i)), volume: 0, series: 0 }));
  for (const s of series) {
    const d = deIso(s.data);
    const i = Math.floor((inicioSemana(d) - ini) / (7 * 864e5) + 0.01);
    if (i >= 0 && i < n) { out[i].volume += volume(s); out[i].series++; }
  }
  return out;
}

/** Média de reps e peso por número da série (igual à tabela dinâmica do Dashboard). */
export function mediaPorSerie(series) {
  const m = new Map();
  for (const s of series) {
    if (!m.has(s.serie)) m.set(s.serie, { serie: s.serie, n: 0, reps: 0, peso: 0 });
    const x = m.get(s.serie); x.n++; x.reps += s.reps || 0; x.peso += s.peso || 0;
  }
  return [...m.values()].sort((a, b) => a.serie - b.serie)
    .map((x) => ({ serie: x.serie, n: x.n, reps: x.reps / x.n, peso: x.peso / x.n }));
}

export function num(v, casas = 1) {
  return Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: casas });
}

/** Velocidade média em km/h (null sem distância ou tempo). */
export const kmh = (km, min) => (km > 0 && min > 0 ? km / (min / 60) : null);

/** Cardio por dia: minutos, km e velocidade média. Mais antigo primeiro. */
export function historicoCardio(series, nome) {
  const porDia = new Map();
  for (const s of series) {
    if (s.exercicio !== nome) continue;
    const d = porDia.get(s.data) || { data: s.data, min: 0, km: 0 };
    d.min += Number(s.peso) || 0;
    d.km += Number(s.reps) || 0;
    porDia.set(s.data, d);
  }
  return [...porDia.values()].sort((a, b) => (a.data < b.data ? -1 : 1)).map((d) => ({ ...d, kmh: kmh(d.km, d.min) }));
}
