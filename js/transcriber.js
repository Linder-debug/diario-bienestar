/**
 * Módulo de transcripción de voz a texto
 * Usa MoonshineJS para reconocimiento offline (primario)
 * Fallback a Web Speech API si MoonshineJS no está disponible
 */

// MoonshineJS se importa dinámicamente para no bloquear la carga
let Moonshine = null;
let moonshineLoaded = false;
let moonshineLoading = false;

async function loadMoonshine() {
    if (moonshineLoaded) return Moonshine;
    if (moonshineLoading) {
        // Esperar a que termine de cargar
        while (moonshineLoading) {
            await new Promise(r => setTimeout(r, 100));
        }
        return Moonshine;
    }

    moonshineLoading = true;
    try {
        Moonshine = await import('https://cdn.jsdelivr.net/npm/@moonshine-ai/moonshine-js@latest/dist/moonshine.min.js');
        moonshineLoaded = true;
        console.log('[Transcriber] MoonshineJS cargado correctamente');
    } catch (error) {
        console.warn('[Transcriber] No se pudo cargar MoonshineJS:', error.message);
        Moonshine = null;
    }
    moonshineLoading = false;
    return Moonshine;
}

export class SpeechTranscriber {
    constructor() {
        this.recognition = null;
        this.moonshineTranscriber = null;
        this.useMoonshine = false;
        this.isListening = false;
        this.transcript = '';
        this.interimTranscript = '';
        this.onResult = null;
        this.onInterim = null;
        this.onEnd = null;
        this.onError = null;
    }

    /**
     * Verifica si hay algún motor de reconocimiento disponible
     * MoonshineJS funciona en cualquier navegador moderno con WebAssembly
     */
    static isSupported() {
        // Si hay WebAssembly (para MoonshineJS) o Web Speech API nativa
        return !!(window.WebAssembly) || !!(window.SpeechRecognition || window.webkitSpeechRecognition);
    }

    /**
     * Inicializa el reconocimiento de voz
     * Intenta usar MoonshineJS primero (offline), fallback a Web Speech API
     */
    async init(lang = 'es-ES') {
        this.lang = lang;

        // Forzar Web Speech API para español (MoonshineJS desactivado)
        const hasWebSpeech = !!(window.SpeechRecognition || window.webkitSpeechRecognition);

        if (hasWebSpeech) {
            this.useMoonshine = false;
            console.log('[Transcriber] Inicializando Web Speech API para:', lang);
            this._initWebSpeech(lang);
        } else {
            throw new Error('Tu navegador no soporta reconocimiento de voz. Usa Chrome o Edge.');
        }
    }

    /**
     * Inicializa MoonshineJS MicrophoneTranscriber
     */
    _initMoonshine(ms) {
        try {
            this.moonshineTranscriber = new ms.MicrophoneTranscriber(
                'model/tiny', // Modelo más rápido y ligero
                {
                    onTranscriptionCommitted: (text) => {
                        if (text && text.trim()) {
                            this.transcript += (this.transcript ? ' ' : '') + text.trim();
                            if (this.onResult) {
                                this.onResult(this.transcript);
                            }
                        }
                    },
                    onTranscriptionUpdated: (text) => {
                        this.interimTranscript = text || '';
                        if (this.onInterim) {
                            this.onInterim(this.transcript + (text ? ' ' + text : ''));
                        }
                    }
                },
                false // Streaming mode (actualización continua)
            );
        } catch (error) {
            console.warn('[Transcriber] Error al crear MoonshineTranscriber:', error.message);
            // Fallback a Web Speech
            this.useMoonshine = false;
            this._initWebSpeech(this.lang);
        }
    }

    /**
     * Inicializa la Web Speech API nativa (fallback)
     */
    _initWebSpeech(lang) {
        const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

        if (!SpeechRecognition) {
            throw new Error('Tu navegador no soporta reconocimiento de voz.');
        }

        this.recognition = new SpeechRecognition();
        this.recognition.lang = lang;
        this.recognition.continuous = true;
        this.recognition.interimResults = true;
        this.recognition.maxAlternatives = 1;

        console.log('[Transcriber] Web Speech API iniciada con lang:', this.recognition.lang);

        this.recognition.onresult = (event) => {
            let interim = '';
            let final = '';

            for (let i = event.resultIndex; i < event.results.length; i++) {
                const result = event.results[i];
                if (result.isFinal) {
                    final += result[0].transcript;
                } else {
                    interim += result[0].transcript;
                }
            }

            if (final) {
                this.transcript += final;
                console.log('[Transcriber] Resultado final recibido:', final);
                if (this.onResult) {
                    this.onResult(this.transcript);
                }
            }

            if (interim) {
                console.log('[Transcriber] Resultado interim:', interim);
            }

            this.interimTranscript = interim;
            if (this.onInterim) {
                this.onInterim(this.transcript + interim);
            }
        };

        this.recognition.onerror = (event) => {
            console.error('[Transcriber] Error Web Speech:', event.error);
            if (this.onError) {
                let message = '';
                switch (event.error) {
                    case 'no-speech':
                        message = 'No se detectó voz. Intenta hablar más fuerte.';
                        break;
                    case 'audio-capture':
                        message = 'No se pudo capturar audio. Verifica tu micrófono.';
                        break;
                    case 'not-allowed':
                        message = 'Permiso de micrófono denegado.';
                        break;
                    case 'network':
                        message = 'Error de red. Se necesita conexión para Web Speech API.';
                        break;
                    default:
                        message = `Error de reconocimiento: ${event.error}`;
                }
                this.onError(message);
            }
        };

        this.recognition.onend = () => {
            this.isListening = false;
            if (this.onEnd) {
                this.onEnd(this.transcript);
            }
        };
    }

    /**
     * Inicia el reconocimiento de voz
     */
    async start() {
        this.transcript = '';
        this.interimTranscript = '';
        this.isListening = true;

        if (this.useMoonshine && this.moonshineTranscriber) {
            try {
                await this.moonshineTranscriber.start();
                console.log('[Transcriber] MoonshineJS escuchando...');
            } catch (error) {
                console.warn('[Transcriber] Error al iniciar Moonshine:', error.message);
                if (this.onError) {
                    this.onError('Error al iniciar reconocimiento offline: ' + error.message);
                }
            }
        } else if (this.recognition) {
            try {
                this.recognition.start();
            } catch (error) {
                if (error.name === 'InvalidStateError') {
                    this.recognition.stop();
                    setTimeout(() => {
                        this.recognition.start();
                    }, 100);
                } else {
                    throw error;
                }
            }
        }
    }

    /**
     * Detiene el reconocimiento de voz
     */
    stop() {
        if (this.useMoonshine && this.moonshineTranscriber) {
            try {
                this.moonshineTranscriber.stop();
            } catch (e) {
                console.warn('[Transcriber] Error al detener Moonshine:', e.message);
            }
        } else if (this.recognition && this.isListening) {
            this.recognition.stop();
        }
        this.isListening = false;
        return this.transcript;
    }

    /**
     * Reinicia la transcripción
     */
    reset() {
        this.transcript = '';
        this.interimTranscript = '';
    }

    /**
     * Obtiene la transcripción completa actual
     */
    getTranscript() {
        return this.transcript.trim();
    }

    /**
     * Indica si se está usando MoonshineJS (offline) o Web Speech API
     */
    getEngine() {
        return this.useMoonshine ? 'moonshine' : 'webspeech';
    }
}
