# Snapkeep

Snapkeep es una extensión de Chrome MV3 que graba una pantalla o ventana seleccionada y descarga el resultado como `.webm`.

## Arquitectura

- `src/main.jsx` monta la aplicación React en `index.html`, que funciona como página del Side Panel.
- `src/App.jsx` define la composición de marca, controles y crédito; `src/App.css` dibuja el logotipo CSS y distribuye las secciones verticalmente.
- `src/components/RecordButton.jsx` muestra el botón y los errores; `src/hooks/useScreenRecording.js` gestiona captura, `MediaRecorder`, limpieza y descarga.
- `src/index.css` define el fondo CSS y el tamaño adaptable al viewport. No se usa un archivo de imagen como fondo.
- `public/manifest.json` configura el Side Panel y el permiso `sidePanel`. `public/background.js` activa la apertura al pulsar el icono. Chrome copia los recursos de `public/` a `dist/`.

## Grabación y calidad

Al iniciar se solicita pantalla o ventana con audio del sistema, hasta 60 FPS. Snapkeep elige el primer MIME type compatible, en este orden: VP9/Opus, VP8/Opus y H264/Opus. El bitrate de vídeo se adapta a resolución y FPS (0,18 bits por píxel por segundo), con límites de 1 y 100 Mbps. El audio se configura a 256 kbps.

Los fragmentos no vacíos se acumulan y se combinan en un único `.webm` al detener la grabación. La descarga se inicia desde un enlace temporal y su URL se revoca después de un segundo. El nombre tiene el formato `snapkeep-record-DDMMYYYY-HHMMSS.webm`.

Al detener, Snapkeep conserva los tracks hasta que `MediaRecorder` emite `stop`, para incluir el fragmento final. Si ese evento no llega, un respaldo los libera tras cinco segundos; si la grabación nunca arrancó o `stop()` falla, se liberan inmediatamente. Cerrar el Side Panel detiene la captura.

## Interfaz

El Side Panel usa un diseño mobile-first que ocupa el viewport disponible. La marca, el botón y el crédito se centran horizontalmente; cuatro espacios flexibles iguales los separan verticalmente. El fondo, el logotipo y la marca del micrófono se dibujan con CSS y contenido JSX, sin depender de `background.png`.

## Desarrollo

```powershell
npm install
npm run dev
npm run lint
npm run build
npm run preview
```

No existe una suite automatizada. Para probar manualmente la extensión, ejecuta `npm run build`, abre `chrome://extensions`, activa el modo de desarrollador y carga `dist/` como extensión desempaquetada. Pulsa el icono de Snapkeep para abrir el Side Panel y prueba selección de pantalla, audio, códecs, parada y descarga.

## Recursos

- Composición y estilos de marca: `src/App.jsx` y `src/App.css`
- Fondo adaptable: `src/index.css`
- Botón: `src/components/RecordButton.jsx` y `src/components/RecordButton.css`
- Ciclo de grabación: `src/hooks/useScreenRecording.js`
- Manifiesto, worker e iconos: `public/manifest.json`, `public/background.js` y `public/icons/`
