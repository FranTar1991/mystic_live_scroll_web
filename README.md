# Mystic Live Scroll · Web App (Standard Mode)

Versión web 100% estática diseñada para **GitHub Pages** y navegadores móviles (iPhone Safari / Android Chrome), sin necesidad de servidor propio.

## Qué incluye
- **Modo Standard**:
  - **Podium Top 3** (con banner animado cuando aún no hay regalos).
  - **Ranking en vivo** con posiciones únicas `#1, #2, #3...` y auto-scroll suave.
  - **Canvas de pergamino**: hojas multi-retrato en blanco y negro (efecto grafito sin superposición) para espectadores + retratos grandes a color dedicados para regalos.
  - **Categorías de regalos**: `Fans` (1–10), `Estrella` (11–30), `Super VIP` (31–99) y `Leyenda` (100+).
  - **Animaciones**: burbujas de entrada hacia el ranking, mano de artista sincronizada con el lápiz, firma cursiva, cambio de hoja, destello y banner de regalo.
- **Controles integrados en la pantalla**:
  - **Pausar / Reanudar** dibujos.
  - **Conectar / Desconectar** a TikTok LIVE vía **EulerStream WebSocket** (`wss://ws.eulerstream.com`).
  - **Memoria local (`localStorage`)** para recordar automáticamente tus usuarios de TikTok y API Keys de EulerStream.

## Cómo publicarlo en GitHub Pages
1. Crea un repositorio nuevo en GitHub (por ejemplo `mystic-live-scroll-web`).
2. Sube el contenido completo de esta carpeta (`index.html`, `styles.css`, `manifest.json`, `js/`, `assets/`):
   ```bash
   cd /Users/macbookpromax/Desktop/mystic_live_scroll_web
   git init
   git add .
   git commit -m "Initial Mystic Live Scroll Web App (Standard Mode)"
   git branch -M main
   git remote add origin https://github.com/TU_USUARIO/mystic-live-scroll-web.git
   git push -u origin main
   ```
3. En GitHub, ve a **Settings → Pages → Build and deployment**:
   - **Source**: `Deploy from a branch`
   - **Branch**: `main` / `/ (root)`
   - Haz clic en **Save**.
4. Abre la URL `https://TU_USUARIO.github.io/mystic-live-scroll-web/` desde el navegador de tu celular, escribe tu `@usuario` de TikTok y tu API Key de EulerStream, y toca **Conectar a TikTok**.
