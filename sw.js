// Guarda os arquivos do app para abrir rápido e funcionar sem internet.
// Os dados da planilha NÃO passam por aqui (ficam no localStorage do app).
// Trocada automaticamente pelo tools/publicar.mjs.
const VERSAO = 'treino-2026-12-16-2349';
const ARQUIVOS = [
  './', './index.html', './styles.css', './manifest.webmanifest',
  './js/app.js', './js/api.js', './js/calc.js', './js/charts.js', './js/relatorio.js',
  './icons/icon-192.png', './icons/icon-512.png', './version.json',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSAO).then((c) => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k !== VERSAO).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // Rede primeiro (pega atualizações), cache se estiver offline.
  e.respondWith(
    fetch(new Request(e.request.url, { cache: 'no-store', credentials: 'same-origin' }))
      .then((r) => { const copia = r.clone(); caches.open(VERSAO).then((c) => c.put(e.request, copia)); return r; })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('./index.html')))
  );
});

/* ------------- aviso do fim do descanso (app em segundo plano) ------------- */
// O app manda {tipo:'descanso', fim, texto}. O waitUntil mantém o service worker
// vivo até o fim do descanso (o Chrome permite alguns minutos).
let descanso = null;

function cancelarDescanso() {
  if (descanso) { clearTimeout(descanso.t); descanso.fim(); descanso = null; }
}

self.addEventListener('message', (e) => {
  const d = e.data || {};
  if (d.tipo === 'cancelar-descanso') return cancelarDescanso();
  if (d.tipo !== 'descanso') return;
  cancelarDescanso();
  e.waitUntil(new Promise((fim) => {
    const t = setTimeout(async () => {
      descanso = null;
      try {
        const janelas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        // Com o app na tela, ele mesmo apita; a notificação é para quando está em outro app.
        const mostrar = d.sempre || !janelas.some((j) => j.visibilityState === 'visible');
        janelas.forEach((j) => j.postMessage({ tipo: 'descanso-disparou', notificacao: mostrar }));
        if (mostrar) {
          await self.registration.showNotification('Descanso acabou 💪', {
            body: d.texto || 'Hora da próxima série',
            tag: 'descanso', renotify: true, requireInteraction: true, silent: false,
            vibrate: [400, 150, 400, 150, 400],
            icon: 'icons/icon-192.png', badge: 'icons/icon-192.png',
            data: { url: './#treinar' },
          });
        }
      } finally { fim(); }
    }, Math.max(0, d.fim - Date.now()));
    descanso = { t, fim };
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((js) => {
    const j = js.find((x) => new URL(x.url).pathname.startsWith(new URL(self.registration.scope).pathname));
    return j ? j.focus() : self.clients.openWindow('./#treinar');
  }));
});
