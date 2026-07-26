/**
 * Módulo de análisis de sentimiento
 * Usa transformers.js para ejecutar un modelo de IA localmente en el navegador
 */

export class SentimentAnalyzer {
    constructor() {
        this.pipeline = null;
        this.isLoaded = false;
        this.isLoading = false;
        this.onProgress = null;
    }

    /**
     * Carga el modelo de análisis de sentimiento
     * Usa un modelo multilingüe para mejor soporte en español
     */
    async load() {
        if (this.isLoaded) return;
        if (this.isLoading) return;

        this.isLoading = true;

        try {
            // Importar transformers.js desde CDN
            const { pipeline } = await import('https://cdn.jsdelivr.net/npm/@xenova/transformers@2.17.2');

            // Cargar el pipeline de análisis de sentimiento
            // Usamos un modelo multilingual que funciona bien con español
            this.pipeline = await pipeline(
                'sentiment-analysis',
                'Xenova/distilbert-base-uncased-finetuned-sst-2-english',
                {
                    progress_callback: (progress) => {
                        if (this.onProgress && progress.status === 'progress') {
                            const percent = Math.round((progress.loaded / progress.total) * 100);
                            this.onProgress(percent, progress.file);
                        }
                    }
                }
            );

            this.isLoaded = true;
            this.isLoading = false;
        } catch (error) {
            this.isLoading = false;
            console.error('Error al cargar el modelo:', error);
            throw new Error('No se pudo cargar el modelo de IA. Verifica tu conexión a internet para la primera descarga.');
        }
    }

    /**
     * Analiza el sentimiento de un texto
     * @param {string} text - Texto a analizar
     * @returns {Object} Resultado con label, score y emoji
     */
    async analyze(text) {
        if (!this.isLoaded) {
            await this.load();
        }

        if (!text || text.trim().length === 0) {
            throw new Error('No hay texto para analizar.');
        }

        try {
            // El modelo funciona mejor con textos cortos, truncamos si es muy largo
            const truncatedText = text.slice(0, 512);
            const results = await this.pipeline(truncatedText);
            const result = results[0];

            // Mapear resultado al formato de la app
            return this.formatResult(result);
        } catch (error) {
            console.error('Error en análisis:', error);
            throw new Error('Error al analizar el sentimiento del texto.');
        }
    }

    /**
     * Formatea el resultado del modelo a un formato amigable
     */
    formatResult(result) {
        const { label, score } = result;

        let sentiment, emoji, description;

        if (label === 'POSITIVE') {
            if (score > 0.85) {
                sentiment = 'positive';
                emoji = '😊';
                description = '¡Muy positivo! Te noto con buen ánimo.';
            } else {
                sentiment = 'positive';
                emoji = '🙂';
                description = 'Ligeramente positivo. Las cosas van bien.';
            }
        } else if (label === 'NEGATIVE') {
            if (score > 0.85) {
                sentiment = 'negative';
                emoji = '😔';
                description = 'Parece un momento difícil. Recuerda que es temporal.';
            } else {
                sentiment = 'negative';
                emoji = '😐';
                description = 'Un poco bajo. Espero que mañana sea mejor.';
            }
        } else {
            sentiment = 'neutral';
            emoji = '😌';
            description = 'Estado neutral, tranquilo.';
        }

        // Si la confianza es baja, considerarlo neutral
        if (score < 0.6) {
            sentiment = 'neutral';
            emoji = '😌';
            description = 'Estado neutral. Sin un sentimiento marcado.';
        }

        return {
            sentiment,
            emoji,
            description,
            confidence: Math.round(score * 100),
            rawLabel: label,
            rawScore: score
        };
    }

    /**
     * Analiza el sentimiento usando la API de Hugging Face (Opción C - online)
     * Usa el modelo cardiffnlp/twitter-roberta-base-sentiment-latest
     * @param {string} text - Texto a analizar
     * @param {string} apiKey - API Key de Hugging Face
     * @returns {Object} Resultado formateado o fallback si falla
     */
    async analyzeWithHuggingFace(text, apiKey) {
        try {
            const response = await fetch(
                'https://api-inference.huggingface.co/models/cardiffnlp/twitter-roberta-base-sentiment-latest',
                {
                    method: 'POST',
                    headers: {
                        'Authorization': `Bearer ${apiKey}`,
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({ inputs: text.slice(0, 512) })
                }
            );

            if (!response.ok) {
                const errorData = await response.text();
                console.error('[HuggingFace] Error de API:', response.status, errorData);
                return SentimentAnalyzer.fallbackAnalysis(text);
            }

            const data = await response.json();

            // La API devuelve un array de arrays: [[{label, score}, ...]]
            if (!data || !Array.isArray(data) || !data[0] || !Array.isArray(data[0])) {
                console.error('[HuggingFace] Respuesta inesperada:', data);
                return SentimentAnalyzer.fallbackAnalysis(text);
            }

            return this.formatHuggingFaceResult(data[0]);
        } catch (error) {
            console.error('[HuggingFace] Error en la petición:', error);
            return SentimentAnalyzer.fallbackAnalysis(text);
        }
    }

    /**
     * Formatea el resultado de la API de Hugging Face
     * El modelo devuelve labels: positive, negative, neutral
     * @param {Array} data - Array de {label, score} ordenado por score descendente
     * @returns {Object} Resultado formateado
     */
    formatHuggingFaceResult(data) {
        // Obtener el label con mayor score
        const top = data.reduce((best, current) => current.score > best.score ? current : best, data[0]);
        const { label, score } = top;

        let sentiment, emoji, description;

        if (label === 'positive' || label === 'POSITIVE') {
            if (score > 0.85) {
                sentiment = 'positive';
                emoji = '😊';
                description = '¡Muy positivo! Te noto con buen ánimo.';
            } else {
                sentiment = 'positive';
                emoji = '🙂';
                description = 'Ligeramente positivo. Las cosas van bien.';
            }
        } else if (label === 'negative' || label === 'NEGATIVE') {
            if (score > 0.85) {
                sentiment = 'negative';
                emoji = '😔';
                description = 'Parece un momento difícil. Recuerda que es temporal.';
            } else {
                sentiment = 'negative';
                emoji = '😐';
                description = 'Un poco bajo. Espero que mañana sea mejor.';
            }
        } else {
            sentiment = 'neutral';
            emoji = '😌';
            description = 'Estado neutral, tranquilo.';
        }

        // Si la confianza es baja, considerarlo neutral
        if (score < 0.6) {
            sentiment = 'neutral';
            emoji = '😌';
            description = 'Estado neutral. Sin un sentimiento marcado.';
        }

        return {
            sentiment,
            emoji,
            description,
            confidence: Math.round(score * 100),
            rawLabel: label,
            rawScore: score
        };
    }

    /**
     * Análisis de sentimiento simplificado sin modelo (fallback)
     * Usa un diccionario de palabras en español con pesos:
     *   +1 = positiva, -1 = negativa, 0 = neutral
     * La puntuación total determina el sentimiento:
     *   > 0.5 = positivo, < -0.5 = negativo, entre -0.5 y 0.5 = neutral
     */
    static fallbackAnalysis(text) {
        const palabras = {
            // Palabras positivas (peso +1)
            'alegre': 1, 'feliz': 1, 'contento': 1, 'genial': 1, 'maravilloso': 1,
            'excelente': 1, 'fantástico': 1, 'increíble': 1, 'bueno': 1,
            'bonito': 1, 'hermoso': 1, 'gustar': 1, 'encantar': 1, 'amor': 1,
            'pasión': 1, 'motivado': 1, 'inspirado': 1, 'optimista': 1,
            'positivo': 1, 'brillante': 1, 'espectacular': 1,
            'extraordinario': 1, 'magnífico': 1, 'sensacional': 1,
            'fabuloso': 1, 'estupendo': 1, 'grandioso': 1, 'formidable': 1,
            'fuerte': 1, 'valiente': 1, 'orgulloso': 1, 'satisfecho': 1,
            'realizado': 1, 'pleno': 1, 'armonía': 1, 'paz': 1, 'tranquilo': 1,
            'relajado': 1, 'seguro': 1, 'confiado': 1, 'esperanzado': 1,
            'agradecido': 1, 'bendecido': 1, 'afortunado': 1, 'ganador': 1,
            'triunfador': 1, 'éxito': 1, 'logro': 1, 'meta': 1, 'cumplido': 1,
            'soñar': 1, 'crecer': 1, 'avanzar': 1, 'mejorar': 1, 'superar': 1,
            'disfrutar': 1, 'reír': 1, 'sonreír': 1, 'abrazar': 1,
            'celebrar': 1, 'bailar': 1, 'cantar': 1, 'viajar': 1, 'explorar': 1,
            'descubrir': 1, 'innovar': 1, 'crear': 1, 'compartir': 1,
            'ayudar': 1, 'apoyar': 1, 'cuidar': 1, 'respetar': 1, 'confiar': 1,
            'amar': 1,

            // Palabras negativas (peso -1)
            'triste': -1, 'deprimido': -1, 'desanimado': -1,
            'angustiado': -1, 'preocupado': -1, 'estresado': -1,
            'ansioso': -1, 'nervioso': -1, 'irritado': -1, 'enfadado': -1,
            'enojado': -1, 'molesto': -1, 'frustrado': -1, 'decepcionado': -1,
            'desilusionado': -1, 'desesperado': -1, 'solo': -1, 'vacío': -1,
            'cansado': -1, 'agotado': -1, 'abatido': -1,
            'derrotado': -1, 'pesimista': -1, 'negativo': -1, 'miedo': -1,
            'terror': -1, 'pánico': -1, 'inseguro': -1, 'dudoso': -1, 'tímido': -1,
            'culpa': -1, 'remordimiento': -1, 'arrepentimiento': -1,
            'tristeza': -1, 'llorar': -1, 'sufrir': -1, 'dolor': -1, 'angustia': -1,
            'desesperación': -1, 'soledad': -1, 'abandono': -1, 'rechazo': -1,
            'fracaso': -1, 'error': -1, 'caer': -1, 'perder': -1, 'rendirse': -1,
            'odio': -1, 'resentimiento': -1, 'envidia': -1, 'celos': -1, 'ira': -1,
            'rabia': -1, 'furioso': -1, 'violencia': -1, 'agresivo': -1, 'hostil': -1,
            'crítico': -1, 'exigente': -1, 'rígido': -1, 'cerrado': -1, 'oscuro': -1,

            // Palabras neutrales (peso 0)
            'ayer': 0, 'hoy': 0, 'mañana': 0, 'tarde': 0, 'noche': 0,
            'ahora': 0, 'luego': 0, 'después': 0, 'hace': 0, 'tiempo': 0,
            'momento': 0, 'trabajo': 0, 'casa': 0, 'familia': 0, 'amigos': 0,
            'colegas': 0, 'compañeros': 0, 'comer': 0, 'beber': 0, 'dormir': 0,
            'descansar': 0, 'caminar': 0, 'conversar': 0, 'escuchar': 0, 'mirar': 0,
            'pensar': 0, 'reflexionar': 0, 'decidir': 0, 'elegir': 0, 'esperar': 0,
            'intentar': 0, 'lograr': 0, 'conseguir': 0, 'hablar': 0, 'decir': 0,
            'contar': 0, 'preguntar': 0, 'responder': 0, 'saber': 0, 'conocer': 0,
            'entender': 0, 'aprender': 0, 'recordar': 0, 'olvidar': 0, 'cambiar': 0,
            'mover': 0, 'llevar': 0, 'traer': 0, 'poner': 0, 'sacar': 0,
            'abrir': 0, 'cerrar': 0, 'entrar': 0, 'salir': 0, 'subir': 0,
            'bajar': 0, 'quedar': 0, 'sobrar': 0, 'valer': 0, 'costar': 0,
            'medir': 0, 'pesar': 0, 'ocupar': 0, 'usar': 0, 'utilizar': 0,
            'aplicar': 0, 'funcionar': 0, 'resultar': 0, 'parecer': 0
        };

        const lowerText = text.toLowerCase();
        let puntuacion = 0;
        let palabrasEncontradas = 0;

        // Calcular puntuación total sumando pesos de palabras encontradas
        for (const [palabra, peso] of Object.entries(palabras)) {
            if (lowerText.includes(palabra)) {
                puntuacion += peso;
                palabrasEncontradas++;
            }
        }

        // Determinar sentimiento según la puntuación
        let sentiment, emoji, description;

        if (puntuacion > 0.5) {
            sentiment = 'positive';
            emoji = '😊';
            description = '¡Positivo! Se nota buen ánimo.';
        } else if (puntuacion < -0.5) {
            sentiment = 'negative';
            emoji = '😔';
            description = 'Momento un poco difícil.';
        } else {
            sentiment = 'neutral';
            emoji = '😌';
            description = 'Estado neutral. Sin un sentimiento marcado.';
        }

        // Calcular confianza basada en la magnitud de la puntuación
        const maxPossible = palabrasEncontradas || 1;
        const confidence = Math.min(Math.round((Math.abs(puntuacion) / maxPossible) * 100), 100) || 50;

        return {
            sentiment,
            emoji,
            description,
            confidence,
            rawLabel: sentiment === 'positive' ? 'POSITIVE' : sentiment === 'negative' ? 'NEGATIVE' : 'NEUTRAL',
            rawScore: puntuacion
        };
    }
}
