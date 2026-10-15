import { lazy, Suspense } from 'react';
import type { GeoMapProps } from './GeoMap';

// The map library is large, so its code is fetched only when a screen actually shows a map.
const Inner = lazy(() => import('./GeoMap').then(module => ({ default: module.GeoMap })));

export function GeoMap(props: GeoMapProps) {
  return (
    <Suspense fallback={<div className="geomap__canvas geomap__loading" style={{ height: props.height ?? 460 }} role="status">Loading the map…</div>}>
      <Inner {...props} />
    </Suspense>
  );
}
