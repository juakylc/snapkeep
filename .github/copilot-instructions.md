# Copilot instructions for Snapkeep

## Architecture
- Snapkeep is a React 18 + Vite single-page app packaged as a Chrome MV3 extension. It has no backend or persistent storage.
- `src/main.jsx` mounts `src/App.jsx` in `index.html`, which is the extension Side Panel page.
- `src/App.jsx` renders the brand, `RecordButton`, and attribution. The brand text and microphone mark belong in JSX; `src/App.css` styles them.
- `src/components/RecordButton.jsx` renders the recording button and any user-facing error. `src/hooks/useScreenRecording.js` owns capture, `MediaRecorder`, lifecycle, cleanup, and download behavior.
- `public/manifest.json` declares the `sidePanel` permission and `side_panel.default_path`. `public/background.js` enables opening the panel when the extension action is clicked.
- Do not add a dependency on `public/background.png`; the panel background and microphone mark are CSS. Public icon assets are copied into `dist/`.

## Recording flow
- The `recording` state in `useScreenRecording` starts explicitly as `false`; changing it starts or stops capture.
- `getDisplayMedia()` requests video at up to 60 FPS, audio, and `systemAudio: "include"`. Verify Chrome support before changing capture constraints.
- Select the first supported MIME type in this order: VP9/Opus, VP8/Opus, then H264/Opus.
- Adapt video bitrate to captured width, height, and FPS using `pixelsPerSecond * 0.18`, clamped to 1–100 Mbps. Audio is set to 256 kbps.
- Accumulate non-empty `dataavailable` chunks and create one Blob on the recorder's `stop` event. Do not download one file per chunk.
- Remove the video track's `ended` listener when stopping. Let an active recorder emit `stop` before releasing tracks so its final chunk is saved; release tracks immediately if recording never started or `stop()` throws.
- Use the five-second stop-event fallback to download accumulated chunks and release tracks if the recorder does not emit `stop` in time. Cancel the fallback when `stop` arrives; make finalization and track release idempotent so late events cannot cause duplicate downloads.
- If the user stops or the capture track ends, let the recorder emit `stop` and download normally. On actual Side Panel unmount, finalize without downloading late and release its tracks.
- Download `snapkeep-record-DDMMYYYY-HHMMSS.webm` using `getDateTime()` from `src/functions/getDateTime.js`. Click a detached temporary anchor; do not insert it into `document.body`. Revoke the object URL after one second.

## UI and styling
- The Side Panel must be responsive and use the available viewport (`100dvh` with a `100vh` fallback); do not restore fixed popup dimensions.
- In `src/App.css`, keep the brand, button, and credit horizontally centered and separated vertically by four equal flexible spaces.
- Keep the logo and visible brand text in `src/App.jsx`; use CSS for its shapes and presentation. Do not render text through CSS pseudo-elements or use a background image.
- Component styles live beside components; global viewport and background styles live in `src/index.css`.
- Reuse CSS custom properties from `:root` and preserve the existing record/stop color palettes. The button has no white border/halo; retain a visible keyboard focus indicator and reduced-motion support.
- Use semicolon-free ES modules and default exports for component/function modules. Import styles from the component or app that uses them.
- Add JSDoc to every exported component, hook, and function, documenting its purpose and relevant inputs and return value. Add concise inline comments for non-obvious lifecycle, state, and event-ordering logic; do not add comments that merely restate obvious individual statements.

## Build and validation
- Available commands: `npm run dev`, `npm run lint`, `npm run build`, and `npm run preview`.
- `npm run lint` treats warnings as failures.
- There is no test script or automated test suite. Do not claim test coverage.
- Static checks cannot validate screen capture. Build, then load `dist/` as an unpacked extension at `chrome://extensions` and manually test panel opening, source selection, audio, codecs, stop/download behavior, and track shutdown.
