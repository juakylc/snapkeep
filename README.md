# Snapkeep

Snapkeep es una extensión de Chrome MV3 que graba una pantalla o ventana seleccionada y descarga el resultado como `.webm`.

## Arquitectura

- `src/main.jsx` monta la aplicación React dentro del popup.
- `src/App.jsx` muestra `RecordButton`; el componente concentra todo el ciclo de captura y grabación.
- `src/components/RecordButton.jsx` usa `getDisplayMedia`, `MediaRecorder` y descargas mediante un objeto `Blob`.
- `src/functions/getDateTime.js` genera nombres con formato `DDMMYYYY-HHMMSS`.
- `public/manifest.json` declara el popup en `index.html`. Los recursos de `public/` se copian a `dist/` sin procesar.

## Grabación y calidad

Al iniciar se solicita pantalla o ventana con audio del sistema. Snapkeep selecciona automáticamente el primer códec compatible, con prioridad VP9, después VP8 y finalmente H264. MediaRecorder recibe el FPS solicitado de hasta 60 y un bitrate adaptado a resolución/FPS, limitado a 100 Mbps para vídeo. El audio se configura a 256 kbps.

El archivo se descarga como `snapkeep-record-DDMMYYYY-HHMMSS.webm`. Si se selecciona un códec o bitrate no admisible, Chrome puede ajustar internamente los valores. La calidad final también depende de la configuración y soporte del navegador.

## Desarrollo

```powershell
npm install
npm run dev
npm run lint
npm run build
npm run preview
```

No existe una suite automatizada. Para probar manualmente la extensión, ejecuta `npm run build`, abre `chrome://extensions`, activa el modo de desarrollador y carga `dist/` como extensión desempaquetada. El popup usa un área fija de `600px × 600px` definida en `src/index.css`.

## Recursos

- Estilos globales y dimensiones: `src/index.css`
- Estilos del botón: `src/components/RecordButton.css`
- Fondo: `public/background.png`
- Iconos y manifiesto: `public/icons/` y `public/manifest.json`
