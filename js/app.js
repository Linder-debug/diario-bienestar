/**
 * Diario de Bienestar - Aplicación Principal
 * Conecta todos los módulos: grabación, transcripción, análisis y persistencia
 */

import { AudioRecorder } from './recorder.js';
import { SpeechTranscriber } from './transcriber.js';
import { SentimentAnalyzer } from './sentiment.js';
import { DiaryDatabase } from './database.js';

console.log('[DiarioBienestar] Módulos importados correctamente');

class DiarioBienestar {
    constructor() {
        console.log('[DiarioBienestar] Constructor ejecutado');
        // Módulos
        this.recorder = new AudioRecorder();
        this.transcriber = new SpeechTranscriber();
        this.analyzer = new SentimentAnalyzer();
        this.db = new DiaryDatabase();

        // Estado
        this.currentTranscript = '';
        this.currentSentiment = null;
        this.lastWeather = null;
        this.currentMovies = null;
        this.currentSongs = null;
        this.useFallback = false;
        this.lineChart = null;
        this.pieChart = null;

        // Elementos del DOM
        this.elements = {
            btnRecord: document.getElementById('btn-record'),
            btnStop: document.getElementById('btn-stop'),
            btnAnalyze: document.getElementById('btn-analyze'),
            btnSave: document.getElementById('btn-save'),
            recordingStatus: document.getElementById('recording-status'),
            timer: document.getElementById('timer'),
            transcriptionSection: document.getElementById('transcription-section'),
            transcriptionText: document.getElementById('transcription-text'),
            sentimentSection: document.getElementById('sentiment-section'),
            sentimentEmoji: document.getElementById('sentiment-emoji'),
            sentimentLabel: document.getElementById('sentiment-label'),
            sentimentScore: document.getElementById('sentiment-score'),
            sentimentResult: document.getElementById('sentiment-result'),
            loadingSection: document.getElementById('loading-section'),
            loadingText: document.getElementById('loading-text'),
            progressFill: document.getElementById('progress-fill'),
            historyList: document.getElementById('history-list'),
            manualInput: document.getElementById('manual-input')
        };

        this.init();
    }

    /**
     * Inicializa la aplicación
     */
    async init() {
        this.bindEvents();
        this.checkBrowserSupport();
        try {
            await this.loadHistory();
        } catch (error) {
            console.error('[DiarioBienestar] Error al cargar historial en init:', error);
        }
        // Precargar clima para que esté disponible en mensajes personalizados
        try {
            await this.preloadWeather();
        } catch (error) {
            console.warn('[DiarioBienestar] Error al precargar clima:', error.message);
        }
        // Registrar Service Worker para funcionalidad offline
        this.registerServiceWorker();
        // Configurar modo offline/online
        this.toggleManualInput();
        window.addEventListener('online', () => {
            console.log('[DiarioBienestar] Conexión restaurada');
            this.toggleManualInput();
        });
        window.addEventListener('offline', () => {
            console.log('[DiarioBienestar] Conexión perdida');
            this.toggleManualInput();
            this.showNotification('Sin conexión. Puedes escribir manualmente.', 'warning');
        });

        // Inicializar recordatorios
        this.initReminders();
    }

    /**
     * Alterna entre el área de transcripción de voz y el textarea manual
     * según el estado de conexión
     */
    toggleManualInput() {
        const isOffline = !navigator.onLine;
        const transcriptionText = this.elements.transcriptionText;
        const manualInput = this.elements.manualInput;

        if (!transcriptionText || !manualInput) return;

        if (isOffline) {
            transcriptionText.style.display = 'none';
            manualInput.style.display = 'block';
            // Mostrar la sección de transcripción para que el textarea sea visible
            this.elements.transcriptionSection.classList.remove('hidden');
            // Habilitar el botón analizar si hay texto en el textarea
            this.elements.btnAnalyze.disabled = !manualInput.value.trim();
            console.log('[DiarioBienestar] Modo offline: textarea manual visible');
        } else {
            transcriptionText.style.display = 'block';
            manualInput.style.display = 'none';
            console.log('[DiarioBienestar] Modo online: transcripción de voz activa');
        }
    }

    /**
     * Registra el Service Worker para habilitar funcionalidad offline
     */
    registerServiceWorker() {
        if ('serviceWorker' in navigator) {
            navigator.serviceWorker.register('/sw.js')
                .then((registration) => {
                    console.log('[DiarioBienestar] Service Worker registrado. Scope:', registration.scope);
                })
                .catch((err) => {
                    console.warn('[DiarioBienestar] Error al registrar SW:', err);
                });
        } else {
            console.log('[DiarioBienestar] Service Worker no soportado en este navegador');
        }
    }

    /**
     * Precarga el clima actual en segundo plano
     * Se usa para generar mensajes personalizados al analizar sentimiento
     */
    async preloadWeather() {
        if (!navigator.onLine) return;

        try {
            const locationByIP = await this.getLocationByIP();
            if (locationByIP && locationByIP.city) {
                this.lastWeather = await this.getWeatherByCity(locationByIP.city);
                console.log('[DiarioBienestar] Clima precargado:', this.lastWeather.city, this.lastWeather.temperature + '°C', this.lastWeather.condition);
            }
        } catch (error) {
            console.log('[DiarioBienestar] No se pudo precargar el clima:', error.message);
            this.lastWeather = null;
        }

        // Precargar voces de síntesis (Chrome las carga de forma asíncrona)
        if (window.speechSynthesis) {
            window.speechSynthesis.getVoices();
            window.speechSynthesis.onvoiceschanged = () => {
                console.log('[DiarioBienestar] Voces cargadas:', window.speechSynthesis.getVoices().length);
            };
        }
    }

    /**
     * Vincula eventos a los botones
     */
    bindEvents() {
        console.log('[DiarioBienestar] Vinculando eventos...');
        this.elements.btnRecord.addEventListener('click', () => this.startRecording());
        this.elements.btnStop.addEventListener('click', () => this.stopRecording());
        this.elements.btnAnalyze.addEventListener('click', () => {
            console.log('[DiarioBienestar] Clic en Analizar. disabled:', this.elements.btnAnalyze.disabled, 'transcript:', this.currentTranscript.slice(0, 50));
            this.analyzeSentiment();
        });
        this.elements.btnSave.addEventListener('click', () => this.saveEntry());
        // Textarea manual: habilitar botón analizar al escribir
        if (this.elements.manualInput) {
            this.elements.manualInput.addEventListener('input', () => {
                this.elements.btnAnalyze.disabled = !this.elements.manualInput.value.trim();
            });
        }
        console.log('[DiarioBienestar] Eventos vinculados correctamente');

        // Recordatorio
        const btnReminder = document.getElementById('btn-set-reminder');
        if (btnReminder) {
            btnReminder.addEventListener('click', () => this.setReminder());
        }
    }

    /**
     * Inicializa el sistema de recordatorios
     * Restaura preferencias guardadas y arranca el verificador
     */
    initReminders() {
        // Restaurar recordatorio guardado
        const saved = localStorage.getItem('diario_reminder');
        if (saved) {
            const { time, enabled } = JSON.parse(saved);
            if (enabled) {
                const timeInput = document.getElementById('reminder-time');
                const statusEl = document.getElementById('reminder-status');
                const btn = document.getElementById('btn-set-reminder');

                if (timeInput) timeInput.value = time;
                if (statusEl) {
                    statusEl.textContent = `✅ Recordatorio activo a las ${time}`;
                    statusEl.classList.remove('hidden');
                    statusEl.classList.add('active');
                }
                if (btn) btn.querySelector('.btn-text').textContent = 'Desactivar';

                this._startReminderChecker(time);
                console.log('[DiarioBienestar] Recordatorio restaurado:', time);
            }
        }

        // Verificar alertas por racha de sentimientos
        this._checkStreakAlerts();
    }

    /**
     * Configura o desactiva el recordatorio diario
     */
    setReminder() {
        const timeInput = document.getElementById('reminder-time');
        const statusEl = document.getElementById('reminder-status');
        const btn = document.getElementById('btn-set-reminder');
        const saved = localStorage.getItem('diario_reminder');
        const isActive = saved && JSON.parse(saved).enabled;

        if (isActive) {
            // Desactivar
            localStorage.removeItem('diario_reminder');
            if (this._reminderInterval) {
                clearInterval(this._reminderInterval);
                this._reminderInterval = null;
            }
            statusEl.textContent = 'Recordatorio desactivado.';
            statusEl.classList.remove('hidden', 'active');
            btn.querySelector('.btn-text').textContent = 'Activar recordatorio';
            console.log('[DiarioBienestar] Recordatorio desactivado');
            return;
        }

        // Activar: pedir permiso de notificaciones
        if (!('Notification' in window)) {
            this.showNotification('Tu navegador no soporta notificaciones.', 'warning');
            return;
        }

        Notification.requestPermission().then(permission => {
            if (permission === 'granted') {
                const time = timeInput.value || '20:00';
                localStorage.setItem('diario_reminder', JSON.stringify({ time, enabled: true }));

                statusEl.textContent = `✅ Recordatorio activo a las ${time}`;
                statusEl.classList.remove('hidden');
                statusEl.classList.add('active');
                btn.querySelector('.btn-text').textContent = 'Desactivar';

                this._startReminderChecker(time);
                this.showNotification(`Recordatorio configurado para las ${time}`, 'success');
                console.log('[DiarioBienestar] Recordatorio activado:', time);
            } else {
                this.showNotification('Permiso de notificaciones denegado. Actívalas en la configuración del navegador.', 'warning');
            }
        });
    }

    /**
     * Inicia el verificador de recordatorios (cada 30 segundos)
     */
    _startReminderChecker(time) {
        if (this._reminderInterval) clearInterval(this._reminderInterval);
        this._lastReminderDate = null;

        this._reminderInterval = setInterval(() => {
            const now = new Date();
            const [hours, minutes] = time.split(':').map(Number);
            const today = now.toDateString();

            // Solo disparar una vez por día
            if (this._lastReminderDate === today) return;

            if (now.getHours() === hours && now.getMinutes() === minutes) {
                this._lastReminderDate = today;
                this._showReminderNotification();
            }
        }, 30000); // Verificar cada 30 segundos
    }

    /**
     * Muestra la notificación del recordatorio
     */
    _showReminderNotification() {
        const permission = Notification.permission;

        if (permission === 'denied') {
            this.showNotification('No podemos mostrarte notificaciones porque las has bloqueado. Actívalas en la configuración del navegador.', 'warning');
            console.log('[DiarioBienestar] Notificaciones bloqueadas por el usuario');
            return;
        }

        if (permission === 'default') {
            // Aún no se ha preguntado, solicitar permiso
            Notification.requestPermission().then(result => {
                if (result === 'granted') {
                    this._showReminderNotification();
                } else {
                    this.showNotification('Permiso de notificaciones denegado. Puedes activarlas en la configuración del navegador.', 'warning');
                }
            });
            return;
        }

        // permission === 'granted'
        const messages = [
            '¿Cómo te sientes hoy? Tómate un momento para registrar tu estado de ánimo.',
            'Tu diario de bienestar te espera. ¿Qué tal tu día?',
            'Un minuto para ti: graba cómo te sientes hoy.',
            'Recuerda: expresar tus emociones es un acto de autocuidado.',
            '¡Hola! Es hora de tu check-in emocional diario.'
        ];

        const message = messages[Math.floor(Math.random() * messages.length)];

        new Notification('🌿 Diario de Bienestar', {
            body: message,
            icon: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><text y=".9em" font-size="90">🌿</text></svg>',
            tag: 'diario-reminder',
            requireInteraction: false
        });

        console.log('[DiarioBienestar] Notificación de recordatorio enviada');
    }

    /**
     * Verifica rachas de sentimientos y muestra alertas personalizadas
     */
    async _checkStreakAlerts() {
        try {
            const entries = await this.db.getAllEntries(7);
            if (entries.length < 3) return;

            // Tomar las últimas 3 entradas
            const last3 = entries.slice(0, 3);
            const sentiments = last3.map(e => e.sentiment);

            if (sentiments.every(s => s === 'negative')) {
                // 3 días negativos seguidos
                setTimeout(() => {
                    if (Notification.permission === 'granted') {
                        new Notification('🌿 Diario de Bienestar', {
                            body: 'Hemos notado que has tenido días difíciles. Recuerda que no estás solo. Hablar con alguien de confianza siempre ayuda. 💙',
                            tag: 'diario-streak',
                            requireInteraction: false
                        });
                    } else {
                        this.showNotification('Hemos notado días difíciles. Recuerda que no estás solo. 💙', 'info');
                    }
                }, 3000);
            } else if (sentiments.every(s => s === 'positive')) {
                // 3 días positivos seguidos
                setTimeout(() => {
                    if (Notification.permission === 'granted') {
                        new Notification('🌿 Diario de Bienestar', {
                            body: '¡Felicidades! Llevas 3 días con buen ánimo. ¡Sigue así, lo estás haciendo genial! 🎉',
                            tag: 'diario-streak',
                            requireInteraction: false
                        });
                    } else {
                        this.showNotification('¡3 días positivos seguidos! ¡Sigue así! 🎉', 'success');
                    }
                }, 3000);
            }
        } catch (error) {
            console.warn('[DiarioBienestar] Error al verificar rachas:', error.message);
        }
    }

    /**
     * Verifica compatibilidad del navegador
     */
    checkBrowserSupport() {
        if (!AudioRecorder.isSupported()) {
            this.showNotification('Tu navegador no soporta grabación de audio. Usa un navegador moderno como Chrome o Edge.', 'error');
            this.elements.btnRecord.disabled = true;
        }

        if (!SpeechTranscriber.isSupported()) {
            this.showNotification('Tu navegador no soporta reconocimiento de voz. La transcripción puede no funcionar.', 'warning');
        }
    }

    /**
     * Inicia la grabación y transcripción simultánea
     */
    async startRecording() {
        try {
            // Iniciar grabación de audio
            await this.recorder.start();

            // Configurar temporizador
            this.recorder.onTimerUpdate = (time) => {
                this.elements.timer.textContent = time;
            };

            // Iniciar transcripción en tiempo real
            if (SpeechTranscriber.isSupported()) {
                await this.transcriber.init('es-ES');

                this.transcriber.onInterim = (text) => {
                    this.elements.transcriptionText.innerHTML = `<p>${text || '<em>Escuchando...</em>'}</p>`;
                };

                this.transcriber.onResult = (text) => {
                    this.currentTranscript = text;
                    this.elements.transcriptionText.innerHTML = `<p>${text}</p>`;
                };

                this.transcriber.onError = (message) => {
                    console.warn('Transcripción:', message);
                };

                await this.transcriber.start();
                console.log('[DiarioBienestar] Transcripción iniciada. Motor:', this.transcriber.getEngine ? this.transcriber.getEngine() : 'desconocido');
            }

            // Actualizar UI
            this.elements.btnRecord.disabled = true;
            this.elements.btnStop.disabled = false;
            this.elements.recordingStatus.classList.remove('hidden');
            this.elements.timer.classList.remove('hidden');
            this.elements.transcriptionSection.classList.remove('hidden');
            this.elements.sentimentSection.classList.add('hidden');
            this.elements.transcriptionText.innerHTML = '<p><em>Escuchando...</em></p>';
            this.elements.btnAnalyze.disabled = true;

        } catch (error) {
            this.showNotification(error.message, 'error');
        }
    }

    /**
     * Detiene la grabación y transcripción
     */
    async stopRecording() {
        try {
            // Detener grabación
            await this.recorder.stop();
            this.recorder.release();

            // Detener transcripción
            if (this.transcriber.isListening) {
                this.transcriber.stop();
            }

            // Obtener transcripción final
            const transcriberText = this.transcriber.getTranscript();
            // Usar el texto del transcriber o el que ya se acumuló vía onResult
            if (transcriberText) {
                this.currentTranscript = transcriberText;
            }
            console.log('[DiarioBienestar] stopRecording - currentTranscript:', JSON.stringify(this.currentTranscript));

            // Actualizar UI
            this.elements.btnRecord.disabled = false;
            this.elements.btnStop.disabled = true;
            this.elements.recordingStatus.classList.add('hidden');
            this.elements.timer.classList.add('hidden');

            if (this.currentTranscript.trim().length > 0) {
                this.elements.transcriptionText.innerHTML = `<p>${this.currentTranscript}</p>`;
                this.elements.btnAnalyze.disabled = false;
                console.log('[DiarioBienestar] Botón Analizar habilitado');
            } else {
                this.elements.transcriptionText.innerHTML = `<p class="placeholder-text">No se detectó texto. Intenta de nuevo hablando más fuerte y claro.</p>`;
                this.elements.btnAnalyze.disabled = true;
                console.log('[DiarioBienestar] Botón Analizar deshabilitado (sin texto)');
            }

        } catch (error) {
            this.showNotification('Error al detener la grabación: ' + error.message, 'error');
            this.resetRecordingUI();
        }
    }

    /**
     * Analiza el sentimiento del texto transcrito
     * Usa watchdog de 3s para garantizar que el botón nunca se quede bloqueado
     */
    async analyzeSentiment() {
        // Determinar la fuente del texto: textarea manual (offline) o transcripción (online)
        const manualText = this.elements.manualInput ? this.elements.manualInput.value.trim() : '';
        const textToAnalyze = (!navigator.onLine && manualText) ? manualText : this.currentTranscript.trim();

        console.log('[DiarioBienestar] analyzeSentiment() llamado. Texto length:', textToAnalyze.length, '| Fuente:', manualText ? 'manual' : 'voz');

        if (!textToAnalyze) {
            this.showNotification('No hay texto para analizar. Graba o escribe algo primero.', 'warning');
            return;
        }

        // Usar el texto determinado como transcript actual
        this.currentTranscript = textToAnalyze;

        this.elements.btnAnalyze.disabled = true;

        // Watchdog: reactiva el botón automáticamente si el análisis se cuelga
        let watchdogFired = false;
        const watchdog = setTimeout(() => {
            watchdogFired = true;
            console.warn('[DiarioBienestar] Watchdog: reactivando botón por timeout (3s)');
            this.elements.btnAnalyze.disabled = false;
            this.elements.loadingSection.classList.add('hidden');

            // Forzar resultado con fallback local si aún no se mostró
            if (!this.currentSentiment || this._analysisPending) {
                const fallbackResult = SentimentAnalyzer.fallbackAnalysis(this.currentTranscript);
                this.currentSentiment = fallbackResult;
                this.displaySentiment(fallbackResult);
                this.showNotification('El análisis está tomando tiempo, usando modo local.', 'warning');
            }
        }, 3000);

        this._analysisPending = true;

        try {
            // Mostrar loading
            this.elements.loadingSection.classList.remove('hidden');
            this.elements.progressFill.style.width = '0%';

            // Ejecutar análisis
            const result = await this._performAnalysis();

            // Si el watchdog ya disparó, no hacer nada más
            if (watchdogFired) {
                console.log('[DiarioBienestar] Watchdog ya disparó, ignorando resultado tardío');
                return;
            }

            clearTimeout(watchdog);

            // Ocultar loading
            this.elements.loadingSection.classList.add('hidden');

            // Mostrar resultado
            if (result && result.sentiment) {
                this.currentSentiment = result;
                this.displaySentiment(result);
            } else {
                this.showNotification('No se pudo determinar el sentimiento. Intenta de nuevo.', 'warning');
            }

        } catch (error) {
            clearTimeout(watchdog);
            console.error('[DiarioBienestar] Error en analyzeSentiment:', error);
            this.elements.loadingSection.classList.add('hidden');

            // Si el watchdog no disparó, usar fallback
            if (!watchdogFired) {
                const fallbackResult = SentimentAnalyzer.fallbackAnalysis(this.currentTranscript);
                this.currentSentiment = fallbackResult;
                this.displaySentiment(fallbackResult);
                this.showNotification('Error al analizar. Se usó modo local.', 'warning');
            }
        } finally {
            clearTimeout(watchdog);
            this._analysisPending = false;
            // Garantía absoluta: reactivar botón siempre
            this.elements.btnAnalyze.disabled = false;
            console.log('[DiarioBienestar] Botón Analizar reactivado (finally)');
        }
    }

    /**
     * Ejecuta el análisis de sentimiento (Hugging Face o fallback local)
     * @returns {Promise<Object>} Resultado del análisis
     */
    async _performAnalysis() {
        const apiKey = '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';

        if (navigator.onLine && apiKey !== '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') {
            console.log('[DiarioBienestar] Usando Hugging Face API (online)');
            this.elements.loadingText.textContent = 'Analizando con Hugging Face...';
            this.elements.progressFill.style.width = '50%';

            try {
                const result = await this.analyzer.analyzeWithHuggingFace(this.currentTranscript, apiKey);
                this.elements.progressFill.style.width = '100%';
                console.log('[DiarioBienestar] Resultado de Hugging Face:', result);
                return result;
            } catch (hfError) {
                console.warn('[DiarioBienestar] Hugging Face falló:', hfError.message);
            }
        } else {
            if (!navigator.onLine) {
                console.log('[DiarioBienestar] Sin conexión, usando fallback local');
            } else {
                console.log('[DiarioBienestar] Usando fallback local');
            }
        }

        // Fallback: análisis local por diccionario
        this.elements.loadingText.textContent = 'Analizando localmente...';
        this.elements.progressFill.style.width = '100%';
        return SentimentAnalyzer.fallbackAnalysis(this.currentTranscript);
    }

    /**
     * Muestra el resultado del análisis de sentimiento en la UI
     * Incluye mensaje personalizado según sentimiento + clima, y lectura en voz alta
     */
    displaySentiment(result) {
        this.elements.sentimentSection.classList.remove('hidden');
        this.elements.sentimentEmoji.textContent = result.emoji;
        this.elements.sentimentLabel.textContent = result.description;
        this.elements.sentimentScore.textContent = `Confianza: ${result.confidence}%`;

        // Aplicar clase de color
        this.elements.sentimentResult.className = `sentiment-result sentiment-${result.sentiment}`;

        // Generar y mostrar mensaje personalizado
        const personalizedMessage = this.getPersonalizedMessage(result.sentiment, this.lastWeather || null);
        const existingMsg = this.elements.sentimentResult.querySelector('.personalized-message');
        if (existingMsg) existingMsg.remove();

        const msgElement = document.createElement('p');
        msgElement.className = 'personalized-message';
        msgElement.textContent = personalizedMessage;
        msgElement.style.cssText = `
            margin-top: 1rem;
            padding: 0.75rem 1rem;
            border-radius: 8px;
            font-size: 0.9rem;
            line-height: 1.5;
            font-style: italic;
            background: linear-gradient(135deg, rgba(74, 157, 143, 0.08), rgba(74, 157, 143, 0.03));
            border-left: 3px solid var(--color-primary, #4a9d8f);
            color: var(--color-text, #2c3e50);
        `;
        this.elements.sentimentResult.appendChild(msgElement);

        // Leer el mensaje en voz alta
        this.speakMessage(personalizedMessage, result.sentiment);

        // Mostrar recomendaciones de películas y música
        this.showRecommendations(result.sentiment, this.lastWeather || null);

        // Scroll suave al resultado
        this.elements.sentimentSection.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    /**
     * Genera un mensaje personalizado y único combinando fragmentos aleatorios
     * basados en sentimiento, clima y hora del día
     * @param {string} sentiment - 'positive', 'negative', 'neutral'
     * @param {Object|null} weather - Objeto clima con campo 'condition', o null
     * @returns {string} Mensaje personalizado único
     */
    getPersonalizedMessage(sentiment, weather) {
        const hora = new Date().getHours();
        return this.generarMensaje(sentiment, weather, hora);
    }

    /**
     * Sistema dinámico de generación de mensajes
     * Combina: [saludo] + [contexto clima] + [reflexión sentimiento] + [contexto temporal] + [cierre]
     * @param {string} sentiment - 'positive', 'negative', 'neutral'
     * @param {Object|null} weather - Objeto clima
     * @param {number} hora - Hora actual (0-23)
     * @returns {string} Mensaje generado dinámicamente
     */
    generarMensaje(sentiment, weather, hora) {
        const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

        // --- Determinar tipo de clima ---
        let weatherType = 'neutral';
        if (weather && weather.condition) {
            const condition = weather.condition.toLowerCase();
            const goodKeywords = ['clear', 'sky', 'sun', 'few clouds', 'despejado', 'cielo claro', 'soleado', 'pocas nubes'];
            const badKeywords = ['rain', 'drizzle', 'thunderstorm', 'snow', 'mist', 'fog', 'lluvia', 'llovizna', 'tormenta', 'nieve', 'niebla', 'neblina'];

            if (goodKeywords.some(kw => condition.includes(kw))) {
                weatherType = 'good';
            } else if (badKeywords.some(kw => condition.includes(kw))) {
                weatherType = 'bad';
            }
        }

        // --- Determinar momento del día ---
        let momento;
        if (hora >= 6 && hora < 12) {
            momento = 'mañana';
        } else if (hora >= 12 && hora < 18) {
            momento = 'tarde';
        } else {
            momento = 'noche';
        }

        // --- Fragmentos de SALUDO ---
        const saludos = ['Hoy', 'Este momento', 'Ahora mismo', 'En este instante', 'Justo ahora'];

        // --- Fragmentos de CONTEXTO CLIMA ---
        const contextoClima = {
            good: ['el día está brillante', 'el sol te acompaña', 'el cielo despejado te sonríe', 'la luz del día te abraza', 'el buen clima te rodea'],
            bad: ['el día está gris', 'la lluvia te envuelve', 'el cielo está nublado', 'las nubes cubren el cielo', 'el clima invita a refugiarse'],
            neutral: ['el día está tranquilo', 'el clima está en calma', 'el cielo sin prisas', 'el día fluye suave', 'todo está en pausa']
        };

        // --- Fragmentos de REFLEXIÓN SENTIMIENTO ---
        const reflexiones = {
            positive: ['tu alegría ilumina', 'tu energía es contagiosa', 'tu sonrisa es un regalo', 'tu buen ánimo inspira', 'tu luz interior brilla'],
            negative: ['es válido sentirte así', 'permítete sentir', 'esto también pasará', 'no estás solo en esto', 'date permiso de descansar'],
            neutral: ['a veces la calma es sabia', 'el equilibrio es un arte', 'la tranquilidad tiene su encanto', 'fluir sin prisa es valioso', 'estar en paz es un logro']
        };

        // --- Fragmentos de CONTEXTO TEMPORAL ---
        const temporales = {
            mañana: ['empieza el día con esa energía', 'el amanecer trae nuevas oportunidades', 'la mañana es tuya para aprovechar', 'un nuevo día comienza contigo'],
            tarde: ['la tarde trae su propia magia', 'en esta tarde todo puede mejorar', 'la tarde te invita a respirar', 'aprovecha lo que queda del día'],
            noche: ['la noche te invita a descansar', 'bajo las estrellas todo se ve distinto', 'la noche trae calma y reflexión', 'es hora de soltar el día']
        };

        // --- Fragmentos de CIERRE ---
        const cierres = {
            positive: ['¡Sigue adelante!', '¡Disfruta cada instante!', '¡Eres increíble!', '¡Brillas con luz propia!', '¡El mundo necesita tu alegría!'],
            negative: ['Cuídate mucho.', 'Eres más fuerte de lo que crees.', 'Mañana será otro día.', 'Un abrazo para ti.', 'Respira, todo estará bien.'],
            neutral: ['Sigue tu ritmo.', 'Todo a su tiempo.', 'Disfruta la calma.', 'Estás bien así.', 'La paz interior es un tesoro.']
        };

        // --- Construir mensaje combinando fragmentos ---
        const saludo = pick(saludos);
        const clima = pick(contextoClima[weatherType]);
        const reflexion = pick(reflexiones[sentiment] || reflexiones.neutral);
        const temporal = pick(temporales[momento]);
        const cierre = pick(cierres[sentiment] || cierres.neutral);

        return `${saludo}, ${clima} y ${reflexion}. ${temporal}. ${cierre}`;
    }

    /**
     * Obtiene recomendaciones de películas y música según sentimiento y clima
     * Muestra las recomendaciones en la sección correspondiente
     * @param {string} sentiment - 'positive', 'negative', 'neutral'
     * @param {Object|null} weather - Objeto clima
     */
    async showRecommendations(sentiment, weather) {
        try {
            const section = document.getElementById('recommendations-section');
            const moviesList = document.getElementById('movies-list');
            const musicList = document.getElementById('music-list');

            if (!section || !moviesList || !musicList) {
                console.warn('[DiarioBienestar] Elementos de recomendaciones no encontrados en el DOM');
                return;
            }

            console.log('[DiarioBienestar] Mostrando recomendaciones para sentimiento:', sentiment);
            section.classList.remove('hidden');
            moviesList.innerHTML = '<p class="recommendations-fallback">Cargando películas...</p>';
            musicList.innerHTML = '<p class="recommendations-fallback">Cargando música...</p>';

            // Determinar géneros según sentimiento + clima
            const genres = this.getRecommendedGenres(sentiment, weather);
            console.log('[DiarioBienestar] Géneros recomendados:', genres.movieGenres, '| Mood música:', genres.musicMood);

            // Mostrar recomendaciones de música (con enlaces de búsqueda YouTube)
            const songs = this.getMusicRecommendations(genres.musicMood);
            this.currentSongs = songs.map(s => ({ title: s.title, artist: s.artist, url: s.url }));
            musicList.innerHTML = songs.map(song => this.renderMusicCard(song)).join('');

            // Obtener películas (dinámicas con TMDb si hay conexión)
            let movies = [];
            if (navigator.onLine) {
                try {
                    const tmdbMovies = await this.getMovieRecommendations(genres.movieGenres);
                    if (tmdbMovies.length > 0) {
                        movies = tmdbMovies.map(m => ({
                            title: m.title,
                            year: m.release_date ? m.release_date.split('-')[0] : '',
                            overview: m.overview || '',
                            poster: m.poster_path ? `https://image.tmdb.org/t/p/w300${m.poster_path}` : null
                        }));
                        moviesList.innerHTML = tmdbMovies.map(movie => this.renderMovieCard(movie)).join('');
                        console.log('[DiarioBienestar] Películas obtenidas de TMDb:', movies.map(m => m.title));
                    } else {
                        throw new Error('Sin resultados');
                    }
                } catch (error) {
                    console.warn('[DiarioBienestar] TMDb falló, usando fallback:', error.message);
                    movies = this.getFallbackMoviesData(sentiment);
                    moviesList.innerHTML = this.renderFallbackMovies(sentiment);
                }
            } else {
                console.log('[DiarioBienestar] Sin conexión, usando películas de fallback');
                movies = this.getFallbackMoviesData(sentiment);
                moviesList.innerHTML = this.renderFallbackMovies(sentiment);
            }

            this.currentMovies = movies;

        } catch (error) {
            console.error('[DiarioBienestar] Error en showRecommendations:', error);
        }
    }

    /**
     * Determina géneros de películas y mood de música según sentimiento y clima
     */
    getRecommendedGenres(sentiment, weather) {
        let weatherType = 'neutral';
        if (weather && weather.condition) {
            const condition = weather.condition.toLowerCase();
            const badKeywords = ['rain', 'drizzle', 'thunderstorm', 'snow', 'mist', 'fog', 'lluvia', 'llovizna', 'tormenta', 'nieve', 'niebla'];
            const goodKeywords = ['clear', 'sun', 'despejado', 'soleado', 'pocas nubes'];
            if (goodKeywords.some(kw => condition.includes(kw))) weatherType = 'good';
            else if (badKeywords.some(kw => condition.includes(kw))) weatherType = 'bad';
        }

        let movieGenres, musicMood;

        if (sentiment === 'positive') {
            if (weatherType === 'good') {
                movieGenres = [12, 28]; // Aventura, Acción
                musicMood = 'energetic';
            } else {
                movieGenres = [28, 35]; // Acción, Comedia
                musicMood = 'happy';
            }
        } else if (sentiment === 'negative') {
            // Siempre uplifting para ayudar a levantar el ánimo
            movieGenres = [35, 10751]; // Comedia, Familiar
            musicMood = 'uplifting';
        } else {
            // Neutral
            if (weatherType === 'bad') {
                movieGenres = [18, 10749]; // Drama, Romance
                musicMood = 'calming';
            } else {
                movieGenres = [18, 10749]; // Drama, Romance
                musicMood = 'chill';
            }
        }

        return { movieGenres, musicMood };
    }

    /**
     * Obtiene películas de TMDb por géneros
     * @param {number[]} genres - IDs de géneros de TMDb
     * @returns {Promise<Array>} Lista de películas
     */
    async getMovieRecommendations(genres) {
        const apiKey = '032e9877bc728accc4568e51f2f62142';
        const genreStr = genres.join(',');
        const baseUrl = `https://api.themoviedb.org/3/discover/movie?api_key=${apiKey}&with_genres=${genreStr}&sort_by=popularity.desc&vote_count.gte=100&language=es-ES`;

        // Obtener resultados de 2 páginas para más variedad
        let allResults = [];

        const response1 = await fetch(`${baseUrl}&page=1`);
        if (!response1.ok) {
            throw new Error(`TMDb error: ${response1.status}`);
        }
        const data1 = await response1.json();
        allResults = allResults.concat(data1.results || []);

        // Intentar página 2 para más variedad
        try {
            const response2 = await fetch(`${baseUrl}&page=2`);
            if (response2.ok) {
                const data2 = await response2.json();
                allResults = allResults.concat(data2.results || []);
            }
        } catch (e) {
            // Si page 2 falla, seguir con lo que tenemos
        }

        // Tomar top 20 y elegir 3 aleatorias
        const top = allResults.slice(0, 20);
        const shuffled = top.sort(() => Math.random() - 0.5);
        return shuffled.slice(0, 3);
    }

    /**
     * Renderiza una tarjeta de película
     */
    renderMovieCard(movie) {
        const posterUrl = movie.poster_path
            ? `https://image.tmdb.org/t/p/w300${movie.poster_path}`
            : 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="160" height="200" fill="%23ccc"><rect width="160" height="200"/><text x="50%" y="50%" text-anchor="middle" dy=".3em" font-size="14" fill="%23999">Sin imagen</text></svg>';
        const year = movie.release_date ? movie.release_date.split('-')[0] : '';
        const overview = movie.overview || 'Sin sinopsis disponible.';

        return `
            <div class="movie-card">
                <img src="${posterUrl}" alt="${this.escapeHtml(movie.title)}" loading="lazy" />
                <div class="movie-info">
                    <div class="movie-title">${this.escapeHtml(movie.title)}</div>
                    <div class="movie-year">${year}</div>
                    <div class="movie-overview">${this.escapeHtml(overview)}</div>
                </div>
            </div>
        `;
    }

    /**
     * Películas predefinidas como fallback si TMDb falla
     */
    renderFallbackMovies(sentiment) {
        const movies = this.getFallbackMoviesData(sentiment);
        return movies.map(m => `
            <div class="movie-card">
                <div class="movie-info" style="padding-top:1rem;">
                    <div class="movie-title">${m.title}</div>
                    <div class="movie-year">${m.year}</div>
                    <div class="movie-overview">${m.overview}</div>
                </div>
            </div>
        `).join('') + '<p class="recommendations-fallback" style="margin-top:0.5rem;">Sugerencias predefinidas (API no disponible)</p>';
    }

    /**
     * Devuelve datos de películas de fallback como objetos
     */
    getFallbackMoviesData(sentiment) {
        const fallback = {
            positive: [
                { title: 'Intocable', year: '2011', overview: 'Una amistad que rompe barreras.', poster: null },
                { title: 'Forrest Gump', year: '1994', overview: 'La vida es como una caja de bombones.', poster: null },
                { title: 'Soul', year: '2020', overview: 'Descubre qué te hace especial.', poster: null }
            ],
            negative: [
                { title: 'Coco', year: '2017', overview: 'La familia siempre está contigo.', poster: null },
                { title: 'Up: Una aventura de altura', year: '2009', overview: 'Nunca es tarde para una aventura.', poster: null },
                { title: 'Chef', year: '2014', overview: 'Reinventarse con pasión.', poster: null }
            ],
            neutral: [
                { title: 'Her', year: '2013', overview: 'Reflexión sobre la conexión humana.', poster: null },
                { title: 'Lost in Translation', year: '2003', overview: 'Encontrar significado en lo cotidiano.', poster: null },
                { title: 'Amélie', year: '2001', overview: 'La belleza de las pequeñas cosas.', poster: null }
            ]
        };
        return fallback[sentiment] || fallback.neutral;
    }

    /**
     * Obtiene recomendaciones de música según mood
     * Usa listas predefinidas con enlaces de búsqueda en YouTube (siempre funcionan)
     * @param {string} mood - 'energetic', 'happy', 'uplifting', 'calming', 'chill'
     * @returns {Array} Lista de canciones con título, artista y enlace
     */
    getMusicRecommendations(mood) {
        const library = {
            energetic: [
                { title: "Don't Stop Me Now", artist: 'Queen' },
                { title: 'Uptown Funk', artist: 'Bruno Mars' },
                { title: 'Eye of the Tiger', artist: 'Survivor' },
                { title: 'Levitating', artist: 'Dua Lipa' },
                { title: 'Blinding Lights', artist: 'The Weeknd' },
                { title: 'Titanium', artist: 'David Guetta ft. Sia' },
                { title: 'Dynamite', artist: 'BTS' },
                { title: 'Physical', artist: 'Dua Lipa' },
                { title: 'Thunder', artist: 'Imagine Dragons' },
                { title: 'Moves Like Jagger', artist: 'Maroon 5' }
            ],
            happy: [
                { title: 'Happy', artist: 'Pharrell Williams' },
                { title: 'Walking on Sunshine', artist: 'Katrina & The Waves' },
                { title: 'Good as Hell', artist: 'Lizzo' },
                { title: "Can't Stop the Feeling!", artist: 'Justin Timberlake' },
                { title: 'Shake It Off', artist: 'Taylor Swift' },
                { title: 'Best Day of My Life', artist: 'American Authors' },
                { title: 'On Top of the World', artist: 'Imagine Dragons' },
                { title: 'Good Vibrations', artist: 'The Beach Boys' },
                { title: 'Dancing Queen', artist: 'ABBA' },
                { title: 'Lovely Day', artist: 'Bill Withers' }
            ],
            uplifting: [
                { title: 'Stronger', artist: 'Kelly Clarkson' },
                { title: 'Fight Song', artist: 'Rachel Platten' },
                { title: 'Rise Up', artist: 'Andra Day' },
                { title: 'Three Little Birds', artist: 'Bob Marley' },
                { title: 'Here Comes the Sun', artist: 'The Beatles' },
                { title: 'Beautiful Day', artist: 'U2' },
                { title: 'Brave', artist: 'Sara Bareilles' },
                { title: 'Roar', artist: 'Katy Perry' },
                { title: "Don't Worry Be Happy", artist: 'Bobby McFerrin' },
                { title: 'Lean on Me', artist: 'Bill Withers' }
            ],
            calming: [
                { title: 'Weightless', artist: 'Marconi Union' },
                { title: 'Clair de Lune', artist: 'Debussy' },
                { title: 'Sunset Lover', artist: 'Petit Biscuit' },
                { title: 'Breathe Me', artist: 'Sia' },
                { title: 'Gymnopédie No.1', artist: 'Erik Satie' },
                { title: 'River Flows in You', artist: 'Yiruma' },
                { title: 'Nuvole Bianche', artist: 'Ludovico Einaudi' },
                { title: 'Comptine d\'un autre été', artist: 'Yann Tiersen' },
                { title: 'Opus 23', artist: 'Dustin O\'Halloran' },
                { title: 'A Thousand Years', artist: 'Christina Perri' }
            ],
            chill: [
                { title: 'Intro', artist: 'The xx' },
                { title: 'Midnight City', artist: 'M83' },
                { title: 'Electric Feel', artist: 'MGMT' },
                { title: 'Redbone', artist: 'Childish Gambino' },
                { title: 'Lo-fi Hip Hop Radio', artist: 'Lofi Girl' },
                { title: 'Retrograde', artist: 'James Blake' },
                { title: 'Skinny Love', artist: 'Bon Iver' },
                { title: 'Tadow', artist: 'Masego & FKJ' },
                { title: 'Dreams', artist: 'Fleetwood Mac' },
                { title: 'Space Song', artist: 'Beach House' }
            ]
        };

        const songs = library[mood] || library.chill;
        // Elegir 3 canciones aleatorias y generar enlaces de búsqueda YouTube
        const shuffled = [...songs].sort(() => Math.random() - 0.5);
        return shuffled.slice(0, 3).map(song => ({
            ...song,
            url: `https://www.youtube.com/results?search_query=${encodeURIComponent(song.title + ' ' + song.artist)}`
        }));
    }

    /**
     * Renderiza una tarjeta de canción
     */
    renderMusicCard(song) {
        return `
            <a href="${song.url}" target="_blank" rel="noopener noreferrer" class="music-card">
                <span class="music-icon">🎵</span>
                <div class="music-info">
                    <div class="music-title">${this.escapeHtml(song.title)}</div>
                    <div class="music-artist">${this.escapeHtml(song.artist)}</div>
                </div>
                <span class="music-link">▶ Escuchar</span>
            </a>
        `;
    }

    /**
     * Lee un mensaje en voz alta usando la Web Speech Synthesis API
     * Selecciona voces naturales en español (Google/Microsoft preferidas)
     * Alterna aleatoriamente entre voces disponibles para dar variedad
     * Ajusta velocidad y tono según el sentimiento
     * @param {string} text - Texto a leer
     * @param {string} sentiment - 'positive', 'negative', 'neutral'
     */
    speakMessage(text, sentiment) {
        try {
            if (!window.speechSynthesis) {
                console.log('[DiarioBienestar] SpeechSynthesis no soportado');
                return;
            }

            // Cancelar cualquier lectura previa
            window.speechSynthesis.cancel();

            const utterance = new SpeechSynthesisUtterance(text);
            utterance.lang = 'es-ES';

            // Ajustar rate y pitch según sentimiento
            switch (sentiment) {
                case 'positive':
                    utterance.rate = 1.0;
                    utterance.pitch = 1.1;
                    break;
                case 'negative':
                    utterance.rate = 0.85;
                    utterance.pitch = 0.9;
                    break;
                case 'neutral':
                default:
                    utterance.rate = 0.95;
                    utterance.pitch = 1.0;
                    break;
            }

            utterance.volume = 0.8;

            // Obtener voces disponibles y filtrar las de español
            const allVoices = window.speechSynthesis.getVoices();
            const spanishVoices = allVoices.filter(v => v.lang.startsWith('es'));

            if (spanishVoices.length === 0) {
                console.log('[DiarioBienestar] No se encontraron voces en español, usando voz por defecto');
                console.log('[DiarioBienestar] Ajustes de voz - rate:', utterance.rate, 'pitch:', utterance.pitch, 'sentimiento:', sentiment);
            } else {
                // Preferir voces Google o Microsoft (más naturales)
                const premiumVoices = spanishVoices.filter(v =>
                    v.name.includes('Google') || v.name.includes('Microsoft')
                );

                let selectedVoice;

                if (premiumVoices.length >= 2) {
                    // Elegir aleatoriamente entre voces premium para variedad
                    const randomIndex = Math.floor(Math.random() * premiumVoices.length);
                    selectedVoice = premiumVoices[randomIndex];
                } else if (premiumVoices.length === 1) {
                    selectedVoice = premiumVoices[0];
                } else if (spanishVoices.length >= 2) {
                    // Sin voces premium, elegir aleatoriamente entre las disponibles
                    const randomIndex = Math.floor(Math.random() * spanishVoices.length);
                    selectedVoice = spanishVoices[randomIndex];
                } else {
                    selectedVoice = spanishVoices[0];
                }

                utterance.voice = selectedVoice;
                console.log('[DiarioBienestar] Voz seleccionada:', selectedVoice.name, '| lang:', selectedVoice.lang, '| rate:', utterance.rate, '| pitch:', utterance.pitch, '| sentimiento:', sentiment);
            }

            utterance.onstart = () => {
                console.log('[DiarioBienestar] Voz activada - leyendo mensaje personalizado');
            };

            utterance.onerror = (event) => {
                console.warn('[DiarioBienestar] Error en síntesis de voz:', event.error);
            };

            window.speechSynthesis.speak(utterance);

        } catch (error) {
            console.warn('[DiarioBienestar] Error al activar voz:', error.message);
            // No interferir con la app si falla
        }
    }

    /**
     * Guarda la entrada actual en el diario
     * Guardado inmediato sin esperar clima. El clima se agrega en segundo plano.
     */
    async saveEntry() {
        if (!this.currentTranscript || !this.currentSentiment) {
            this.showNotification('No hay datos para guardar.', 'warning');
            return;
        }

        try {
            this.elements.btnSave.disabled = true;

            // Paso 1: Guardar inmediatamente sin clima (rápido, < 1 segundo)
            const entryId = await this.db.saveEntry({
                text: this.currentTranscript,
                sentiment: this.currentSentiment.sentiment,
                emoji: this.currentSentiment.emoji,
                description: this.currentSentiment.description,
                confidence: this.currentSentiment.confidence,
                weather: null,
                movies: this.currentMovies || null,
                songs: this.currentSongs || null
            });

            console.log('[DiarioBienestar] Entrada guardada rápidamente. ID:', entryId);
            this.showNotification('¡Entrada guardada exitosamente! 🎉', 'success');

            // Recargar historial y limpiar UI inmediatamente
            await this.loadHistory();
            this.resetState();

            // Paso 2: Obtener clima en segundo plano y actualizar la entrada
            if (navigator.onLine) {
                this.fetchWeatherAndUpdate(entryId);
            } else {
                console.log('[DiarioBienestar] Sin conexión, se omite el clima');
            }

        } catch (error) {
            this.showNotification('Error al guardar: ' + error.message, 'error');
            this.elements.btnSave.disabled = false;
        }
    }

    /**
     * Obtiene el clima en segundo plano y actualiza la entrada en IndexedDB
     * No bloquea la UI ni muestra notificaciones adicionales
     * @param {number} entryId - ID de la entrada a actualizar
     */
    async fetchWeatherAndUpdate(entryId) {
        try {
            let weather = null;

            // Paso 1: Intentar geolocalización GPS
            let usedGPS = false;
            try {
                console.log('[DiarioBienestar] [Background] Intentando GPS...');
                const coords = await this.getLocation();
                console.log('[DiarioBienestar] [Background] GPS exitoso - lat:', coords.lat, 'lon:', coords.lon);
                const gpsWeather = await this.getWeather(coords.lat, coords.lon);

                const invalidCities = ['las palmas', 'las palmas de gran canaria'];
                if (invalidCities.includes(gpsWeather.city.toLowerCase())) {
                    console.log('[DiarioBienestar] [Background] Ciudad GPS inválida ("' + gpsWeather.city + '"), descartando.');
                } else {
                    weather = gpsWeather;
                    usedGPS = true;
                    console.log('[DiarioBienestar] [Background] Clima por GPS:', weather.city, weather.temperature + '°C', weather.condition);
                }
            } catch (geoError) {
                console.log('[DiarioBienestar] [Background] Fallo GPS:', geoError.message);
            }

            // Paso 2: Fallback IP
            if (!usedGPS) {
                try {
                    console.log('[DiarioBienestar] [Background] Usando IP como fallback...');
                    const locationByIP = await this.getLocationByIP();
                    if (locationByIP && locationByIP.city) {
                        weather = await this.getWeatherByCity(locationByIP.city);
                        console.log('[DiarioBienestar] [Background] Clima por IP:', weather.city, weather.temperature + '°C', weather.condition);
                    } else {
                        console.log('[DiarioBienestar] [Background] IP no devolvió ciudad válida.');
                    }
                } catch (ipError) {
                    console.log('[DiarioBienestar] [Background] Fallo IP:', ipError.message);
                }
            }

            // Actualizar entrada con clima si se obtuvo
            if (weather) {
                await this.db.updateEntry(entryId, { weather: weather });
                this.lastWeather = weather;
                console.log('[DiarioBienestar] [Background] Entrada actualizada con clima:', weather.city, weather.temperature + '°C');
                // Recargar historial silenciosamente para mostrar el clima
                await this.loadHistory();
            } else {
                console.log('[DiarioBienestar] [Background] No se pudo obtener clima. Entrada queda sin clima.');
            }

        } catch (error) {
            console.warn('[DiarioBienestar] [Background] Error al obtener/actualizar clima:', error.message);
        }
    }

    /**
     * Obtiene la ubicación del usuario por su dirección IP
     * Intenta ipapi.co primero, luego ip-api.com como fallback
     * @returns {Promise<{city: string, region: string, country: string}|null>}
     */
    async getLocationByIP() {
        // Intento 1: ipapi.co
        try {
            const response = await fetch('https://ipapi.co/json/', { signal: AbortSignal.timeout(5000) });
            if (response.ok) {
                const data = await response.json();
                if (data.city) {
                    return {
                        city: data.city,
                        region: data.region || '',
                        country: data.country_name || data.country || ''
                    };
                }
            }
        } catch (error) {
            console.warn('[DiarioBienestar] ipapi.co falló:', error.message);
        }

        // Intento 2: ip-api.com (fallback)
        try {
            const response = await fetch('http://ip-api.com/json/?fields=city,regionName,country', { signal: AbortSignal.timeout(5000) });
            if (response.ok) {
                const data = await response.json();
                if (data.city) {
                    return {
                        city: data.city,
                        region: data.regionName || '',
                        country: data.country || ''
                    };
                }
            }
        } catch (error) {
            console.warn('[DiarioBienestar] ip-api.com falló:', error.message);
        }

        // Si ambos fallan
        console.warn('[DiarioBienestar] No se pudo determinar la ubicación por IP');
        return null;
    }

    /**
     * Obtiene el clima usando el nombre de la ciudad
     * @param {string} city - Nombre de la ciudad
     * @returns {Promise<{temperature: number, condition: string, humidity: number, icon: string, city: string}>}
     */
    async getWeatherByCity(city) {
        const apiKey = 'd44d33ea7bc11e9f9540a999227723cd';
        const url = `https://api.openweathermap.org/data/2.5/weather?q=${encodeURIComponent(city)}&units=metric&lang=es&appid=${apiKey}`;

        console.log('[DiarioBienestar] Consultando clima por ciudad:', city);

        const response = await fetch(url);

        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(`Error de API del clima (por ciudad): ${response.status} - ${errorText}`);
        }

        const data = await response.json();
        console.log('[DiarioBienestar] Respuesta OpenWeatherMap (ciudad):', data.name, '| Temp:', data.main.temp);

        return {
            temperature: Math.round(data.main.temp),
            condition: data.weather[0].description,
            humidity: data.main.humidity,
            icon: data.weather[0].icon,
            city: data.name
        };
    }

    /**
     * Obtiene la ubicación del usuario usando la API de Geolocalización
     * @returns {Promise<{lat: number, lon: number}>} Coordenadas
     */
    getLocation() {
        return new Promise((resolve, reject) => {
            if (!navigator.geolocation) {
                reject(new Error('Geolocalización no soportada por el navegador.'));
                return;
            }

            navigator.geolocation.getCurrentPosition(
                (position) => {
                    const coords = {
                        lat: position.coords.latitude,
                        lon: position.coords.longitude
                    };
                    console.log('[DiarioBienestar] Coordenadas obtenidas:', coords.lat, coords.lon, '| Precisión:', position.coords.accuracy, 'm');
                    resolve(coords);
                },
                (error) => {
                    let message = '';
                    switch (error.code) {
                        case error.PERMISSION_DENIED:
                            message = 'Permiso de ubicación denegado.';
                            break;
                        case error.POSITION_UNAVAILABLE:
                            message = 'Ubicación no disponible.';
                            break;
                        case error.TIMEOUT:
                            message = 'Tiempo de espera agotado para obtener ubicación.';
                            break;
                        default:
                            message = 'Error desconocido de geolocalización.';
                    }
                    console.warn('[DiarioBienestar] Error de geolocalización:', message, '| Código:', error.code);
                    reject(new Error(message));
                },
                {
                    enableHighAccuracy: true,
                    timeout: 15000,
                    maximumAge: 0 // Siempre obtener ubicación fresca (sin cache)
                }
            );
        });
    }

    /**
     * Obtiene el clima actual usando la API de OpenWeatherMap
     * @param {number} lat - Latitud
     * @param {number} lon - Longitud
     * @returns {Promise<{temperature: number, condition: string, humidity: number, icon: string, city: string}>}
     */
    async getWeather(lat, lon) {
        const apiKey = 'd44d33ea7bc11e9f9540a999227723cd';
        const url = `https://api.openweathermap.org/data/2.5/weather?lat=${lat}&lon=${lon}&units=metric&lang=es&appid=${apiKey}`;

        console.log('[DiarioBienestar] Consultando clima para lat:', lat, 'lon:', lon);

        const response = await fetch(url);

        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(`Error de API del clima: ${response.status} - ${errorText}`);
        }

        const data = await response.json();
        console.log('[DiarioBienestar] Respuesta OpenWeatherMap - Ciudad:', data.name, '| Coord API:', data.coord?.lat, data.coord?.lon);

        return {
            temperature: Math.round(data.main.temp),
            condition: data.weather[0].description,
            humidity: data.main.humidity,
            icon: data.weather[0].icon,
            city: data.name
        };
    }

    /**
     * Carga y muestra el historial de entradas
     */
    async loadHistory() {
        try {
            const entries = await this.db.getAllEntries(30);

            if (entries.length === 0) {
                this.elements.historyList.innerHTML = '<p class="placeholder-text">Aún no hay entradas. ¡Graba tu primera nota de bienestar!</p>';
                this.updateCharts([]);
                return;
            }

            this.elements.historyList.innerHTML = entries.map(entry => this.renderHistoryEntry(entry)).join('');

            // Vincular botones de eliminar
            this.elements.historyList.querySelectorAll('.btn-delete').forEach(btn => {
                btn.addEventListener('click', async (e) => {
                    const id = Number(e.currentTarget.dataset.id);
                    await this.deleteEntry(id);
                });
            });

            // Actualizar gráficos
            this.updateCharts(entries);

        } catch (error) {
            console.error('Error al cargar historial:', error);
            this.elements.historyList.innerHTML = '<p class="placeholder-text">Error al cargar el historial.</p>';
        }
    }

    /**
     * Actualiza los gráficos de evolución del ánimo
     * @param {Array} entries - Entradas del historial (más recientes primero)
     */
    updateCharts(entries) {
        const chartEmpty = document.getElementById('chart-empty');
        const lineCanvas = document.getElementById('mood-line-chart');
        const pieCanvas = document.getElementById('mood-pie-chart');

        if (!lineCanvas || !pieCanvas) return;

        // Verificar que Chart.js esté disponible
        if (typeof Chart === 'undefined') {
            console.warn('[DiarioBienestar] Chart.js no disponible, omitiendo gráficos');
            if (chartEmpty) {
                chartEmpty.textContent = 'Gráficos no disponibles (cargando librería...)';
                chartEmpty.classList.remove('hidden');
            }
            return;
        }

        // Necesitamos al menos 2 entradas para mostrar evolución
        if (entries.length < 2) {
            if (chartEmpty) {
                chartEmpty.textContent = 'Necesitas al menos 2 entradas para ver tu evolución.';
                chartEmpty.classList.remove('hidden');
            }
            lineCanvas.classList.add('hidden');
            pieCanvas.classList.add('hidden');
            return;
        }

        if (chartEmpty) {
            if (entries.length > 10) {
                chartEmpty.textContent = 'Mostrando las últimas 10 entradas.';
                chartEmpty.classList.remove('hidden');
            } else {
                chartEmpty.classList.add('hidden');
            }
        }
        lineCanvas.classList.remove('hidden');

        // Limitar a las últimas 10 entradas para el gráfico de línea
        const last10 = entries.slice(0, 10);
        // Invertir para orden cronológico (más antigua a más reciente)
        const chronological = [...last10].reverse();

        try {
            this.renderLineChart(lineCanvas, chronological);
            // El pie chart usa TODAS las entradas para distribución global
            this.renderPieChart(pieCanvas, entries);
            this.bindChartTabs();
        } catch (chartError) {
            console.warn('[DiarioBienestar] Error al renderizar gráficos:', chartError.message);
        }
    }

    /**
     * Renderiza el gráfico de línea de tiempo
     */
    renderLineChart(canvas, entries) {
        // Destruir chart anterior si existe
        if (this.lineChart) {
            this.lineChart.destroy();
        }

        const labels = entries.map(e => {
            const d = new Date(e.date);
            return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
        });

        // Convertir sentimiento a valor numérico: positive=1, neutral=0, negative=-1
        const data = entries.map(e => {
            if (e.sentiment === 'positive') return 1;
            if (e.sentiment === 'negative') return -1;
            return 0;
        });

        // Colores por punto
        const pointColors = entries.map(e => {
            if (e.sentiment === 'positive') return '#27ae60';
            if (e.sentiment === 'negative') return '#e74c3c';
            return '#7f8c8d';
        });

        this.lineChart = new Chart(canvas, {
            type: 'line',
            data: {
                labels,
                datasets: [{
                    label: 'Estado de ánimo',
                    data,
                    borderColor: '#4a9d8f',
                    backgroundColor: 'rgba(74, 157, 143, 0.1)',
                    pointBackgroundColor: pointColors,
                    pointBorderColor: pointColors,
                    pointRadius: 6,
                    pointHoverRadius: 8,
                    borderWidth: 2,
                    tension: 0.3,
                    fill: true
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        callbacks: {
                            label: (context) => {
                                const value = context.raw;
                                if (value === 1) return 'Positivo 😊';
                                if (value === -1) return 'Negativo 😔';
                                return 'Neutral 😌';
                            }
                        }
                    }
                },
                scales: {
                    y: {
                        min: -1.5,
                        max: 1.5,
                        ticks: {
                            stepSize: 1,
                            callback: (value) => {
                                if (value === 1) return '😊';
                                if (value === 0) return '😌';
                                if (value === -1) return '😔';
                                return '';
                            }
                        },
                        grid: {
                            color: 'rgba(0,0,0,0.05)'
                        }
                    },
                    x: {
                        grid: { display: false },
                        ticks: {
                            maxRotation: 45,
                            font: { size: 10 }
                        }
                    }
                }
            }
        });
    }

    /**
     * Renderiza el gráfico de pastel (distribución)
     */
    renderPieChart(canvas, entries) {
        if (this.pieChart) {
            this.pieChart.destroy();
        }

        const counts = { positive: 0, neutral: 0, negative: 0 };
        entries.forEach(e => {
            if (counts[e.sentiment] !== undefined) counts[e.sentiment]++;
        });

        this.pieChart = new Chart(canvas, {
            type: 'doughnut',
            data: {
                labels: ['Positivo 😊', 'Neutral 😌', 'Negativo 😔'],
                datasets: [{
                    data: [counts.positive, counts.neutral, counts.negative],
                    backgroundColor: ['#27ae60', '#7f8c8d', '#e74c3c'],
                    borderWidth: 2,
                    borderColor: '#ffffff'
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        position: 'bottom',
                        labels: {
                            padding: 15,
                            font: { size: 12 }
                        }
                    }
                }
            }
        });
    }

    /**
     * Vincula los tabs de los gráficos
     */
    bindChartTabs() {
        const tabLine = document.getElementById('tab-line');
        const tabPie = document.getElementById('tab-pie');
        const lineCanvas = document.getElementById('mood-line-chart');
        const pieCanvas = document.getElementById('mood-pie-chart');

        if (!tabLine || !tabPie) return;

        // Evitar duplicar listeners
        if (this._chartTabsBound) return;
        this._chartTabsBound = true;

        tabLine.addEventListener('click', () => {
            tabLine.classList.add('active');
            tabPie.classList.remove('active');
            lineCanvas.classList.remove('hidden');
            pieCanvas.classList.add('hidden');
        });

        tabPie.addEventListener('click', () => {
            tabPie.classList.add('active');
            tabLine.classList.remove('active');
            pieCanvas.classList.remove('hidden');
            lineCanvas.classList.add('hidden');
        });
    }

    /**
     * Renderiza una entrada del historial como HTML
     * Incluye datos del clima si están disponibles
     */
    renderHistoryEntry(entry) {
        const date = new Date(entry.date);
        const formattedDate = date.toLocaleDateString('es-ES', {
            weekday: 'long',
            year: 'numeric',
            month: 'long',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        });

        const truncatedText = entry.text.length > 150
            ? entry.text.substring(0, 150) + '...'
            : entry.text;

        // Renderizar clima si existe
        let weatherHtml = '';
        if (entry.weather) {
            const iconUrl = `https://openweathermap.org/img/wn/${entry.weather.icon}.png`;
            weatherHtml = `
                <div class="history-weather" style="display:flex;align-items:center;gap:0.35rem;margin-top:0.35rem;font-size:0.75rem;color:#6b7b8d;">
                    <img src="${iconUrl}" alt="${this.escapeHtml(entry.weather.condition)}" style="width:24px;height:24px;" />
                    <span>${entry.weather.temperature}°C</span>
                    <span>· ${this.escapeHtml(entry.weather.condition)}</span>
                    <span>· ${this.escapeHtml(entry.weather.city)}</span>
                </div>
            `;
        }

        // Renderizar recomendaciones si existen
        let recsHtml = '';
        if (entry.movies && entry.movies.length > 0) {
            const movieTitles = entry.movies.map(m => this.escapeHtml(m.title)).join(', ');
            recsHtml += `<div style="font-size:0.7rem;color:#6b7b8d;margin-top:0.3rem;">🎬 ${movieTitles}</div>`;
        }
        if (entry.songs && entry.songs.length > 0) {
            const songList = entry.songs.map(s => `${this.escapeHtml(s.title)} (${this.escapeHtml(s.artist)})`).join(', ');
            recsHtml += `<div style="font-size:0.7rem;color:#6b7b8d;margin-top:0.2rem;">🎵 ${songList}</div>`;
        }

        return `
            <div class="history-entry" data-id="${entry.id}">
                <div class="history-emoji">${entry.emoji}</div>
                <div class="history-content">
                    <div class="history-date">${formattedDate}</div>
                    <div class="history-text">${this.escapeHtml(truncatedText)}</div>
                    <span class="history-sentiment ${entry.sentiment}">${entry.description}</span>
                    ${weatherHtml}
                    ${recsHtml}
                </div>
                <div class="history-actions">
                    <button class="btn-delete" data-id="${entry.id}" aria-label="Eliminar entrada" title="Eliminar">🗑️</button>
                </div>
            </div>
        `;
    }

    /**
     * Elimina una entrada del historial
     */
    async deleteEntry(id) {
        if (!confirm('¿Estás seguro de que quieres eliminar esta entrada?')) return;

        try {
            await this.db.deleteEntry(id);
            await this.loadHistory();
            this.showNotification('Entrada eliminada.', 'success');
        } catch (error) {
            this.showNotification('Error al eliminar: ' + error.message, 'error');
        }
    }

    /**
     * Reinicia el estado de la UI de grabación
     */
    resetRecordingUI() {
        this.elements.btnRecord.disabled = false;
        this.elements.btnStop.disabled = true;
        this.elements.recordingStatus.classList.add('hidden');
        this.elements.timer.classList.add('hidden');
    }

    /**
     * Reinicia todo el estado después de guardar
     */
    resetState() {
        this.currentTranscript = '';
        this.currentSentiment = null;
        this.currentMovies = null;
        this.currentSongs = null;
        this.elements.transcriptionSection.classList.add('hidden');
        this.elements.sentimentSection.classList.add('hidden');
        document.getElementById('recommendations-section').classList.add('hidden');
        this.elements.transcriptionText.innerHTML = '<p class="placeholder-text">Tu texto aparecerá aquí...</p>';
        this.elements.btnAnalyze.disabled = true;
        this.elements.btnSave.disabled = false;
        this.resetRecordingUI();
    }

    /**
     * Muestra una notificación temporal al usuario
     */
    showNotification(message, type = 'info') {
        // Remover notificación existente si hay una
        const existing = document.querySelector('.notification');
        if (existing) existing.remove();

        const notification = document.createElement('div');
        notification.className = `notification notification-${type}`;
        notification.textContent = message;
        notification.style.cssText = `
            position: fixed;
            top: 1rem;
            left: 50%;
            transform: translateX(-50%);
            padding: 0.75rem 1.5rem;
            border-radius: 8px;
            font-size: 0.9rem;
            font-weight: 500;
            z-index: 1000;
            max-width: 90%;
            text-align: center;
            animation: slideDown 0.3s ease;
            font-family: var(--font-family);
            box-shadow: 0 4px 12px rgba(0,0,0,0.15);
        `;

        // Colores por tipo
        const colors = {
            success: { bg: '#d4edda', color: '#155724', border: '#c3e6cb' },
            error: { bg: '#f8d7da', color: '#721c24', border: '#f5c6cb' },
            warning: { bg: '#fff3cd', color: '#856404', border: '#ffc107' },
            info: { bg: '#d1ecf1', color: '#0c5460', border: '#bee5eb' }
        };

        const colorSet = colors[type] || colors.info;
        notification.style.backgroundColor = colorSet.bg;
        notification.style.color = colorSet.color;
        notification.style.border = `1px solid ${colorSet.border}`;

        document.body.appendChild(notification);

        // Auto-remover después de 4 segundos
        setTimeout(() => {
            notification.style.opacity = '0';
            notification.style.transition = 'opacity 0.3s ease';
            setTimeout(() => notification.remove(), 300);
        }, 4000);
    }

    /**
     * Escapa HTML para prevenir XSS
     */
    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }
}

// Agregar animación de entrada para notificaciones
const style = document.createElement('style');
style.textContent = `
    @keyframes slideDown {
        from {
            opacity: 0;
            transform: translateX(-50%) translateY(-10px);
        }
        to {
            opacity: 1;
            transform: translateX(-50%) translateY(0);
        }
    }
`;
document.head.appendChild(style);

// Inicializar la aplicación cuando el DOM esté listo
document.addEventListener('DOMContentLoaded', () => {
    console.log('[DiarioBienestar] DOMContentLoaded disparado');
    new DiarioBienestar();
});
