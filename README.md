# Diario de Bienestar

App web para registrar tu estado de ánimo diario usando voz o texto, con análisis de sentimiento, clima, recomendaciones y gráficos.

## Características
- 📝 Transcripción de voz (español) con Web Speech API
- 🤖 Análisis de sentimiento (Hugging Face + fallback local)
- 🌤️ Clima en tiempo real (OpenWeatherMap)
- 🎬 Recomendaciones de películas (TMDb) y música
- 📊 Gráficos de evolución del estado de ánimo
- 🔔 Recordatorios diarios
- 📱 Modo offline con Service Worker y entrada manual

## Tecnologías
- HTML, CSS, JavaScript (vanilla)
- IndexedDB para almacenamiento local
- Web Speech API (voz)
- Chart.js (gráficos)
- Vercel (hosting)

## Demo en línea
[https://diario-bienestar-rho.vercel.app](https://diario-bienestar-rho.vercel.app)

## Instalación local
```bash
git clone https://github.com/Linder-debug/diario-bienestar.git
cd diario-bienestar
python -m http.server 8080
# o
npx serve .
