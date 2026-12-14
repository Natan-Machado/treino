// Conversa com o Apps Script da planilha. Toda gravação entra numa fila local
// primeiro, então nada se perde se a internet da academia cair.

const K_CFG = 'treino_conexao';
const K_FILA = 'treino_fila';
const K_CACHE = 'treino_cache_';

export function conexao() {
  try { return JSON.parse(localStorage.getItem(K_CFG)) || {}; } catch { return {}; }
}
export function salvarConexao(url, token) {
  localStorage.setItem(K_CFG, JSON.stringify({ url: url.trim(), token: token.trim() }));
}
export function conectado() { const c = conexao(); return !!(c.url && c.token); }

export class ErroRede extends Error {}

export async function chamar(acao, dados = {}) {
  const { url, token } = conexao();
  if (!url || !token) throw new Error('Configure o endereço da API e o token em Configurações.');
  let resp;
  try {
    // text/plain evita o "preflight" de CORS, que o Apps Script não responde.
    resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ token, acao, dados }),
      redirect: 'follow',
    });
  } catch {
    throw new ErroRede('Sem conexão com a planilha.');
  }
  if (!resp.ok) throw new ErroRede(`A planilha respondeu ${resp.status}.`);
  let json;
  try { json = await resp.json(); } catch {
    throw new Error('Resposta inesperada. Confira se o Apps Script foi autorizado e implantado como "Qualquer pessoa".');
  }
  if (!json.ok) throw new Error(json.erro || 'Erro desconhecido na planilha.');
  return json.dados;
}

/* ---------------- cache local (abre o app instantâneo) ---------------- */

export function lerCache(chave) {
  try { return JSON.parse(localStorage.getItem(K_CACHE + chave)); } catch { return null; }
}
export function gravarCache(chave, valor) {
  try { localStorage.setItem(K_CACHE + chave, JSON.stringify(valor)); } catch { /* cheio */ }
}

/* ------------------------------ fila ------------------------------ */

export function fila() {
  try { return JSON.parse(localStorage.getItem(K_FILA)) || []; } catch { return []; }
}
function gravarFila(f) { localStorage.setItem(K_FILA, JSON.stringify(f)); }

export function novoId() {
  return 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

/**
 * Põe uma gravação na fila. Regras para não mandar coisa repetida:
 * - editar uma série que ainda está na fila só troca os dados do addSerie;
 * - apagar uma série que ainda está na fila tira o addSerie e as edições dela.
 *   O apagarSerie vai mesmo assim: se o addSerie já estava a caminho, ele apaga
 *   a linha; se não estava, a planilha só responde que não achou.
 */
export function enfileirar(acao, dados, resumo) {
  let f = fila();
  if (acao === 'editarSerie') {
    const add = f.find((x) => x.acao === 'addSerie' && x.dados.id === dados.id);
    if (add) { add.dados = { ...add.dados, ...dados }; add.erro = null; gravarFila(f); return add.id; }
  }
  if (acao === 'apagarSerie') {
    f = f.filter((x) => !(x.dados?.id === dados.id && (x.acao === 'addSerie' || x.acao === 'editarSerie')));
  }
  const item = { id: novoId(), acao, dados, resumo, criado: Date.now() };
  gravarFila([...f, item]);
  return item.id;
}

export function descartar(id) { gravarFila(fila().filter((x) => x.id !== id)); }
export function tentarDeNovo(id) { gravarFila(fila().map((x) => (x.id === id ? { ...x, erro: null } : x))); }

let enviando = null;

/**
 * Envia tudo o que está na fila num lote só. Itens que a planilha recusou ficam
 * marcados com `erro`; falha de rede mantém tudo na fila.
 */
export function enviarFila() {
  if (enviando) return enviando;
  enviando = (async () => {
    const pendentes = fila().filter((x) => !x.erro);
    if (!pendentes.length || !conectado()) return { enviados: [], recusados: [] };
    const res = await chamar('lote', { itens: pendentes.map(({ id, acao, dados }) => ({ id, acao, dados })) });
    const porId = Object.fromEntries(res.map((r) => [r.id, r]));
    const enviados = [], recusados = [];
    const nova = fila().map((item) => {
      const r = porId[item.id];
      if (!r) return item;
      // Se o item mudou enquanto ia (edição de série na fila), mantém para reenviar.
      const foi = pendentes.find((p) => p.id === item.id);
      if (r.ok && foi && JSON.stringify(foi.dados) !== JSON.stringify(item.dados)) {
        return { ...item, acao: item.acao === 'addSerie' ? 'editarSerie' : item.acao };
      }
      if (r.ok) { enviados.push({ item, resultado: r.dados }); return null; }
      const marcado = { ...item, erro: r.erro };
      recusados.push(marcado);
      return marcado;
    }).filter(Boolean);
    gravarFila(nova);
    return { enviados, recusados };
  })().finally(() => { enviando = null; });
  return enviando;
}
