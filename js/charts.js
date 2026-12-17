// Gráficos em SVG puro (sem biblioteca). Cores vêm de variáveis CSS (--s1, --s2).

const NS = 'http://www.w3.org/2000/svg';
const fmtN = (v, casas = 1) => Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: casas });
const fmtCurto = (v) => (Math.abs(v) >= 1000 ? `${fmtN(v / 1000)} mil` : fmtN(v, 0));

function el(tag, attrs = {}, pai) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (pai) pai.appendChild(e);
  return e;
}

function passoBonito(amp, alvo = 4) {
  if (amp <= 0) return 1;
  const bruto = amp / alvo;
  const pot = 10 ** Math.floor(Math.log10(bruto));
  const n = bruto / pot;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * pot;
}

function colunaPath(x, y, w, h, r = 4) {
  if (h <= 0) return '';
  r = Math.min(r, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

function tooltip(host) {
  let t = host.querySelector('.tt');
  if (!t) { t = document.createElement('div'); t.className = 'tt'; t.hidden = true; host.appendChild(t); }
  return {
    mostrar(html, x, y) {
      t.innerHTML = html; t.hidden = false;
      const hw = host.clientWidth, tw = t.offsetWidth;
      t.style.left = `${Math.max(4, Math.min(hw - tw - 4, x - tw / 2))}px`;
      t.style.top = `${Math.max(0, y - t.offsetHeight - 10)}px`;
    },
    esconder() { t.hidden = true; },
  };
}

function legenda(host, series) {
  if (series.length < 2) return 0;
  const l = document.createElement('div');
  l.className = 'legenda';
  l.innerHTML = series.map((s) => `<span><i style="background:${s.cor}"></i>${s.nome}</span>`).join('');
  host.appendChild(l);
  return l.offsetHeight;
}

/** Rótulos do eixo X sem encavalar: mostra no máximo ~6. */
function rotulosVisiveis(n, larg) {
  const max = Math.max(2, Math.floor(larg / 56));
  const passo = Math.ceil(n / max);
  return (i) => i === n - 1 || (i % passo === 0 && n - 1 - i >= passo / 2);
}

/**
 * Linhas no mesmo eixo (mesma unidade). series: [{nome, cor, valores:[n|null]}]
 * rotulos: ['dd/mm', ...]; unidade: 'kg'
 */
export function linhas(host, { rotulos, series, unidade = '', altura = 220, zero = false }) {
  host.innerHTML = '';
  host.classList.add('grafico');
  if (!rotulos.length) { host.innerHTML = '<p class="vazio">Sem dados ainda.</p>'; return; }
  const offLeg = legenda(host, series);
  const W = Math.max(host.clientWidth || 320, 280), H = altura;
  const m = { t: 12, r: 14, b: 24, l: 40 };
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: '100%', height: H, role: 'img' }, host);
  const vals = series.flatMap((s) => s.valores).filter((v) => v != null);
  let min = zero ? 0 : Math.min(...vals), max = Math.max(...vals);
  if (min === max) { min = Math.max(0, min - 5); max += 5; }
  const passo = passoBonito(max - min);
  const base = Math.floor(min / passo) * passo, topo = Math.ceil(max / passo) * passo;
  const y = (v) => m.t + (H - m.t - m.b) * (1 - (v - base) / (topo - base || 1));
  const n = rotulos.length;
  const x = (i) => (n === 1 ? (m.l + W - m.r) / 2 : m.l + ((W - m.l - m.r) * i) / (n - 1));

  for (let v = base; v <= topo + 1e-6; v += passo) {
    el('line', { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), class: v === base ? 'eixo' : 'grade' }, svg);
    el('text', { x: m.l - 6, y: y(v) + 4, 'text-anchor': 'end', class: 'tick' }, svg).textContent = fmtCurto(v);
  }
  const mostra = rotulosVisiveis(n, W - m.l - m.r);
  rotulos.forEach((r, i) => {
    if (!mostra(i)) return;
    el('text', { x: x(i), y: H - 6, 'text-anchor': i === 0 && n > 1 ? 'start' : i === n - 1 && n > 1 ? 'end' : 'middle', class: 'tick' }, svg).textContent = r;
  });
  for (const s of series) {
    const pts = s.valores.map((v, i) => (v == null ? null : [x(i), y(v)])).filter(Boolean);
    if (pts.length > 1) el('path', { d: 'M' + pts.map((p) => p.join(',')).join('L'), fill: 'none', stroke: s.cor, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, svg);
    if (pts.length <= 20) pts.forEach(([px, py]) => el('circle', { cx: px, cy: py, r: 4, fill: s.cor, stroke: 'var(--surface)', 'stroke-width': 2 }, svg));
  }
  // Camada de hover: linha vertical + tooltip com todas as séries.
  const guia = el('line', { y1: m.t, y2: H - m.b, class: 'guia', visibility: 'hidden' }, svg);
  const marcas = series.map((s) => el('circle', { r: 5, fill: s.cor, stroke: 'var(--surface)', 'stroke-width': 2, visibility: 'hidden' }, svg));
  const tt = tooltip(host);
  const alvo = el('rect', { x: m.l - 10, y: 0, width: W - m.l - m.r + 20, height: H, fill: 'transparent' }, svg);
  const mover = (ev) => {
    const box = svg.getBoundingClientRect();
    const px = ((ev.clientX - box.left) / box.width) * W;
    const i = n === 1 ? 0 : Math.max(0, Math.min(n - 1, Math.round(((px - m.l) / (W - m.l - m.r)) * (n - 1))));
    guia.setAttribute('x1', x(i)); guia.setAttribute('x2', x(i)); guia.setAttribute('visibility', 'visible');
    series.forEach((s, j) => {
      const v = s.valores[i];
      marcas[j].setAttribute('visibility', v == null ? 'hidden' : 'visible');
      if (v != null) { marcas[j].setAttribute('cx', x(i)); marcas[j].setAttribute('cy', y(v)); }
    });
    const html = `<b>${rotulos[i]}</b>` + series.map((s) => (s.valores[i] == null ? '' :
      `<div>${series.length > 1 ? `<i style="background:${s.cor}"></i>${s.nome}: ` : ''}${fmtN(s.valores[i])} ${unidade}</div>`)).join('');
    tt.mostrar(html, (x(i) / W) * host.clientWidth, offLeg + m.t + 10);
  };
  alvo.addEventListener('pointermove', mover);
  alvo.addEventListener('pointerdown', mover);
  alvo.addEventListener('pointerleave', () => { tt.esconder(); guia.setAttribute('visibility', 'hidden'); marcas.forEach((c) => c.setAttribute('visibility', 'hidden')); });
}

/**
 * Colunas de uma série. destaque: índice da coluna atual (fica mais forte).
 * escala: {topo, passo} fixos (ex.: dias da semana, 0 a 7 de 1 em 1); sem ela, automática.
 */
export function colunas(host, { rotulos, valores, cor = 'var(--s1)', unidade = '', altura = 200, destaque = -1, formato, escala }) {
  host.innerHTML = '';
  host.classList.add('grafico');
  const W = Math.max(host.clientWidth || 320, 280), H = altura;
  const m = { t: 10, r: 8, b: 24, l: 40 };
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: '100%', height: H, role: 'img' }, host);
  const max = Math.max(1, ...valores);
  const passo = escala?.passo || passoBonito(max);
  const topo = escala?.topo || Math.ceil(max / passo) * passo;
  const y = (v) => m.t + (H - m.t - m.b) * (1 - v / topo);
  for (let v = 0; v <= topo + 1e-6; v += passo) {
    el('line', { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), class: v === 0 ? 'eixo' : 'grade' }, svg);
    el('text', { x: m.l - 6, y: y(v) + 4, 'text-anchor': 'end', class: 'tick' }, svg).textContent = fmtCurto(v);
  }
  const banda = (W - m.l - m.r) / rotulos.length;
  const bw = Math.min(24, banda * 0.7);
  const mostra = rotulosVisiveis(rotulos.length, W - m.l - m.r);
  const tt = tooltip(host);
  const f = formato || ((v) => `${fmtN(v, 0)} ${unidade}`);
  rotulos.forEach((r, i) => {
    const cx = m.l + banda * i + banda / 2;
    const v = valores[i] || 0;
    el('path', { d: colunaPath(cx - bw / 2, y(v), bw, y(0) - y(v)), fill: cor, opacity: destaque < 0 || i === destaque ? 1 : 0.55 }, svg);
    if (mostra(i)) el('text', { x: cx, y: H - 6, 'text-anchor': 'middle', class: 'tick' + (i === destaque ? ' forte' : '') }, svg).textContent = r;
    const alvo = el('rect', { x: m.l + banda * i, y: m.t, width: banda, height: H - m.t - m.b, fill: 'transparent' }, svg);
    const mostrar = () => tt.mostrar(`<b>${r}</b><div>${f(v)}</div>`, (cx / W) * host.clientWidth, y(v) * (host.clientWidth / W));
    alvo.addEventListener('pointerenter', mostrar);
    alvo.addEventListener('click', mostrar);
    alvo.addEventListener('pointerleave', () => tt.esconder());
  });
}

/** Barras horizontais ordenadas. itens: [{rotulo, valor, sub}] */
export function barrasHorizontais(host, { itens, cor = 'var(--s1)', formato = (v) => fmtN(v, 0), onClick, vazio = 'Nada por aqui ainda.' }) {
  host.innerHTML = '';
  const lista = itens.filter((x) => x.valor > 0).sort((a, b) => b.valor - a.valor);
  if (!lista.length) { host.innerHTML = `<p class="vazio">${vazio}</p>`; return; }
  const max = lista[0].valor;
  const wrap = document.createElement('div');
  wrap.className = 'hbars';
  lista.forEach((it) => {
    const linha = document.createElement(onClick ? 'button' : 'div');
    linha.className = 'hbar';
    linha.innerHTML = `
      <div class="hbar-top"><span class="hbar-nome">${it.rotulo}</span><span class="hbar-valor">${formato(it.valor)}</span></div>
      <div class="trilho" aria-hidden="true"><div style="width:${Math.max(1, (it.valor / max) * 100)}%;background:${cor}"></div></div>
      ${it.sub ? `<div class="hbar-sub">${it.sub}</div>` : ''}`;
    if (onClick) linha.addEventListener('click', () => onClick(it));
    wrap.appendChild(linha);
  });
  host.appendChild(wrap);
}
