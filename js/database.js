/**
 * Módulo de persistencia con IndexedDB
 * Almacena las entradas del diario de bienestar localmente en el navegador
 */

const DB_NAME = 'DiarioBienestarDB';
const DB_VERSION = 1;
const STORE_NAME = 'entries';

export class DiaryDatabase {
    constructor() {
        this.db = null;
    }

    /**
     * Abre la conexión a la base de datos
     */
    async open() {
        if (this.db) return this.db;

        return new Promise((resolve, reject) => {
            const request = indexedDB.open(DB_NAME, DB_VERSION);

            request.onupgradeneeded = (event) => {
                const db = event.target.result;

                if (!db.objectStoreNames.contains(STORE_NAME)) {
                    const store = db.createObjectStore(STORE_NAME, {
                        keyPath: 'id',
                        autoIncrement: true
                    });

                    // Índices para búsqueda eficiente
                    store.createIndex('date', 'date', { unique: false });
                    store.createIndex('sentiment', 'sentiment', { unique: false });
                }
            };

            request.onsuccess = (event) => {
                this.db = event.target.result;
                resolve(this.db);
            };

            request.onerror = (event) => {
                console.error('Error al abrir IndexedDB:', event.target.error);
                reject(new Error('No se pudo abrir la base de datos local.'));
            };
        });
    }

    /**
     * Guarda una nueva entrada en el diario
     * @param {Object} entry - Entrada del diario
     * @param {string} entry.text - Texto transcrito
     * @param {string} entry.sentiment - Sentimiento (positive/negative/neutral)
     * @param {string} entry.emoji - Emoji representativo
     * @param {string} entry.description - Descripción del sentimiento
     * @param {number} entry.confidence - Confianza del análisis (0-100)
     * @param {Object} [entry.weather] - Datos del clima (opcional)
     * @param {number} [entry.weather.temperature] - Temperatura en °C
     * @param {string} [entry.weather.condition] - Condición climática
     * @param {number} [entry.weather.humidity] - Humedad %
     * @param {string} [entry.weather.icon] - Código de ícono de OpenWeatherMap
     * @param {string} [entry.weather.city] - Ciudad
     * @returns {number} ID de la entrada guardada
     */
    async saveEntry(entry) {
        const db = await this.open();

        const record = {
            text: entry.text,
            sentiment: entry.sentiment,
            emoji: entry.emoji,
            description: entry.description,
            confidence: entry.confidence,
            weather: entry.weather || null,
            movies: entry.movies || null,
            songs: entry.songs || null,
            date: new Date().toISOString(),
            timestamp: Date.now()
        };

        return new Promise((resolve, reject) => {
            const transaction = db.transaction([STORE_NAME], 'readwrite');
            const store = transaction.objectStore(STORE_NAME);
            const request = store.add(record);

            request.onsuccess = () => {
                resolve(request.result);
            };

            request.onerror = (event) => {
                console.error('Error al guardar entrada:', event.target.error);
                reject(new Error('No se pudo guardar la entrada.'));
            };
        });
    }

    /**
     * Actualiza una entrada existente (ej. para agregar clima en segundo plano)
     * @param {number} id - ID de la entrada a actualizar
     * @param {Object} fields - Campos a actualizar
     * @returns {boolean} true si se actualizó correctamente
     */
    async updateEntry(id, fields) {
        const db = await this.open();

        return new Promise((resolve, reject) => {
            const transaction = db.transaction([STORE_NAME], 'readwrite');
            const store = transaction.objectStore(STORE_NAME);
            const getRequest = store.get(id);

            getRequest.onsuccess = () => {
                const record = getRequest.result;
                if (!record) {
                    reject(new Error('Entrada no encontrada.'));
                    return;
                }

                // Mezclar campos nuevos con el registro existente
                const updated = { ...record, ...fields };
                const putRequest = store.put(updated);

                putRequest.onsuccess = () => {
                    resolve(true);
                };

                putRequest.onerror = (event) => {
                    console.error('Error al actualizar entrada:', event.target.error);
                    reject(new Error('No se pudo actualizar la entrada.'));
                };
            };

            getRequest.onerror = (event) => {
                console.error('Error al obtener entrada para actualizar:', event.target.error);
                reject(new Error('No se pudo obtener la entrada.'));
            };
        });
    }

    /**
     * Obtiene todas las entradas ordenadas por fecha (más recientes primero)
     * @param {number} limit - Número máximo de entradas a devolver
     * @returns {Array} Lista de entradas
     */
    async getAllEntries(limit = 50) {
        const db = await this.open();

        return new Promise((resolve, reject) => {
            const transaction = db.transaction([STORE_NAME], 'readonly');
            const store = transaction.objectStore(STORE_NAME);
            const request = store.getAll();

            request.onsuccess = () => {
                let entries = request.result;
                // Ordenar por timestamp descendente (más recientes primero)
                entries.sort((a, b) => b.timestamp - a.timestamp);
                // Limitar resultados
                entries = entries.slice(0, limit);
                resolve(entries);
            };

            request.onerror = (event) => {
                console.error('Error al obtener entradas:', event.target.error);
                reject(new Error('No se pudieron cargar las entradas.'));
            };
        });
    }

    /**
     * Elimina una entrada por su ID
     * @param {number} id - ID de la entrada a eliminar
     */
    async deleteEntry(id) {
        const db = await this.open();

        return new Promise((resolve, reject) => {
            const transaction = db.transaction([STORE_NAME], 'readwrite');
            const store = transaction.objectStore(STORE_NAME);
            const request = store.delete(id);

            request.onsuccess = () => {
                resolve(true);
            };

            request.onerror = (event) => {
                console.error('Error al eliminar entrada:', event.target.error);
                reject(new Error('No se pudo eliminar la entrada.'));
            };
        });
    }

    /**
     * Obtiene estadísticas del diario
     * @returns {Object} Estadísticas con conteos por sentimiento
     */
    async getStats() {
        const entries = await this.getAllEntries(100);

        const stats = {
            total: entries.length,
            positive: 0,
            negative: 0,
            neutral: 0,
            lastEntry: entries.length > 0 ? entries[0] : null
        };

        entries.forEach(entry => {
            if (entry.sentiment === 'positive') stats.positive++;
            else if (entry.sentiment === 'negative') stats.negative++;
            else stats.neutral++;
        });

        return stats;
    }

    /**
     * Limpia toda la base de datos
     */
    async clearAll() {
        const db = await this.open();

        return new Promise((resolve, reject) => {
            const transaction = db.transaction([STORE_NAME], 'readwrite');
            const store = transaction.objectStore(STORE_NAME);
            const request = store.clear();

            request.onsuccess = () => {
                resolve(true);
            };

            request.onerror = (event) => {
                console.error('Error al limpiar base de datos:', event.target.error);
                reject(new Error('No se pudo limpiar la base de datos.'));
            };
        });
    }
}
