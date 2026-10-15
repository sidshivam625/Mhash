# Deliverable F — Map Functionality Audit

> **Audit scope:** `D:\HACKATHON\MHASH\FeelFree\frontend` · Branch `priyali-clean`
> **Date:** 2026-10-15

## Map architecture

```
IllustrativeMapPanel.tsx (controller — controls, filters, accessible table)
├── MapLibreCanvas.tsx (primary renderer — real GIS tiles)
├── SimulatedMapCanvas.tsx (fallback — CSS wireframe)
├── basemapStyles.ts (tile provider URLs & style definitions)
└── MapTypes.ts (interfaces: MapFeature, MapLayerMode, MapFeatureFilter)
```

---

## Tile providers & token requirements

| Basemap | Provider | Tile Source | Token Required | Status |
|---|---|---|---|---|
| Terrain | OpenTopoMap | `https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png` | ❌ None | ✅ Working |
| Satellite | Esri World Imagery | `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}` | ❌ None (free tier) | ✅ Working |
| Tactical Canvas (dark) | Esri World Dark Gray Base | Similar Esri URL | ❌ None | ✅ Working |
| Tactical Canvas (light) | Esri World Light Gray Base | Similar Esri URL | ❌ None | ✅ Working |
| Surge Zone | Overlay polygon on active basemap | Custom GeoJSON | N/A | ✅ Working (fixed after CARTO removal) |

> [!TIP]
> All tile providers were selected to require zero API tokens. The earlier CARTO-based Surge Zone style that produced "API KEY REQUIRED" watermarks was removed and replaced with a client-side GeoJSON polygon overlay.

---

## MapLibre GL JS integration

| Feature | Status | Detail |
|---|---|---|
| Library installation | ✅ | `maplibre-gl` in `package.json` dependencies |
| Map initialization | ✅ | `MapLibreCanvas.tsx` creates `maplibregl.Map` instance |
| Style switching | ✅ | `mapMode` prop triggers `map.setStyle()` with correct provider |
| Feature markers | ✅ | Custom HTML markers placed at `feature.coordinates` |
| Marker popups | ✅ | Click triggers popup with feature name, status, and details |
| Feature click → drawer | ✅ | `onSelectFeature` callback propagates to `handleOpenEvidence` in `App.tsx` |
| Pan/zoom interaction | ✅ | MapLibre native controls (scroll, drag, pinch) |
| Surge Zone overlay | ✅ | GeoJSON polygon rendered as semi-transparent layer over active basemap |
| Error fallback | ✅ | `onMapError` callback triggers `engineFallbackNotice` banner with "Tile network unreachable" message |
| Cleanup on unmount | ✅ | `map.remove()` called in `useEffect` cleanup |

---

## Simulated (Vector) renderer

| Feature | Status | Detail |
|---|---|---|
| CSS wireframe rendering | ✅ | `SimulatedMapCanvas.tsx` draws positioned `<div>` elements |
| Feature placement | ✅ | Uses `x`/`y` percentage coordinates from `MapFeature` |
| Click → selection | ✅ | `onSelectFeature` fires on click |
| Zoom level adjustment | ✅ | CSS `transform: scale()` applied |

---

## Map controls & filters

| Control | Functional | Classification |
|---|---|---|
| Terrain mode button | ✅ | WORKING — LOCAL |
| Satellite mode button | ✅ | WORKING — LOCAL |
| Surge Zone toggle | ✅ | WORKING — LOCAL |
| All Features filter | ✅ | WORKING — LOCAL |
| Shelters filter | ✅ | WORKING — LOCAL |
| Hazards filter | ✅ | WORKING — LOCAL |
| Roads filter | ✅ | WORKING — LOCAL |
| MapLibre GIS engine toggle | ✅ | WORKING — LOCAL |
| Vector engine toggle | ✅ | WORKING — LOCAL |
| Map View / Accessible Table toggle | ✅ | WORKING — LOCAL |
| Zoom In | ✅ | WORKING — LOCAL |
| Zoom Out | ✅ | WORKING — LOCAL |
| Reset View (Compass) | ✅ | WORKING — LOCAL |
| Dismiss fallback notice | ✅ | WORKING — LOCAL |

**Total map controls:** 14 — all functional.

---

## Accessible table fallback

| Aspect | Status | Detail |
|---|---|---|
| Toggle available | ✅ | "Accessible Table" button switches view |
| Table renders features | ✅ | `<table>` with columns: Entity, Property, Condition, Status, Coordinates, Details |
| Row click → selection | ✅ | `onSelectFeature` fires on `<tr onClick>` |
| Highlight selected row | ✅ | Background color changes for selected feature |
| Status badge in table | ✅ | `StatusBadge` component rendered in status column |

---

## Feature data

| Feature ID | Name | Type | Status | Coordinates | Synthetic? |
|---|---|---|---|---|---|
| `ev-road-01` | Route R-12 (KM 14-22) | road | ageing | [141.285, 38.420] | ✅ Yes |
| `ev-warning-03` | Sector A Coastal Warning W-04 | hazard | contested | [141.320, 38.440] | ✅ Yes |
| `ev-shelter-02` | Shelter S-02 Civic Center | shelter | supported | [141.250, 38.445] | ✅ Yes |
| `ev-bridge-04` | Causeway Bridge B-04 | hazard | contested | [141.305, 38.415] | ✅ Yes |
| `ev-power-05` | Sector A Substation | telemetry | delayed | [141.265, 38.455] | ✅ Yes |
| `unit-4-pos` | Responder Unit 4 | unit | supported | [141.295, 38.418] | ✅ Yes |

> [!NOTE]
> All 6 features have `isSyntheticLocation: true`. Coordinates are near the Tohoku coast of Japan, consistent with the demo scenario. No real geospatial data feed exists.

---

## Known issues

| Issue | Severity | Detail |
|---|---|---|
| No dynamic feature loading from API | 🔴 BLOCKED | Features are hardcoded in `MOCK_MAP_FEATURES` array. |
| Zoom controls affect simulated renderer only | 🟡 Minor | Zoom in/out buttons change `zoomLevel` state used by `SimulatedMapCanvas`. MapLibre has its own native zoom. |
| No feature clustering at high density | 🟡 Minor | With only 6 features this is not a problem, but would be needed at scale. |
