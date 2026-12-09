# Copilot instructions for Snapkeep

## Architecture
- Snapkeep is a React 18 + Vite single-page app packaged as a Chrome MV3 extension; it has no backend or persistent storage.
- `src/main.jsx` mounts `src/App.jsx`; `App.jsx` currently renders only `RecordButton`, so feature work usually belongs in `src/components/`.
- `public/manifest.json` maps the extension action to `index.html`; `public/background.png` and `public/icons/` are copied unchanged into `dist/`.
- The popup is intentionally constrained to `600px` by `600px` in `src/index.css`; preserve the fixed popup dimensions when changing layout.
- `src/components/RecordButton.jsx` owns capture, `MediaRecorder`, lifecycle state, cleanup, and download behavior.

## Recording flow
- `recording` controls the button label and is set by `record()`; the `useEffect` starts or stops capture as its state changes.
- Start logic is local inside the `useEffect` and stores the `[MediaStream, MediaRecorder]` pair in `mediaRef`, intentionally without adding it to effect dependencies.
- `getDisplayMedia()` requests 60 FPS video and included system audio. Verify Chrome capture permissions and `systemAudio: "include"` support before changing capture constraints.
- `MediaRecorder` selects the first supported type in this order: VP9/Opus, VP8/Opus, then H264/Opus.
- Preserve high-quality output: video bitrate is adapted from captured width, height, and FPS, capped at `100 Mbps`; audio is set to `256 kbps`.
- Stop on explicit state changes and on the first video track's `ended` event. Call `mediaRecorder.stop()` only outside `inactive` state and stop every stream track.
- Downloaded chunks must be non-empty; create a temporary object URL, trigger `snapkeep-record-DDMMYYYY-HHMMSS.webm`, and revoke the URL after use.
- `getDateTime()` in `src/functions/getDateTime.js` formats names as `DDMMYYYY-HHMMSS`; do not change that format without updating filename documentation.

## Styling and conventions
- Component styles live beside components, such as `src/components/RecordButton.css`; global popup styles live in `src/index.css`.
- Reuse CSS custom properties from `:root`; retain the existing record/stop palettes and fixed popup dimensions.
- Use semicolon-free ES modules and default exports for component/function modules.
- Import CSS from the component that uses it. Public assets use `/background.png` and `/icons/...` paths.

## Build and validation
- Install and run: `npm install`, `npm run dev`, `npm run build`, `npm run lint`, `npm run preview`.
- `npm run lint` runs ESLint with React, hooks, refresh, and browser globals; it treats warnings as failures.
- There is no test script or test suite. Do not invent test coverage claims.
- Static checks cannot validate screen capture. Build first, then load `dist/` as an unpacked extension at `chrome://extensions` and manually test browser selection, audio, codec support, stop/download behavior, and track shutdown.
