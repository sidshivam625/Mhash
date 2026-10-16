// MapLibre looks for its web worker next to its own bundle, which no longer exists once Vite has bundled the app. Point it
// at the worker file explicitly. The file is served from our own origin, which the content-security policy allows.
// Import this module (for its effect) from any component that creates a map.
import { setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';

setWorkerUrl(workerUrl);
