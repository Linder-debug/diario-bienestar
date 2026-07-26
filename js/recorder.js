/**
 * Módulo de grabación de audio
 * Usa MediaRecorder API para capturar audio del micrófono del navegador
 */

export class AudioRecorder {
    constructor() {
        this.mediaRecorder = null;
        this.audioChunks = [];
        this.stream = null;
        this.isRecording = false;
        this.startTime = null;
        this.timerInterval = null;
        this.onTimerUpdate = null;
    }

    /**
     * Verifica si el navegador soporta grabación de audio
     */
    static isSupported() {
        return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
    }

    /**
     * Solicita permisos y prepara el stream de audio
     */
    async requestPermission() {
        try {
            this.stream = await navigator.mediaDevices.getUserMedia({
                audio: {
                    echoCancellation: true,
                    noiseSuppression: true,
                    autoGainControl: true
                }
            });
            return true;
        } catch (error) {
            console.error('Error al acceder al micrófono:', error);
            if (error.name === 'NotAllowedError') {
                throw new Error('Permiso de micrófono denegado. Por favor, permite el acceso al micrófono.');
            } else if (error.name === 'NotFoundError') {
                throw new Error('No se encontró un micrófono. Conecta uno e intenta de nuevo.');
            } else {
                throw new Error('Error al acceder al micrófono: ' + error.message);
            }
        }
    }

    /**
     * Inicia la grabación de audio
     */
    async start() {
        if (this.isRecording) return;

        if (!this.stream) {
            await this.requestPermission();
        }

        this.audioChunks = [];

        const mimeType = this.getSupportedMimeType();
        const options = mimeType ? { mimeType } : {};

        this.mediaRecorder = new MediaRecorder(this.stream, options);

        this.mediaRecorder.ondataavailable = (event) => {
            if (event.data.size > 0) {
                this.audioChunks.push(event.data);
            }
        };

        this.mediaRecorder.start(100); // Recopilar datos cada 100ms
        this.isRecording = true;
        this.startTime = Date.now();
        this.startTimer();
    }

    /**
     * Detiene la grabación y devuelve el blob de audio
     */
    stop() {
        return new Promise((resolve) => {
            if (!this.isRecording || !this.mediaRecorder) {
                resolve(null);
                return;
            }

            this.mediaRecorder.onstop = () => {
                const mimeType = this.mediaRecorder.mimeType || 'audio/webm';
                const audioBlob = new Blob(this.audioChunks, { type: mimeType });
                this.isRecording = false;
                this.stopTimer();
                resolve(audioBlob);
            };

            this.mediaRecorder.stop();
        });
    }

    /**
     * Libera los recursos del stream
     */
    release() {
        this.stopTimer();
        if (this.stream) {
            this.stream.getTracks().forEach(track => track.stop());
            this.stream = null;
        }
        this.mediaRecorder = null;
        this.audioChunks = [];
        this.isRecording = false;
    }

    /**
     * Obtiene el tipo MIME soportado por el navegador
     */
    getSupportedMimeType() {
        const types = [
            'audio/webm;codecs=opus',
            'audio/webm',
            'audio/ogg;codecs=opus',
            'audio/mp4'
        ];

        for (const type of types) {
            if (MediaRecorder.isTypeSupported(type)) {
                return type;
            }
        }
        return null;
    }

    /**
     * Inicia el temporizador de grabación
     */
    startTimer() {
        this.timerInterval = setInterval(() => {
            if (this.onTimerUpdate && this.startTime) {
                const elapsed = Date.now() - this.startTime;
                const seconds = Math.floor(elapsed / 1000) % 60;
                const minutes = Math.floor(elapsed / 60000);
                const formatted = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
                this.onTimerUpdate(formatted);
            }
        }, 1000);
    }

    /**
     * Detiene el temporizador
     */
    stopTimer() {
        if (this.timerInterval) {
            clearInterval(this.timerInterval);
            this.timerInterval = null;
        }
    }

    /**
     * Obtiene la duración de la grabación actual en segundos
     */
    getDuration() {
        if (!this.startTime) return 0;
        return Math.floor((Date.now() - this.startTime) / 1000);
    }
}
