// Relatório do treino como imagem (para postar no GymRats e afins) e como texto.

const num = (v, casas = 1) => Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: casas });
const FONTE = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

/** Cores da imagem: seguem a cor escolhida em Configurações (app.js chama usarCor). */
let COR = { c: '#d9480f', t: '#ff8a4c', f: '#2a1206' };
export function usarCor(cor) { if (cor) COR = { ...COR, ...cor }; }

/**
 * r = { treino, dataTxt, local, duracao (texto ou ''; com cardio, só a musculação),
 *       duracaoCardio (texto, opcional), nSeries, volume,
 *       exercicios: [{ nome, cardio, recorde, series: [{reps, peso}] }] }
 */
export function textoSeries(ex) {
  return ex.series.map((s) => (ex.cardio ? `${num(s.peso)} min${s.reps > 0 ? ` · ${num(s.reps, 2)} km` : ''}` : `${num(s.reps)}×${num(s.peso)}`)).join(' · ') + (ex.cardio ? '' : ' kg');
}

export function texto(r) {
  const linhas = [
    `🏋️ ${r.treino} · ${r.dataTxt}`,
    [r.duracao && (r.duracaoCardio ? `⏱ musculação ${r.duracao}` : `⏱ ${r.duracao}`), r.duracaoCardio && `🏃 cardio ${r.duracaoCardio}`, `${r.nSeries} séries`, r.volume ? `${num(r.volume, 0)} kg de volume` : ''].filter(Boolean).join(' · '),
    '',
    ...r.exercicios.map((e) => `• ${e.nome}: ${textoSeries(e)}${e.recorde ? ' 🏆' : ''}`),
  ];
  const prs = r.exercicios.filter((e) => e.recorde).length;
  if (prs) linhas.push('', `🏆 ${prs} ${prs === 1 ? 'recorde' : 'recordes'} hoje`);
  return linhas.join('\n');
}

/** Quebra o texto em linhas que cabem em `larg` (px). */
function quebrar(ctx, txt, larg) {
  const partes = txt.split(' · ');
  const out = [];
  let atual = '';
  for (const p of partes) {
    const tenta = atual ? `${atual} · ${p}` : p;
    if (ctx.measureText(tenta).width > larg && atual) { out.push(atual); atual = p; } else atual = tenta;
  }
  if (atual) out.push(atual);
  return out;
}

/** Desenha o relatório num canvas 1080 px de largura (altura mínima 1350, formato 4:5). */
export function imagem(r) {
  const W = 1080, P = 72, LARG = W - P * 2;
  const cv = document.createElement('canvas');
  const ctx = cv.getContext('2d');

  // 1ª passada: mede a altura necessária.
  ctx.font = `400 32px ${FONTE}`;
  const blocos = r.exercicios.map((e) => ({ e, linhas: quebrar(ctx, textoSeries(e), LARG - 20) }));
  let altura = 470 + 70; // topo + estatísticas
  blocos.forEach((b) => { altura += 50 + b.linhas.length * 42 + 26; });
  altura += 120;
  const H = Math.max(1350, altura);
  cv.width = W; cv.height = H;

  // Fundo
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, COR.f); g.addColorStop(0.35, '#121212'); g.addColorStop(1, '#0b0b0b');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = COR.c; ctx.fillRect(0, 0, W, 12);

  // Topo
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = COR.t; ctx.font = `700 30px ${FONTE}`;
  ctx.fillText('MEU TREINO', P, 110);
  ctx.fillStyle = '#bdbdbd'; ctx.font = `500 30px ${FONTE}`; ctx.textAlign = 'right';
  ctx.fillText(r.dataTxt, W - P, 110);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffffff'; ctx.font = `800 104px ${FONTE}`;
  let nomeTreino = r.treino;
  while (ctx.measureText(nomeTreino).width > LARG && nomeTreino.length > 4) nomeTreino = nomeTreino.slice(0, -2);
  ctx.fillText(nomeTreino === r.treino ? nomeTreino : nomeTreino + '…', P, 230);
  if (r.local) { ctx.fillStyle = '#9c9c9c'; ctx.font = `400 32px ${FONTE}`; ctx.fillText(`📍 ${r.local}`, P, 285); }

  // Estatísticas
  // Com cardio, o tempo vem separado (musculação e cardio são treinos diferentes).
  const stats = [
    r.duracaoCardio ? ['Musculação', r.duracao] : ['Duração', r.duracao || '—'],
    r.duracaoCardio ? ['Cardio', r.duracaoCardio] : ['Exercícios', String(r.exercicios.length)],
    ['Séries', String(r.nSeries)],
    ['Volume', r.volume >= 1000 ? `${num(r.volume / 1000)} t` : `${num(r.volume, 0)} kg`],
  ];
  const bw = (LARG - 3 * 16) / 4, by = 330, bh = 140;
  stats.forEach(([rot, val], i) => {
    const x = P + i * (bw + 16);
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    ctx.beginPath(); ctx.roundRect(x, by, bw, bh, 20); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.font = `800 48px ${FONTE}`;
    ctx.fillText(val, x + 22, by + 72);
    ctx.fillStyle = '#9c9c9c'; ctx.font = `500 26px ${FONTE}`;
    ctx.fillText(rot, x + 22, by + 115);
  });

  // Exercícios
  let y = by + bh + 80;
  for (const { e, linhas } of blocos) {
    ctx.fillStyle = COR.c; ctx.fillRect(P, y - 32, 6, 38 + linhas.length * 42);
    ctx.fillStyle = '#ffffff'; ctx.font = `700 38px ${FONTE}`;
    ctx.fillText(e.nome, P + 24, y);
    if (e.recorde) {
      const w = ctx.measureText(e.nome).width;
      ctx.fillStyle = '#ffb547'; ctx.font = `700 28px ${FONTE}`;
      ctx.fillText('🏆 RECORDE', P + 24 + w + 18, y - 4);
    }
    ctx.fillStyle = '#c9c9c9'; ctx.font = `400 32px ${FONTE}`;
    linhas.forEach((l, i) => ctx.fillText(l, P + 24, y + 46 + i * 42));
    y += 50 + linhas.length * 42 + 26;
  }

  // Rodapé
  ctx.fillStyle = '#6f6f6f'; ctx.font = `500 26px ${FONTE}`; ctx.textAlign = 'center';
  ctx.fillText('💪 registrado no Meu Treino', W / 2, H - 56);
  ctx.textAlign = 'left';
  return cv;
}

export function blobDe(cv) {
  return new Promise((ok) => cv.toBlob(ok, 'image/png'));
}
