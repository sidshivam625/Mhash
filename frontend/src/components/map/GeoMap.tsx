import { useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import '@/lib/maplibreWorker';
import type { Card, Entity } from '@/api/types/workspace';
import { useStoredState } from '@/hooks/useStoredState';
import { boundsOf, buildMapModel, type ColourBy, type MapModel } from '@/lib/geoMapData';
import type { Bucket } from '@/lib/spatial';
import { BASEMAPS, basemapStyle, type BasemapId } from './geomap/basemaps';
import { ICONS, iconFor } from './geomap/icons';
import { MapLegend } from './MapLegend';

/**
 * The map of an incident on a real earth view. It draws only what the evidence picture says:
 *   places, coloured by how current their newest report is (or, in hazard mode, by the reported level of the hazard),
 *   a wildfire's reported area as a circle of that area, river and wave readings as circles sized by the reading,
 *   a pulsing ring where reports disagree, and where reports come from. Every symbol is also in the legend, the popup
 *   text and the lists on the page, so nothing depends on seeing colour.
 */

export interface GeoMapProps {
  entities: Entity[];
  cards: Card[];
  colourBy?: ColourBy;
  selected?: string | null;
  onSelect?: (entityKey: string) => void;
  /** A short label drawn on a place's marker, e.g. the rank of its field check. */
  badges?: Record<string, string>;
  /** Replaces the colour bucket of specific places (the zone view colours a zone by everything inside it). */
  bucketOverride?: Record<string, Bucket>;
  height?: number;
  /** Hides the evidence/hazard switch for views that only make sense in one mode. */
  lockColour?: boolean;
}

interface Layers { names: boolean; relief: boolean; density: boolean; pulses: boolean }
const DEFAULT_LAYERS: Layers = { names: true, relief: false, density: false, pulses: true };

const SRC = { zones: 'g-zones', roads: 'g-roads', water: 'g-water', fires: 'g-fires', readings: 'g-readings', heat: 'g-heat', pulses: 'g-pulses', selected: 'g-selected' } as const;
const EMPTY = { type: 'FeatureCollection', features: [] } as const;
const prefersReducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function text(tag: string, className: string, content: string): HTMLElement {
  const el = document.createElement(tag);
  el.className = className;
  el.textContent = content;      // never innerHTML: names come from the database
  return el;
}

function popupContent(title: string, lines: string[]): HTMLElement {
  const root = document.createElement('div');
  root.className = 'geo-popup';
  root.append(text('strong', 'geo-popup__title', title));
  for (const line of lines) root.append(text('div', 'geo-popup__line', line));
  return root;
}

export function GeoMap({ entities, cards, colourBy: colourByProp, selected = null, onSelect, badges, bucketOverride, height = 460, lockColour = false }: GeoMapProps) {
  const [basemap, setBasemap] = useStoredState<BasemapId>('signal.map.basemap', 'satellite');
  const [layers, setLayers] = useStoredState<Layers>('signal.map.layers', DEFAULT_LAYERS);
  const [colourState, setColourState] = useStoredState<ColourBy>('signal.map.colour', 'evidence');
  const colourBy = colourByProp ?? colourState;

  const model = useMemo(() => buildMapModel({ entities, cards, colourBy, bucketOverride }), [entities, cards, colourBy, bucketOverride]);

  const wrapper = useRef<HTMLDivElement | null>(null);
  const host = useRef<HTMLDivElement | null>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const markers = useRef<maplibregl.Marker[]>([]);
  const popup = useRef<maplibregl.Popup | null>(null);
  const fitted = useRef('');
  const ready = useRef(false);
  const [failed, setFailed] = useState(false);

  // The latest values, for map event handlers created once.
  const latest = useRef({ model, layers, selected, onSelect, entities, badges });
  latest.current = { model, layers, selected, onSelect, entities, badges };

  /** Create or refresh every source and layer. Called on load and again whenever the basemap style is replaced. */
  function draw() {
    const m = map.current;
    if (!m) return;
    const { model: mod, layers: lay } = latest.current;
    const data: Record<string, unknown> = {
      [SRC.zones]: mod.zones, [SRC.roads]: mod.roads, [SRC.water]: mod.water, [SRC.fires]: mod.fires, [SRC.heat]: mod.heat, [SRC.pulses]: mod.pulses,
      [SRC.readings]: { type: 'FeatureCollection', features: mod.readings.map(r => ({ type: 'Feature', geometry: { type: 'Point', coordinates: r.lngLat }, properties: { r: r.radiusPx, colour: r.colour, unreviewed: r.unreviewed ? 1 : 0 } })) },
      [SRC.selected]: selectedFeature()
    };
    for (const [id, value] of Object.entries(data)) {
      const source = m.getSource(id) as maplibregl.GeoJSONSource | undefined;
      if (source) source.setData(value as never); else m.addSource(id, { type: 'geojson', data: value as never });
    }
    const add = (layer: Parameters<maplibregl.Map['addLayer']>[0]) => { if (!m.getLayer(layer.id)) m.addLayer(layer); };
    add({ id: 'heat', type: 'heatmap', source: SRC.heat, layout: { visibility: lay.density ? 'visible' : 'none' },
      paint: { 'heatmap-weight': ['interpolate', ['linear'], ['get', 'weight'], 0, 0, 40, 1], 'heatmap-radius': 46, 'heatmap-intensity': 0.9,
        'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], 0, 'rgba(99,102,241,0)', 0.25, 'rgba(99,102,241,0.45)', 0.55, 'rgba(129,140,248,0.75)', 0.85, 'rgba(199,210,254,0.9)', 1, '#ffffff'], 'heatmap-opacity': 0.8 } });
    add({ id: 'zones-fill', type: 'fill', source: SRC.zones, paint: { 'fill-color': ['get', 'colour'], 'fill-opacity': 0.3 } });
    add({ id: 'zones-line', type: 'line', source: SRC.zones, paint: { 'line-color': ['get', 'colour'], 'line-width': 2 } });
    add({ id: 'water-glow', type: 'line', source: SRC.water, layout: { 'line-cap': 'round' }, paint: { 'line-color': '#38bdf8', 'line-width': 12, 'line-opacity': 0.25, 'line-blur': 6 } });
    add({ id: 'water', type: 'line', source: SRC.water, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#7dd3fc', 'line-width': 4 } });
    add({ id: 'roads-casing', type: 'line', source: SRC.roads, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': 'rgba(9,9,11,0.7)', 'line-width': 8 } });
    add({ id: 'roads', type: 'line', source: SRC.roads, filter: ['==', ['get', 'stale'], 0], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'colour'], 'line-width': 4.5 } });
    add({ id: 'roads-stale', type: 'line', source: SRC.roads, filter: ['==', ['get', 'stale'], 1], layout: { 'line-join': 'round' }, paint: { 'line-color': ['get', 'colour'], 'line-width': 4.5, 'line-dasharray': [1.6, 1.2] } });
    add({ id: 'fires-fill', type: 'fill', source: SRC.fires, paint: { 'fill-color': '#f97316', 'fill-opacity': ['case', ['==', ['get', 'unreviewed'], 1], 0.14, 0.3] } });
    add({ id: 'fires-line', type: 'line', source: SRC.fires, paint: { 'line-color': '#fb923c', 'line-width': 2.5, 'line-dasharray': [3, 1.5] } });
    add({ id: 'readings', type: 'circle', source: SRC.readings, paint: { 'circle-radius': ['get', 'r'], 'circle-color': ['get', 'colour'], 'circle-opacity': ['case', ['==', ['get', 'unreviewed'], 1], 0.14, 0.32], 'circle-stroke-color': ['get', 'colour'], 'circle-stroke-width': 2 } });
    add({ id: 'pulse', type: 'circle', source: SRC.pulses, layout: { visibility: lay.pulses ? 'visible' : 'none' }, paint: { 'circle-radius': 14, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#fbbf24', 'circle-stroke-width': 3, 'circle-stroke-opacity': 0.8 } });
    add({ id: 'selected-fill', type: 'fill', source: SRC.selected, filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#ffffff', 'fill-opacity': 0.12 } });
    add({ id: 'selected-line', type: 'line', source: SRC.selected, filter: ['!=', ['geometry-type'], 'Point'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 3, 'line-opacity': 0.95 } });
    add({ id: 'selected-point', type: 'circle', source: SRC.selected, filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 22, 'circle-color': 'rgba(255,255,255,0.1)', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 3 } });
  }

  function selectedFeature() {
    const { selected: key, entities: all } = latest.current;
    const entity = key ? all.find(e => e.entity_key === key) : undefined;
    return entity?.geometry ? { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: entity.geometry, properties: {} }] } : EMPTY;
  }

  /** DOM markers for places and readings: real buttons, so they can be reached and read without a pointer. */
  function drawMarkers() {
    const m = map.current;
    if (!m) return;
    markers.current.forEach(marker => marker.remove());
    markers.current = [];
    const { model: mod, layers: lay, selected: sel, badges: tags } = latest.current;
    const hazard = mod.fireAreas.length ? 'fire' : mod.readings.some(r => r.label === 'Wave height') ? 'waves' : 'other';
    const place = (el: HTMLElement, lngLat: [number, number], anchor: maplibregl.PositionAnchor = 'center') => {
      markers.current.push(new maplibregl.Marker({ element: el, anchor }).setLngLat(lngLat).addTo(m));
    };

    for (const p of mod.points) {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = `geo-marker${p.entity_key === sel ? ' is-selected' : ''}`;
      el.style.setProperty('--c', p.colour);
      el.setAttribute('aria-label', `${p.name}: ${p.state}`);
      const icon = document.createElement('span');
      icon.className = 'geo-marker__icon';
      icon.innerHTML = ICONS[iconFor(p.entity_type, hazard)];     // static markup from icons.ts, never database text
      el.append(icon);
      const tag = tags?.[p.entity_key];
      if (tag) el.append(text('span', 'geo-marker__badge', tag));
      if (lay.names) el.append(text('span', 'geo-marker__name', p.name));
      el.addEventListener('click', ev => { ev.stopPropagation(); latest.current.onSelect?.(p.entity_key); });
      el.addEventListener('mouseenter', () => popup.current?.setLngLat(p.lngLat).setDOMContent(popupContent(p.name, [p.state])).addTo(m));
      el.addEventListener('mouseleave', () => popup.current?.remove());
      place(el, p.lngLat);
    }
    for (const r of mod.readings) {
      const el = text('div', `geo-reading${r.unreviewed ? ' is-unreviewed' : ''}`, `${Math.round(r.value * 10) / 10} ${r.unit}`);
      el.title = `${r.name}: ${r.label.toLowerCase()} ${r.value} ${r.unit}${r.unreviewed ? ' (not yet reviewed)' : ''}`;
      place(el, r.lngLat, 'top');
    }
    for (const f of mod.fireAreas) {
      const el = text('div', `geo-reading geo-reading--fire${f.unreviewed ? ' is-unreviewed' : ''}`, `${Math.round(f.acres).toLocaleString('en-US')} acres reported`);
      place(el, f.lngLat, 'bottom');
    }
    if (lay.names) {
      for (const entity of latest.current.entities) {
        if (entity.entity_type !== 'evacuation_zone' || !entity.geometry || entity.geometry.type === 'Point') continue;
        const bounds = boundsOf([entity.geometry]);
        if (!bounds) continue;
        place(text('div', 'geo-zone-name', entity.name), [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2]);
      }
    }
  }

  // Create the map once.
  useEffect(() => {
    if (!host.current) return;
    let instance: maplibregl.Map;
    try {
      instance = new maplibregl.Map({
        container: host.current, style: basemapStyle(basemap, { labels: layers.names, hillshade: layers.relief }),
        attributionControl: { compact: true }, cooperativeGestures: true, dragRotate: false, pitchWithRotate: false, center: [0, 20], zoom: 1.5
      });
    } catch { setFailed(true); return; }
    map.current = instance;
    popup.current = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 14, className: 'geo-popup-shell' });
    instance.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    instance.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');
    if (wrapper.current) instance.addControl(new maplibregl.FullscreenControl({ container: wrapper.current }), 'top-right');

    // Names appear as the map is zoomed in, so they never pile on top of each other: zone names first, then place names.
    const syncZoom = () => {
      const zoom = instance.getZoom();
      wrapper.current?.classList.toggle('geomap--names-zone', zoom >= 9.5);
      wrapper.current?.classList.toggle('geomap--names-place', zoom >= 11.5);
    };
    instance.on('zoom', syncZoom);
    const onReady = () => { ready.current = true; draw(); drawMarkers(); fit(0); syncZoom(); if (latest.current.selected) focusSelected(0); };
    instance.on('load', onReady);
    instance.on('style.load', () => { if (ready.current) draw(); });

    const pick = (e: maplibregl.MapLayerMouseEvent) => { const key = e.features?.[0]?.properties?.entity_key; if (typeof key === 'string') latest.current.onSelect?.(key); };
    for (const layer of ['zones-fill', 'roads', 'roads-stale']) {
      instance.on('click', layer, pick);
      instance.on('mousemove', layer, e => {
        instance.getCanvas().style.cursor = 'pointer';
        const p = e.features?.[0]?.properties;
        if (p) popup.current?.setLngLat(e.lngLat).setDOMContent(popupContent(String(p.name), [String(p.state)])).addTo(instance);
      });
      instance.on('mouseleave', layer, () => { instance.getCanvas().style.cursor = ''; popup.current?.remove(); });
    }
    instance.on('mousemove', 'readings', () => { instance.getCanvas().style.cursor = 'default'; });

    // The pulse: an expanding ring on places whose reports disagree. Skipped for people who ask for less motion.
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      if (instance.getLayer('pulse') && !prefersReducedMotion()) {
        const k = ((now - start) % 1800) / 1800;
        instance.setPaintProperty('pulse', 'circle-radius', 10 + 26 * k);
        instance.setPaintProperty('pulse', 'circle-stroke-opacity', 0.85 * (1 - k));
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);

    return () => { cancelAnimationFrame(frame); markers.current.forEach(x => x.remove()); markers.current = []; popup.current?.remove(); instance.remove(); map.current = null; ready.current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function widen() {
    const m = map.current, wider = latest.current.model.widerBounds;
    if (m && wider) m.fitBounds([[wider[0], wider[1]], [wider[2], wider[3]]], { padding: 48, duration: 700 });
  }

  function fit(duration = 500) {
    const m = map.current, bounds = latest.current.model.bounds;
    if (!m || !bounds) return;
    const key = bounds.join(',');
    if (fitted.current === key) return;
    fitted.current = key;
    m.fitBounds([[bounds[0], bounds[1]], [bounds[2], bounds[3]]], { padding: 48, maxZoom: 14, duration });
    window.setTimeout(() => m.fire('zoom'), duration + 50);
  }

  // Follow the data.
  useEffect(() => {
    const m = map.current;
    if (!m || !ready.current) return;
    draw(); drawMarkers(); fit();
  }, [model, badges]);   // eslint-disable-line react-hooks/exhaustive-deps

  // Follow the layer switches.
  useEffect(() => {
    const m = map.current;
    if (!m || !ready.current) return;
    if (m.getLayer('heat')) m.setLayoutProperty('heat', 'visibility', layers.density ? 'visible' : 'none');
    if (m.getLayer('pulse')) m.setLayoutProperty('pulse', 'visibility', layers.pulses ? 'visible' : 'none');
    drawMarkers();
  }, [layers.density, layers.pulses, layers.names]);   // eslint-disable-line react-hooks/exhaustive-deps

  // Follow the basemap, place names and relief: they all live in the style, which is replaced as a whole.
  useEffect(() => {
    const m = map.current;
    if (!m || !ready.current) return;
    m.setStyle(basemapStyle(basemap, { labels: layers.names, hillshade: layers.relief }));
  }, [basemap, layers.names, layers.relief]);

  /** Show the selected place: highlight it and bring it into view. */
  function focusSelected(duration = 600) {
    const m = map.current;
    if (!m) return;
    (m.getSource(SRC.selected) as maplibregl.GeoJSONSource | undefined)?.setData(selectedFeature() as never);
    const { selected: key, entities: all } = latest.current;
    const entity = key ? all.find(e => e.entity_key === key) : undefined;
    const bounds = entity?.geometry ? boundsOf([entity.geometry]) : null;
    if (!bounds) return;
    if (bounds[0] === bounds[2] && bounds[1] === bounds[3]) m.flyTo({ center: [bounds[0], bounds[1]], zoom: Math.max(m.getZoom(), 12), duration });
    else m.fitBounds([[bounds[0], bounds[1]], [bounds[2], bounds[3]]], { padding: 90, maxZoom: 14, duration });
  }

  // Follow the selection.
  useEffect(() => {
    if (!map.current || !ready.current) return;
    drawMarkers();
    focusSelected();
  }, [selected]);   // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (key: keyof Layers) => setLayers(current => ({ ...current, [key]: !current[key] }));

  if (failed) return <p className="hint">The map could not start in this browser. The lists on this page have the same information.</p>;
  if (!model.bounds) return <p className="hint">No location is available for these places, so there is nothing to put on a map.</p>;

  return (
    <div className="geomap" ref={wrapper}>
      <div className="geomap__bar">
        <div className="segmented" role="group" aria-label="Map type">
          {BASEMAPS.map(b => (
            <button key={b.id} type="button" title={b.note} className={`segmented__option${basemap === b.id ? ' is-active' : ''}`} aria-pressed={basemap === b.id} onClick={() => setBasemap(b.id)}>{b.label}</button>
          ))}
        </div>
        {!lockColour && (
          <div className="segmented" role="group" aria-label="Colour places by">
            {([['evidence', 'Evidence age'], ['hazard', 'Hazard level']] as const).map(([id, label]) => (
              <button key={id} type="button" className={`segmented__option${colourBy === id ? ' is-active' : ''}`} aria-pressed={colourBy === id} onClick={() => setColourState(id)}>{label}</button>
            ))}
          </div>
        )}
        {model.widerBounds && <button type="button" className="chip" onClick={widen} title="The hazard's origin is outside the affected places">Show hazard origin</button>}
        <div className="geomap__toggles" role="group" aria-label="Map layers">
          {([['names', 'Place names'], ['relief', 'Relief'], ['density', 'Where reports come from'], ['pulses', 'Disputes']] as const).map(([key, label]) => (
            <button key={key} type="button" className={`chip${layers[key] ? ' is-active' : ''}`} aria-pressed={layers[key]} onClick={() => toggle(key)}>{label}</button>
          ))}
        </div>
      </div>
      <div ref={host} className="geomap__canvas" style={{ height }} role="application" aria-label="Map of tracked places on real terrain. The lists on this page give the same information in words." />
      <MapLegend model={model as MapModel} colourBy={colourBy} density={layers.density} pulses={layers.pulses} />
    </div>
  );
}
