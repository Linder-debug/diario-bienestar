/**
 * Service Worker - Diario de Bienestar
 * Estrategia: Cache-first para archivos estáticos, network-first para APIs
 */

const CACHE_NAME = 'diario-bienestar-v4';
const STATIC_ASSETS = [
    '/',
    '/index.html',
    '/css/styles.css',
    '/js/app.js',
    '/js/recorder.js',
    '/js/transcriber.js',
    '/js/sentiment.js',
    '/js/database.js'
];

// Instalación: cachear archivos estáticos
self.addEventListener('install', (event) => {
    console.log('[SW] Instalando Service Worker...');
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then((cache) => {
                console.log('[SW] Cacheando archivos estáticos');
                return cache.addAll(STATIC_ASSETS);
            })
            .then(() => {
                // Activar inmediatamente sin esperar a que se cierren tabs
                return self.skipWaiting();
            })
    );
});

// Activación: limpiar cachés antiguas
self.addEventListener('activate', (event) => {
    console.log('[SW] Service Worker activado');
    event.waitUntil(
        caches.keys()
            .then((cacheNames) => {
                return Promise.all(
                    cacheNames
                        .filter((name) => name !== CACHE_NAME)
                        .map((name) => {
                            console.log('[SW] Eliminando caché antigua:', name);
                            return caches.delete(name);
                        })
                );
            })
            .then(() => {
                // Tomar control de todas las páginas abiertas
                return self.clients.claim();
            })
    );
});

// Fetch: cache-first para estáticos, network-first para APIs
self.addEventListener('fetch', (event) => {
    const url = new URL(event.request.url);

    // No interceptar requests a APIs externas con strategy cache-first
    // Para APIs (openweathermap, tmdb, huggingface, ipapi, etc.) usar network-only
    if (url.origin !== self.location.origin) {
        // Network-only para requests externos
        event.respondWith(
            fetch(event.request).catch(() => {
                // Si falla y es una imagen, devolver placeholder
                if (event.request.destination === 'image') {
                    return new Response(
                        '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect fill="#ddd" width="100" height="100"/></svg>',
                        { headers: { 'Content-Type': 'image/svg+xml' } }
                    );
                }
                return new Response(JSON.stringify({ error: 'offline' }), {
                    status: 503,
                    headers: { 'Content-Type': 'application/json' }
                });
            })
        );
        return;
    }

    // Cache-first para archivos locales/estáticos
    event.respondWith(
        caches.match(event.request)
            .then((cachedResponse) => {
                if (cachedResponse) {
                    return cachedResponse;
                }

                // Si no está en caché, buscar en la red y cachear
                return fetch(event.request)
                    .then((networkResponse) => {
                        // Solo cachear respuestas exitosas GET
                        if (networkResponse && networkResponse.status === 200 && event.request.method === 'GET') {
                            const responseToCache = networkResponse.clone();
                            caches.open(CACHE_NAME)
                                .then((cache) => {
                                    cache.put(event.request, responseToCache);
                                });
                        }
                        return networkResponse;
                    })
                    .catch(() => {
                        // Si es una página HTML, devolver index.html desde caché
                        if (event.request.destination === 'document') {
                            return caches.match('/index.html');
                        }
                        return new Response('Offline', { status: 503 });
                    });
            })
    );
});
