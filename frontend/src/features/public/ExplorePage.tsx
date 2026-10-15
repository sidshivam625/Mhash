import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as am5 from '@amcharts/amcharts5';
import * as am5map from '@amcharts/amcharts5/map';
import am5geodata_worldLow from '@amcharts/amcharts5-geodata/worldLow';
import am5themes_Adaptive from '@amcharts/amcharts5/themes/Adaptive';
import am5themes_Animated from '@amcharts/amcharts5/themes/Animated';
import am5themes_Responsive from '@amcharts/amcharts5/themes/Responsive';
import { ArrowLeft, ArrowUpRight, Home, LoaderCircle, MapPin, RotateCcw } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { workspaceApi } from '@/api/workspaceApi';
import type { Overview } from '@/api/types/workspace';
import { useAsync } from '@/hooks/useAsync';
import { formatWhen } from '@/lib/time';
import { hotspotsFromOverviews, hotspotsWithScenarioFallbacks, type IncidentHotspot } from '@/lib/explore';
import { useIncident } from '@/state/IncidentContext';
import { useSession } from '@/state/SessionContext';

interface LoadResult {
  overviews: Map<string, Overview>;
  failed: number;
}

interface MapPoint {
  id: string;
  incidentId: string;
  kind: 'ground' | 'apex';
  title: string;
  latitude: number;
  longitude: number;
  altitude: number;
  selected: boolean;
}

const NAVY = 0x07111f;
const LAND = 0x183145;
const COUNTRY_EDGE = 0x456276;
const TEAL = 0x38b8a5;
const INCIDENT = 0xe85b4e;
const SELECTED = 0xffa16b;

export function ExplorePage() {
  const { bootstrap } = useSession();
  const { select: selectIncident } = useIncident();
  const navigate = useNavigate();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<am5map.MapChart | null>(null);
  const pointSeriesRef = useRef<am5map.MapPointSeries | null>(null);
  const lineSeriesRef = useRef<am5map.MapLineSeries | null>(null);
  const spinRef = useRef<{ stop: () => void } | null>(null);
  const activePolygonRef = useRef<am5map.MapPolygon | null>(null);
  const hotspotsRef = useRef<IncidentHotspot[]>([]);
  const selectCountryRef = useRef<(name: string | null) => void>(() => undefined);
  const [selected, setSelected] = useState<IncidentHotspot | null>(null);
  const [selectedCountry, setSelectedCountry] = useState<string | null>(null);
  const [chartReady, setChartReady] = useState(false);
  const [chartFailed, setChartFailed] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const reducedMotionRef = useRef(reducedMotion);

  const incidents = bootstrap.incidents;
  const incidentKeys = incidents.map(item => item.incident_key).join('|');
  const loadOverviews = useCallback(async (signal: AbortSignal): Promise<LoadResult> => {
    const settled = await Promise.allSettled(incidents.map(item => workspaceApi.overview(item.incident_key, undefined, signal)));
    const overviews = new Map<string, Overview>();
    let failed = 0;
    settled.forEach((result, index) => {
      const incident = incidents[index];
      if (result.status === 'fulfilled' && incident) overviews.set(incident.incident_key, result.value);
      else if (!signal.aborted) failed += 1;
    });
    return { overviews, failed };
  // The bootstrap incident list is stable; its keys are the request dependency.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incidentKeys]);
  const overviewState = useAsync(loadOverviews, [incidentKeys]);
  const mappedHotspots = useMemo(
    () => overviewState.data ? hotspotsFromOverviews(incidents, overviewState.data.overviews) : [],
    [incidents, overviewState.data]
  );
  const hotspots = useMemo(
    () => hotspotsWithScenarioFallbacks(incidents, mappedHotspots),
    [incidents, mappedHotspots]
  );
  const usingApproximateLocations = hotspots.some(hotspot => !mappedHotspots.some(mapped => mapped.id === hotspot.id));
  hotspotsRef.current = hotspots;
  reducedMotionRef.current = reducedMotion;

  const focusHotspot = useCallback((hotspot: IncidentHotspot) => {
    setSelected(hotspot);
    setSelectedCountry(null);
    spinRef.current?.stop();
    spinRef.current = null;
  }, []);
  selectCountryRef.current = setSelectedCountry;

  const startSpin = useCallback((chart: am5map.MapChart) => {
    if (reducedMotionRef.current) return;
    spinRef.current?.stop();
    const rotation = chart.get('rotationX', 0);
    spinRef.current = chart.animate({ key: 'rotationX', from: rotation, to: rotation + 360, duration: 42000, loops: Infinity }) ?? null;
  }, []);

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReducedMotion(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let root: am5.Root;
    try {
      root = am5.Root.new(host);
    } catch (error) {
      console.error('Could not create the amCharts root.', error);
      setChartFailed(true);
      setChartReady(true);
      return;
    }

    try {
    root.setThemes([
      am5themes_Animated.new(root),
      am5themes_Adaptive.new(root, { baseColor: TEAL, baseColor2: INCIDENT, count: 8, mapShade: true, keepContrast: true, dark: true }),
      am5themes_Responsive.new(root)
    ]);

    const chart = root.container.children.push(am5map.MapChart.new(root, {
      autoHome: true,
      panX: 'rotateX',
      panY: 'rotateY',
      projection: am5map.geoOrthographic(),
      boxZoom: 'shift',
      minZoomLevel: 0.5,
      zoomLevel: 0.95,
      homeZoomLevel: 0.95,
      homeGeoPoint: { longitude: 8, latitude: 14 },
      animationDuration: 800,
      background: am5.Rectangle.new(root, { fill: am5.color(NAVY), fillOpacity: 0 })
    }));
    chartRef.current = chart;

    const ocean = chart.series.push(am5map.MapPolygonSeries.new(root, {}));
    ocean.mapPolygons.template.setAll({ fill: am5.color(0x102538), fillOpacity: 0.34, strokeOpacity: 0 });
    ocean.data.push({ geometry: am5map.getGeoRectangle(90, 180, -90, -180) });

    const graticules = chart.series.push(am5map.GraticuleSeries.new(root, {}));
    graticules.mapLines.template.setAll({ stroke: am5.color(0x83a2b5), strokeOpacity: 0.11, strokeWidth: 0.55 });

    const countries = chart.series.push(am5map.MapPolygonSeries.new(root, { geoJSON: am5geodata_worldLow }));
    countries.mapPolygons.template.setAll({
      fill: am5.color(LAND),
      fillOpacity: 0.94,
      stroke: am5.color(COUNTRY_EDGE),
      strokeOpacity: 0.56,
      strokeWidth: 0.55,
      tooltipText: '{name}',
      interactive: true,
      cursorOverStyle: 'pointer'
    });
    countries.mapPolygons.template.states.create('hover', { fill: am5.color(0x28564f), fillOpacity: 1 });
    countries.mapPolygons.template.states.create('active', { fill: am5.color(0x236158), fillOpacity: 1 });

    let activePolygon: am5map.MapPolygon | null = null;
    countries.mapPolygons.template.events.on('click', event => {
      const polygon = event.target;
      const wasActive = polygon.get('active');
      activePolygon?.set('active', false);
      activePolygon = null;
      activePolygonRef.current = null;
      if (wasActive) {
        chart.goHome(800);
        selectCountryRef.current(null);
        startSpin(chart);
        return;
      }
      const dataItem = polygon.dataItem;
      if (!dataItem) return;
      polygon.set('active', true);
      activePolygon = polygon;
      activePolygonRef.current = polygon;
      const properties = dataItem.dataContext as { name?: string };
      selectCountryRef.current(properties.name ?? null);
      spinRef.current?.stop();
      spinRef.current = null;
      countries.zoomToDataItem(dataItem as am5.DataItem<am5map.IMapPolygonSeriesDataItem>, true);
    });

    const points = chart.series.push(am5map.MapPointSeries.new(root, {
      latitudeField: 'latitude',
      longitudeField: 'longitude',
      altitudeField: 'altitude',
      clipBack: true
    }));
    pointSeriesRef.current = points;
    points.bullets.push((bulletRoot, _series, dataItem) => {
      const mapPoint = dataItem.dataContext as MapPoint;
      if (mapPoint.kind !== 'ground') return undefined;
      const color = am5.color(mapPoint.selected ? SELECTED : INCIDENT);
      const group = am5.Container.new(bulletRoot, { interactive: true, cursorOverStyle: 'pointer' });
      group.children.push(am5.Circle.new(bulletRoot, {
        radius: 6,
        fill: color,
        fillOpacity: 0.2,
        strokeOpacity: 0,
        animations: [
          { key: 'scale', from: 1, to: 2.8, duration: 1400, easing: 'cubic', ease: 'out', loops: 0 },
          { key: 'opacity', from: 0.68, to: 0, duration: 1400, easing: 'cubic', ease: 'out', loops: 0 }
        ]
      }));
      group.children.push(am5.Circle.new(bulletRoot, {
        radius: mapPoint.selected ? 4.6 : 3.7,
        fill: color,
        stroke: am5.color(NAVY),
        strokeWidth: 1.3,
        tooltipText: '{title}'
      })).events.on('click', () => {
        const hotspot = hotspotsRef.current.find(item => item.id === mapPoint.incidentId);
        if (!hotspot) return;
        focusHotspot(hotspot);
        points.zoomToDataItem(dataItem, 1.65, true);
      });
      return am5.Bullet.new(bulletRoot, { sprite: group });
    });

    const beams = chart.series.push(am5map.MapLineSeries.new(root, { pointSeries: points }));
    beams.mapLines.template.setAll({
      stroke: am5.color(INCIDENT),
      strokeOpacity: 0.66,
      strokeWidth: 0.85
    });
    lineSeriesRef.current = beams;

    const zoomControl = chart.set('zoomControl', am5map.ZoomControl.new(root, {}));
    zoomControl.homeButton.set('visible', false);

    chart.appear(1000, 100);
    setChartReady(true);
    startSpin(chart);

    return () => {
      spinRef.current?.stop();
      spinRef.current = null;
      chartRef.current = null;
      pointSeriesRef.current = null;
      lineSeriesRef.current = null;
      activePolygonRef.current = null;
      root.dispose();
    };
    } catch (error) {
      console.error('Could not initialize the amCharts globe.', error);
      spinRef.current?.stop();
      spinRef.current = null;
      root.dispose();
      chartRef.current = null;
      pointSeriesRef.current = null;
      lineSeriesRef.current = null;
      setChartFailed(true);
      setChartReady(true);
      return undefined;
    }
  // Construct one amCharts root for this mounted page and dispose it during route change/unmount.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const pointSeries = pointSeriesRef.current;
    const lineSeries = lineSeriesRef.current;
    if (!pointSeries || !lineSeries) return;
    const mapPoints: MapPoint[] = hotspots.flatMap(hotspot => {
      const selectedPoint = selected?.id === hotspot.id;
      return [
        { id: `${hotspot.id}:ground`, incidentId: hotspot.id, kind: 'ground', title: hotspot.name, latitude: hotspot.lat, longitude: hotspot.lng, altitude: 0, selected: selectedPoint },
        { id: `${hotspot.id}:apex`, incidentId: hotspot.id, kind: 'apex', title: hotspot.name, latitude: hotspot.lat, longitude: hotspot.lng, altitude: 110000, selected: selectedPoint }
      ];
    });
    pointSeries.data.setAll(mapPoints);
    lineSeries.data.setAll(hotspots.map(hotspot => ({ pointIds: [`${hotspot.id}:ground`, `${hotspot.id}:apex`] })));
  }, [hotspots, selected]);

  useEffect(() => {
    if (reducedMotion) {
      spinRef.current?.stop();
      spinRef.current = null;
      return;
    }
    if (!chartReady || selected || selectedCountry) return;
    const chart = chartRef.current;
    if (chart) startSpin(chart);
  }, [chartReady, reducedMotion, selected, selectedCountry, startSpin]);

  const returnGlobal = () => {
    activePolygonRef.current?.set('active', false);
    activePolygonRef.current = null;
    setSelected(null);
    setSelectedCountry(null);
    chartRef.current?.goHome(850);
    const chart = chartRef.current;
    if (chart) startSpin(chart);
  };

  const openIncident = () => {
    if (!selected || selected.data_mode === 'demo') return;
    selectIncident(selected.incident_key);
    navigate('/situation');
  };
  const latestText = (hotspot: IncidentHotspot) => hotspot.timestamp ? formatWhen(hotspot.timestamp, hotspot.time_zone) : null;

  return (
    <main className="explore-page">
      <header className="explore-topbar">
        <div className="explore-topbar__lines" aria-hidden="true"><span /><span /></div>
        <Link className="explore-brand" to="/" aria-label="CrisisLens home"><img src="/crisislens-logo.svg" alt="CrisisLens — Disaster Information Verification & Intelligence" /></Link>
      </header>

      <section className="explore-heading" aria-labelledby="explore-title">
        <p className="explore-kicker">CRISISLENS / GLOBAL VIEW</p>
        <h1 id="explore-title">Incident globe</h1>
        <p>Rotate the Earth or select a marker to inspect its evidence.</p>
      </section>

      <div className="explore-stage" aria-label="Interactive orthographic Earth">
        <div className="explore-chart" ref={hostRef} aria-label="Earth with country boundaries and incident markers" />
        {!chartReady && !chartFailed && <div className="explore-chart-message"><LoaderCircle size={17} className="explore-spinner" /> Preparing the globe…</div>}
        {chartFailed && <div className="explore-chart-message" role="alert">The globe could not be initialized. Incident details are still available.</div>}
        {overviewState.loading && <div className="explore-fetch-state">Loading incident locations…</div>}
        {usingApproximateLocations && <div className="explore-demo-tag">Approximate scenario centers shown where source geometry is unavailable</div>}
        {overviewState.data?.failed ? <div className="explore-fetch-warning">Some incident overviews were unavailable.</div> : null}

        <aside className="explore-rail" aria-label="Incident information">
          <div className="explore-rail__heading"><div><p className="explore-kicker">INVESTIGATION</p><h2>{selected ? 'Incident details' : 'Mapped incidents'}</h2></div><span>{hotspots.length.toString().padStart(2, '0')}</span></div>

          {selected && <article className="explore-detail" aria-live="polite">
            <div className="explore-detail__type"><span />{selected.hazard_type}{selected.data_mode === 'demo' && <b>DEMO</b>}</div>
            <h3>{selected.name}</h3>
            <p className="explore-detail__location"><MapPin size={13} /> {selected.lat.toFixed(2)}°, {selected.lng.toFixed(2)}° · approximate mapped center</p>
            <dl>
              {latestText(selected) && <div><dt>Last observed</dt><dd>{latestText(selected)}</dd></div>}
              {selected.source && <div><dt>Latest source</dt><dd>{selected.source}</dd></div>}
              {selected.freshness && <div><dt>Evidence freshness</dt><dd>{selected.freshness}</dd></div>}
              {selected.review_state && <div><dt>Latest review</dt><dd>{selected.review_state.replaceAll('_', ' ')}</dd></div>}
            </dl>
            <div className="explore-detail__actions">
              <button className="explore-quiet-button" onClick={returnGlobal}><ArrowLeft size={14} /> Global view</button>
              {selected.data_mode === 'demo' ? <span className="explore-demo-inline">Illustrative sample</span> : <button className="explore-open-button" onClick={openIncident}>Open incident <ArrowUpRight size={14} /></button>}
            </div>
          </article>}

          {selectedCountry && <div className="explore-country-focus"><span>COUNTRY FOCUS</span><b>{selectedCountry}</b><small>Select an incident marker for its evidence details.</small></div>}

          <div className="explore-incident-list" aria-label="Incident markers">
            {hotspots.map(hotspot => <button key={hotspot.id} className={`explore-incident-row${selected?.id === hotspot.id ? ' is-selected' : ''}`} onClick={() => {
              focusHotspot(hotspot);
              const series = pointSeriesRef.current;
              const point = series?.dataItems.find(item => (item.dataContext as MapPoint).id === `${hotspot.id}:ground`);
              if (series && point) series.zoomToDataItem(point, 1.65, true);
            }}>
              <span className="explore-incident-dot" />
              <span><b>{hotspot.name}</b><small>{hotspot.hazard_type}{latestText(hotspot) ? ` · ${latestText(hotspot)}` : ' · time unknown'}</small></span>
              <ArrowUpRight size={14} />
            </button>)}
            {!hotspots.length && <p className="explore-list-empty">No incidents with mapped locations.</p>}
          </div>
          <p className="explore-rail__note">Markers show the approximate center of mapped places. A missing detail is not inferred.</p>
        </aside>

        <button className="explore-home-control" onClick={returnGlobal} aria-label="Return to global view"><Home size={15} /> Global view</button>
        <div className="explore-map-hint"><RotateCcw size={12} /> Drag to rotate <span>·</span> Scroll to zoom <span>·</span> Shift-drag to box zoom</div>
      </div>
    </main>
  );
}
