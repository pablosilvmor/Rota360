const CACHE_NAME = 'rota360-pwa-v30';
const PRECACHE_ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/favicon.png',
  '/apple-touch-icon.png',
  '/icon-192.png',
  '/icon-512.png'
];

const isDevHost = () => {
  const h = self.location.hostname || '';
  return h === 'localhost' || h === '127.0.0.1' || h.includes('ais-dev-');
};

// Instalação: Precacheia os arquivos básicos apenas em produção
self.addEventListener('install', (event) => {
  if (!isDevHost()) {
    event.waitUntil(
      caches.open(CACHE_NAME).then(async (cache) => {
        await Promise.allSettled(
          PRECACHE_ASSETS.map((url) => cache.add(url).catch((err) => console.log('SW cache skip:', url, err)))
        );
      })
    );
  }
  self.skipWaiting();
});

// Ativação: Remove caches antigos e reivindica clientes
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (isDevHost() || key !== CACHE_NAME) {
            console.log('SW: Removendo cache antigo:', key);
            return caches.delete(key);
          }
        })
      );
    })
    .then(() => self.clients.claim())
    .then(() => {
      return self.clients.matchAll({ type: 'window' }).then((clients) => {
        clients.forEach((client) => {
          try {
            client.postMessage({ type: 'FORCE_RELOAD', version: CACHE_NAME });
          } catch (err) {
            console.error('Falha ao enviar postMessage para o cliente:', err);
          }
        });
      });
    })
  );
});

// Interceptação de requisições com estratégia segura
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  // Nunca interceptar requisições em ambiente de desenvolvimento Vite
  if (isDevHost()) return;

  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  // Nunca interceptar módulos de desenvolvimento, Vite deps ou fontes TS/TSX
  if (
    url.pathname.startsWith('/src/') ||
    url.pathname.startsWith('/node_modules/') ||
    url.pathname.startsWith('/@') ||
    url.searchParams.has('v') ||
    url.searchParams.has('t') ||
    /\.(tsx?|jsx?)(\?.*)?$/.test(url.pathname) && !url.pathname.startsWith('/assets/')
  ) {
    return;
  }

  // 1. Estratégia Network-First para Páginas (HTML), Manifest e API routes
  if (
    event.request.mode === 'navigate' || 
    url.pathname === '/' || 
    url.pathname === '/index.html' || 
    url.pathname === '/manifest.json' ||
    url.pathname.startsWith('/api/')
  ) {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response && response.status === 200 && response.type === 'basic') {
            const responseCopy = response.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(event.request, responseCopy);
            });
          }
          return response;
        })
        .catch(() => {
          return caches.match(event.request).then((cached) => {
            if (cached) return cached;
            if (event.request.mode === 'navigate') {
              return caches.match('/index.html') || caches.match('/');
            }
          });
        })
    );
    return;
  }

  // 2. Estratégia Stale-While-Revalidate para assets compilados (/assets/, imagens, ícones)
  event.respondWith(
    caches.match(event.request).then((cached) => {
      const fetchPromise = fetch(event.request).then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
          const responseCopy = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, responseCopy);
          });
        }
        return networkResponse;
      }).catch(() => {});

      return cached || fetchPromise;
    })
  );
});
