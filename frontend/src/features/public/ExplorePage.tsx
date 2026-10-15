import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as am5 from '@amcharts/amcharts5';
import * as am5map from '@amcharts/amcharts5/map';
import worldLow from '@amcharts/amcharts5-geodata/worldLow';
import animatedTheme from '@amcharts/amcharts5/themes/Animated';
import { ArrowUpRight, Home, LoaderCircle, MapPin, RotateCcw } from 'lucide-react';
import { useDemoRole } from '../../app/access/DemoRoleContext';
import { useIncident } from '../../app/context/IncidentContext';
import { getIncidentMapConfig } from '../../components/evidence/map/incidentMapData';
import { evidenceService } from '../../services/evidenceService';
import type { EvidenceRecord } from '../../types/evidence';
import type { Incident } from '../../types/incident';
import { latestEvidence } from '../../lib/explore';
import './ExplorePage.css';

interface Hotspot {
  incident: Incident;
  latitude: number;
  longitude: number;
  locationLabel: string;
  evidence: EvidenceRecord | null;
}

interface GlobePoint {
  id: string;
  incidentId: string;
  kind: 'ground' | 'apex';
  title: string;
  latitude: number;
  longitude: number;
  altitude: number;
  selected: boolean;
}

const COLORS = { ocean: 0x102538, land: 0x183145, border: 0x456276, teal: 0x38b8a5, incident: 0xe85b4e, selected: 0xffa16b, black: 0x05090d };

// This fictional basin has no registered geometry. Keep the marker explicitly
// approximate so it is useful in the demo without implying a sourced location.
const APPROXIMATE_DEMO_CENTERS: Record<string, [longitude: number, latitude: number]> = {
  'inc-flod-02': [-96.5, 38.5]
};

export function ExplorePage() {
  const { incidents, setSelectedIncidentId } = useIncident();
  const { setCurrentView } = useDemoRole();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<am5map.MapChart | null>(null);
  const pointsRef = useRef<am5map.MapPointSeries | null>(null);
  const linesRef = useRef<am5map.MapLineSeries | null>(null);
  const activePolygonRef = useRef<am5map.MapPolygon | null>(null);
  const spinRef = useRef<{ stop: () => void } | null>(null);
  const hotspotsRef = useRef<Hotspot[]>([]);
  const [evidenceByIncident, setEvidenceByIncident] = useState<Record<string, EvidenceRecord[]>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedCountry, setSelectedCountry] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all(incidents.map(async (incident) => {
      const response = await evidenceService.getEvidenceByIncident(incident.id);
      return [incident.id, response.data] as const;
    })).then((rows) => {
      if (!cancelled) setEvidenceByIncident(Object.fromEntries(rows));
    }).catch(() => {
      if (!cancelled) setEvidenceByIncident({});
    });
    return () => { cancelled = true; };
  }, [incidents]);

  const hotspots = useMemo(() => incidents.flatMap((incident) => {
    const config = getIncidentMapConfig(incident.id);
    const approximateCenter = APPROXIMATE_DEMO_CENTERS[incident.id];
    if (!config.hasGeographicData && !approximateCenter) return [];
    const [longitude, latitude] = config.hasGeographicData ? config.center : approximateCenter!;
    return [{
      incident,
      latitude,
      longitude,
      locationLabel: config.hasGeographicData ? 'configured map center' : 'approximate demo placement',
      evidence: latestEvidence(evidenceByIncident[incident.id] ?? [])
    }];
  }), [incidents, evidenceByIncident]);
  hotspotsRef.current = hotspots;
  const selected = hotspots.find((hotspot) => hotspot.incident.id === selectedId) ?? null;

  const startSpin = useCallback((chart: am5map.MapChart) => {
    spinRef.current?.stop();
    const rotation = chart.get('rotationX', 0);
    spinRef.current = chart.animate({ key: 'rotationX', from: rotation, to: rotation + 360, duration: 48000, loops: Infinity }) ?? null;
  }, []);

  const selectHotspot = useCallback((hotspot: Hotspot, point?: am5.DataItem<am5map.IMapPointSeriesDataItem>) => {
    activePolygonRef.current?.set('active', false);
    activePolygonRef.current = null;
    setSelectedCountry(null);
    setSelectedId(hotspot.incident.id);
    spinRef.current?.stop();
    spinRef.current = null;
    if (point) pointsRef.current?.zoomToDataItem(point, 1.7, true);
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let root: am5.Root;
    try {
      root = am5.Root.new(host);
      root.setThemes([animatedTheme.new(root)]);
      const chart = root.container.children.push(am5map.MapChart.new(root, {
        projection: am5map.geoOrthographic(), panX: 'rotateX', panY: 'rotateY',
        minZoomLevel: 0.55, zoomLevel: 0.9, homeZoomLevel: 0.9,
        homeGeoPoint: { longitude: 8, latitude: 14 }, animationDuration: 800,
        background: am5.Rectangle.new(root, { fill: am5.color(COLORS.black), fillOpacity: 0 })
      }));
      chartRef.current = chart;
      const ocean = chart.series.push(am5map.MapPolygonSeries.new(root, {}));
      ocean.mapPolygons.template.setAll({ fill: am5.color(COLORS.ocean), fillOpacity: 0.34, strokeOpacity: 0 });
      ocean.data.push({ geometry: am5map.getGeoRectangle(90, 180, -90, -180) });
      const graticule = chart.series.push(am5map.GraticuleSeries.new(root, {}));
      graticule.mapLines.template.setAll({ stroke: am5.color(0x83a2b5), strokeOpacity: 0.11, strokeWidth: 0.55 });
      const countries = chart.series.push(am5map.MapPolygonSeries.new(root, { geoJSON: worldLow }));
      countries.mapPolygons.template.setAll({ fill: am5.color(COLORS.land), fillOpacity: 0.94, stroke: am5.color(COLORS.border), strokeOpacity: 0.56, strokeWidth: 0.55, tooltipText: '{name}', interactive: true, cursorOverStyle: 'pointer' });
      countries.mapPolygons.template.states.create('hover', { fill: am5.color(0x28564f), fillOpacity: 1 });
      countries.mapPolygons.template.states.create('active', { fill: am5.color(0x236158), fillOpacity: 1 });
      countries.mapPolygons.template.events.on('click', (event) => {
        const polygon = event.target;
        const dataItem = polygon.dataItem;
        if (!dataItem) return;
        const wasActive = polygon.get('active');
        activePolygonRef.current?.set('active', false);
        activePolygonRef.current = null;
        setSelectedId(null);
        if (wasActive) {
          setSelectedCountry(null);
          chart.goHome(800);
          startSpin(chart);
          return;
        }
        polygon.set('active', true);
        activePolygonRef.current = polygon;
        const properties = dataItem.dataContext as { name?: string };
        setSelectedCountry(properties.name ?? null);
        spinRef.current?.stop();
        spinRef.current = null;
        countries.zoomToDataItem(dataItem as am5.DataItem<am5map.IMapPolygonSeriesDataItem>, true);
      });

      const points = chart.series.push(am5map.MapPointSeries.new(root, { latitudeField: 'latitude', longitudeField: 'longitude', altitudeField: 'altitude', clipBack: true }));
      pointsRef.current = points;
      points.bullets.push((bulletRoot, _series, dataItem) => {
        const point = dataItem.dataContext as GlobePoint;
        if (point.kind === 'apex') return undefined;
        const color = am5.color(point.selected ? COLORS.selected : COLORS.incident);
        const group = am5.Container.new(bulletRoot, { interactive: true, cursorOverStyle: 'pointer' });
        group.children.push(am5.Circle.new(bulletRoot, { radius: 9, fill: color, fillOpacity: 0.14, strokeOpacity: 0, animations: [{ key: 'scale', from: 1, to: 2.4, duration: 1500, loops: Infinity }, { key: 'opacity', from: 0.55, to: 0, duration: 1500, loops: Infinity }] }));
        group.children.push(am5.Circle.new(bulletRoot, { radius: point.selected ? 4.8 : 3.8, fill: color, stroke: am5.color(COLORS.black), strokeWidth: 1.3, tooltipText: '{title}' })).events.on('click', () => {
          const hotspot = hotspotsRef.current.find((item) => item.incident.id === point.incidentId);
          if (hotspot) selectHotspot(hotspot, dataItem);
        });
        return am5.Bullet.new(bulletRoot, { sprite: group });
      });
      const lines = chart.series.push(am5map.MapLineSeries.new(root, { pointSeries: points }));
      lines.mapLines.template.setAll({ stroke: am5.color(COLORS.incident), strokeOpacity: 0.56, strokeWidth: 0.8 });
      linesRef.current = lines;
      chart.set('zoomControl', am5map.ZoomControl.new(root, {}));
      chart.appear(700, 80);
      setReady(true);
      startSpin(chart);
      return () => {
        spinRef.current?.stop(); spinRef.current = null;
        chartRef.current = null; pointsRef.current = null; linesRef.current = null; activePolygonRef.current = null;
        root.dispose();
      };
    } catch (error) {
      console.error('Could not initialize the incident globe.', error);
      setFailed(true);
      setReady(true);
      return undefined;
    }
  }, [selectHotspot, startSpin]);

  useEffect(() => {
    const points = pointsRef.current;
    const lines = linesRef.current;
    if (!points || !lines) return;
    const mapPoints: GlobePoint[] = hotspots.flatMap(({ incident, latitude, longitude }) => {
      const isSelected = incident.id === selectedId;
      return [
        { id: `${incident.id}:ground`, incidentId: incident.id, kind: 'ground', title: incident.title, latitude, longitude, altitude: 0, selected: isSelected },
        { id: `${incident.id}:apex`, incidentId: incident.id, kind: 'apex', title: incident.title, latitude, longitude, altitude: 90000, selected: isSelected }
      ];
    });
    points.data.setAll(mapPoints);
    lines.data.setAll(hotspots.map(({ incident }) => ({ pointIds: [`${incident.id}:ground`, `${incident.id}:apex`] })));
  }, [hotspots, selectedId, ready]);

  const returnGlobal = () => {
    activePolygonRef.current?.set('active', false);
    activePolygonRef.current = null;
    setSelectedId(null);
    setSelectedCountry(null);
    chartRef.current?.goHome(850);
    const chart = chartRef.current;
    if (chart) startSpin(chart);
  };

  const openIncident = () => {
    if (!selected) return;
    setSelectedIncidentId(selected.incident.id);
    setCurrentView('overview');
  };

  return (
    <main className="explore-page">
      <header className="explore-heading">
        <p className="explore-kicker">CRISISLENS / GLOBAL VIEW</p>
        <h1>Incident globe</h1>
        <p>Rotate the Earth or select a mapped incident to inspect its evidence.</p>
      </header>
      <section className="explore-stage" aria-label="Interactive orthographic Earth">
        <div className="explore-chart" ref={hostRef} aria-label="Earth with country boundaries and incident markers" />
        {!ready && !failed && <div className="explore-chart-message"><LoaderCircle size={16} className="explore-spinner" /> Preparing the globe…</div>}
        {failed && <div className="explore-chart-message" role="alert">The globe could not be initialized. Incident list remains available.</div>}
        <aside className="explore-rail" aria-label="Incident information">
          <div className="explore-rail__heading"><div><p className="explore-kicker">INVESTIGATION</p><h2>{selected ? 'Incident details' : 'Incidents'}</h2></div><span>{incidents.length.toString().padStart(2, '0')}</span></div>
          {selected && <article className="explore-detail" aria-live="polite">
            <div className="explore-detail__type"><span />{selected.incident.hazardType}</div>
            <h3>{selected.incident.title}</h3>
            <p className="explore-detail__location"><MapPin size={13} /> {selected.incident.region} · {selected.latitude.toFixed(2)}°, {selected.longitude.toFixed(2)}° · {selected.locationLabel}</p>
            <dl>
              {selected.evidence && <>
                <div><dt>Last observed</dt><dd>{new Date(selected.evidence.observedAt).toLocaleString()}</dd></div>
                <div><dt>Latest source</dt><dd>{selected.evidence.sourceName}</dd></div>
                <div><dt>Review status</dt><dd>{selected.evidence.statusLabel}</dd></div>
              </>}
              {!selected.evidence && <div><dt>Evidence</dt><dd>No evidence records available.</dd></div>}
              {!selected.evidence && <div><dt>Last updated</dt><dd>{new Date(selected.incident.lastUpdatedAt).toLocaleString()}</dd></div>}
              <div><dt>Incident status</dt><dd>{selected.incident.lifecycle.replace(/_/g, ' ')}</dd></div>
            </dl>
            <div className="explore-detail__actions"><button className="explore-quiet-button" onClick={returnGlobal}><Home size={14} /> Global view</button><button className="explore-open-button" onClick={openIncident}>Open incident <ArrowUpRight size={14} /></button></div>
          </article>}
          {selectedCountry && <div className="explore-country-focus"><span>COUNTRY FOCUS</span><b>{selectedCountry}</b><small>Select an incident marker to inspect its evidence.</small></div>}
          <div className="explore-incident-list" aria-label="Incident list">
            {incidents.map((incident) => {
              const mapped = hotspots.find((hotspot) => hotspot.incident.id === incident.id);
              return <button key={incident.id} className={`explore-incident-row${selectedId === incident.id ? ' is-selected' : ''}`} onClick={() => {
                if (!mapped) return;
                const point = pointsRef.current?.dataItems.find((item) => (item.dataContext as GlobePoint).id === `${incident.id}:ground`);
                selectHotspot(mapped, point);
              }}>
                <span className={`explore-incident-dot${mapped ? '' : ' is-unmapped'}`} />
                <span><b>{incident.title}</b><small>{incident.hazardType} · {mapped ? (mapped.locationLabel === 'approximate demo placement' ? 'Approximate demo location' : incident.region) : 'Location unavailable'}</small></span>
                {mapped && <ArrowUpRight size={14} />}
              </button>;
            })}
            {!incidents.length && <p className="explore-list-empty">No incidents are available.</p>}
          </div>
          <p className="explore-rail__note">Northern River Basin uses an illustrative demo marker because its source data has no coordinates. It does not identify a verified location.</p>
        </aside>
        <button className="explore-home-control" onClick={returnGlobal} aria-label="Return to global view"><Home size={15} /> Global view</button>
        <div className="explore-map-hint"><RotateCcw size={12} /> Drag to rotate <span>·</span> Scroll to zoom</div>
      </section>
    </main>
  );
}
