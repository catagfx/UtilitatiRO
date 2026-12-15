import { Droplets, ExternalLink, FileCheck2, MapPin, Search, Users } from 'lucide-react';
import maplibregl from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-csp-worker.js?url';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Currency, WaterOperator, WaterResponse } from '../types/api';
import { getCountyLabel } from '../utils/counties';
import { convertCurrency, fmtNum, fmtShortDateRo, shortHash } from '../utils/format';

maplibregl.setWorkerUrl(maplibreWorkerUrl);

interface WaterMapViewProps {
  selectedCounty: string;
  onCountyChange: (county: string) => void;
  expertMode: boolean;
  currency: Currency;
  fxEurRon: number;
  includeVat: boolean;
}

type WaterMetric = 'total' | 'water' | 'sewerage';

interface GeoFeature {
  type: 'Feature';
  properties: Record<string, unknown>;
  geometry: {
    type: 'Polygon' | 'MultiPolygon';
    coordinates: number[][][] | number[][][][];
  };
}

interface GeoCollection {
  type: 'FeatureCollection';
  features: GeoFeature[];
}

const WATER_PRESETS = [
  { label: '1 persoană', m3: 4 },
  { label: '2 persoane', m3: 8 },
  { label: 'Familie (3–4 pers.)', m3: 14 },
  { label: 'Casă / grădină', m3: 20 },
];

function getOperatorMetric(op: WaterOperator, metric: WaterMetric, includeVat: boolean): number {
  if (metric === 'water') return includeVat ? op.water_with_vat : op.water_no_vat;
  if (metric === 'sewerage') return includeVat ? op.sewerage_with_vat : op.sewerage_no_vat;
  return includeVat ? op.total_with_vat : op.total_no_vat;
}

function colorForValue(val: number | null, min: number, max: number): string {
  if (val === null) return '#DCE3EC';
  const t = max > min ? Math.max(0, Math.min(1, (val - min) / (max - min))) : 0.5;
  const stops = ['#C9EAE7', '#7ECBC5', '#2FA39C', '#0A7B75', '#064E4B'];
  const idx = Math.min(stops.length - 1, Math.floor(t * stops.length));
  return stops[idx];
}

function computeFeatureCenter(feature: GeoFeature): [number, number] {
  let minLon = 999, maxLon = -999, minLat = 999, maxLat = -999;
  const scan = (ring: number[][]) => {
    for (const [lon, lat] of ring) {
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }
  };
  if (feature.geometry.type === 'Polygon') {
    for (const ring of feature.geometry.coordinates as number[][][]) scan(ring);
  } else {
    for (const poly of feature.geometry.coordinates as number[][][][]) {
      for (const ring of poly) scan(ring);
    }
  }
  return [(minLon + maxLon) / 2, (minLat + maxLat) / 2];
}

export function WaterMapView({
  selectedCounty,
  onCountyChange,
  expertMode,
  currency,
  fxEurRon,
  includeVat,
}: WaterMapViewProps) {
  const [waterData, setWaterData] = useState<WaterResponse | null>(null);
  const [geoRaw, setGeoRaw] = useState<GeoCollection | null>(null);
  const [metric, setMetric] = useState<WaterMetric>('total');
  const [monthlyM3, setMonthlyM3] = useState<number>(8);
  const [searchQuery, setSearchQuery] = useState('');
  const [hoveredCounty, setHoveredCounty] = useState<string | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  const effectiveVat = expertMode ? includeVat : true;
  const effectiveCurrency: Currency = expertMode ? currency : 'RON';
  const moneyUnit = effectiveCurrency === 'EUR' ? 'EUR' : 'lei';

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const popupRef = useRef<maplibregl.Popup | null>(null);
  const mapReadyRef = useRef(false);
  const latestGeoRef = useRef<GeoCollection | null>(null);
  const currencyRef = useRef(effectiveCurrency);
  const fxRef = useRef(fxEurRon);
  currencyRef.current = effectiveCurrency;
  fxRef.current = fxEurRon;

  useEffect(() => {
    Promise.all([
      fetch('/api/water').then((r) => r.json() as Promise<WaterResponse>),
      fetch('/api/water/geojson').then((r) => r.json() as Promise<GeoCollection>),
    ]).then(([w, geo]) => {
      setWaterData(w);
      setGeoRaw(geo);
    });
  }, []);

  const { enrichedGeo, minVal, maxVal } = useMemo(() => {
    if (!geoRaw || !waterData) return { enrichedGeo: null, minVal: 11, maxVal: 24 };
    const values = waterData.operators.map((op) => getOperatorMetric(op, metric, effectiveVat));
    const min = Math.min(...values);
    const max = Math.max(...values);

    const features: GeoFeature[] = geoRaw.features.map((f) => {
      const countyName = String(f.properties.name || '');
      const op = waterData.by_county[countyName] || null;
      const val = op ? getOperatorMetric(op, metric, effectiveVat) : null;
      return {
        ...f,
        properties: {
          name: countyName,
          display_name: getCountyLabel(countyName),
          has_data: Boolean(op),
          operator_id: op?.id || '',
          operator_name: op?.name || '',
          metric_value: val ?? -1,
          fill_color: colorForValue(val, min, max),
          is_selected: countyName === selectedCounty,
        },
      };
    });

    return {
      enrichedGeo: { type: 'FeatureCollection' as const, features },
      minVal: min,
      maxVal: max,
    };
  }, [geoRaw, waterData, metric, effectiveVat, selectedCounty]);

  latestGeoRef.current = enrichedGeo;

  useEffect(() => {
    if (!mapContainerRef.current || !enrichedGeo || webglFailed) return;

    if (!mapRef.current) {
      try {
        const map = new maplibregl.Map({
          container: mapContainerRef.current,
          center: [24.95, 45.95],
          zoom: 5.7,
          minZoom: 4.8,
          maxZoom: 9.5,
          attributionControl: false,
          canvasContextAttributes: { antialias: true, preserveDrawingBuffer: true },
          style: {
            version: 8,
            sources: {},
            layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#EEF3F8' } }],
          },
        });

        map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
        const popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 12 });
        popupRef.current = popup;

        const setupLayers = () => {
          if (mapReadyRef.current) return;
          mapReadyRef.current = true;
          const initialGeo = latestGeoRef.current;
          if (!initialGeo) return;

          map.addSource('romania', { type: 'geojson', data: initialGeo as never });
          map.addLayer({
            id: 'counties-fill',
            type: 'fill',
            source: 'romania',
            paint: { 'fill-color': ['get', 'fill_color'], 'fill-opacity': 0.94 },
          });
          map.addLayer({
            id: 'counties-outline',
            type: 'line',
            source: 'romania',
            paint: { 'line-color': '#FFFFFF', 'line-width': 1.2 },
          });
          map.addLayer({
            id: 'counties-selected',
            type: 'line',
            source: 'romania',
            filter: ['==', ['get', 'is_selected'], true],
            paint: { 'line-color': '#102033', 'line-width': 2.8 },
          });

          map.fitBounds([[20.2, 43.6], [29.75, 48.3]], { padding: 26, duration: 0 });

          map.on('mousemove', 'counties-fill', (e) => {
            map.getCanvas().style.cursor = 'pointer';
            const feat = e.features?.[0];
            if (!feat) return;
            const county = String(feat.properties?.name || '');
            const displayName = String(feat.properties?.display_name || county);
            const opName = String(feat.properties?.operator_name || '');
            const rawVal = Number(feat.properties?.metric_value);
            setHoveredCounty(displayName);
            const cur = currencyRef.current;
            const fx = fxRef.current;
            popup
              .setLngLat(e.lngLat)
              .setHTML(
                `<div style="font-size:14px;font-weight:700">${displayName}</div>` +
                  `<div style="font-size:12px;color:#44576D">${opName}</div>` +
                  `<div style="font-size:15px;font-weight:700;margin-top:4px;color:#0A7B75">${fmtNum(
                    convertCurrency(rawVal, cur, fx),
                    2,
                  )} ${cur === 'EUR' ? 'EUR' : 'lei'}/m³</div>`,
              )
              .addTo(map);
          });

          map.on('mouseleave', 'counties-fill', () => {
            map.getCanvas().style.cursor = '';
            setHoveredCounty(null);
            popup.remove();
          });

          map.on('click', 'counties-fill', (e) => {
            const county = String(e.features?.[0]?.properties?.name || '');
            if (county) onCountyChange(county);
          });
        };

        if (map.isStyleLoaded()) setupLayers();
        else map.once('load', setupLayers);

        mapRef.current = map;
      } catch {
        setWebglFailed(true);
      }
    } else if (mapReadyRef.current) {
      const src = mapRef.current.getSource('romania') as maplibregl.GeoJSONSource | undefined;
      if (src) src.setData(enrichedGeo as never);
    }
  }, [enrichedGeo, webglFailed, onCountyChange]);

  useEffect(() => {
    return () => {
      mapReadyRef.current = false;
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, []);

  const focusOperator = (op: WaterOperator) => {
    const county = op.counties[0];
    if (!county) return;
    onCountyChange(county);
    if (mapRef.current && geoRaw) {
      const feat = geoRaw.features.find((f) => f.properties.name === county);
      if (feat) mapRef.current.flyTo({ center: computeFeatureCenter(feat), zoom: 6.5, duration: 450 });
    }
  };

  const selectedOperator = waterData?.by_county[selectedCounty] || waterData?.operators[0] || null;
  const avgNational = waterData
    ? effectiveVat
      ? waterData.summary.avg_total_with_vat
      : waterData.summary.avg_total_no_vat
    : 18.54;
  const selectedTotal = selectedOperator
    ? effectiveVat
      ? selectedOperator.total_with_vat
      : selectedOperator.total_no_vat
    : 0;
  const diffVsAvgPct = avgNational > 0 ? ((selectedTotal - avgNational) / avgNational) * 100 : 0;

  const filteredOperators = useMemo(() => {
    const list = waterData?.operators ?? [];
    if (!searchQuery.trim()) return list;
    const q = searchQuery.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return list.filter((op) => {
      const hay = `${op.name} ${op.city} ${op.counties.map(getCountyLabel).join(' ')}`
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
      return hay.includes(q);
    });
  }, [waterData, searchQuery]);

  return (
    <div className="space-y-6">
      {/* Big Friendly Answer Card for User's County + Monthly Estimator */}
      {selectedOperator && (
        <section className="bg-surface border border-border rounded-2xl p-6 shadow-[0_1px_3px_rgba(16,32,51,0.04)] space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 text-sm font-semibold text-water">
                <MapPin className="w-4 h-4" />
                <span>Prețul apei în județul {getCountyLabel(selectedCounty)}</span>
              </div>
              <h1 className="text-2xl sm:text-[26px] font-bold text-ink">
                {selectedOperator.name}
              </h1>
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <span
                  className={`px-3 py-1 rounded-full font-semibold ${
                    diffVsAvgPct <= 0
                      ? 'bg-positive-soft text-positive'
                      : 'bg-warning-soft text-warning'
                  }`}
                >
                  {diffVsAvgPct <= 0
                    ? `Cu ${fmtNum(Math.abs(diffVsAvgPct), 0)}% mai ieftin decât media din țară`
                    : `Cu ${fmtNum(diffVsAvgPct, 0)}% peste media din țară (${fmtNum(avgNational, 2)} lei/m³)`}
                </span>
                <a
                  href={selectedOperator.source_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-water font-semibold hover:underline"
                >
                  <span>Tarif oficial</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>

            {/* Price tiles */}
            <div className="grid grid-cols-3 gap-2.5 sm:min-w-[380px]">
              <div className="p-3.5 rounded-xl bg-canvas border border-border text-center">
                <div className="text-xs text-ink-muted font-medium">Apă potabilă</div>
                <div className="mt-1 text-xl font-bold tabular-nums text-ink">
                  {fmtNum(
                    convertCurrency(
                      effectiveVat ? selectedOperator.water_with_vat : selectedOperator.water_no_vat,
                      effectiveCurrency,
                      fxEurRon,
                    ),
                    2,
                  )}
                </div>
                <div className="text-xs text-ink-subtle">{moneyUnit}/m³</div>
              </div>
              <div className="p-3.5 rounded-xl bg-canvas border border-border text-center">
                <div className="text-xs text-ink-muted font-medium">Canalizare</div>
                <div className="mt-1 text-xl font-bold tabular-nums text-ink">
                  {fmtNum(
                    convertCurrency(
                      effectiveVat ? selectedOperator.sewerage_with_vat : selectedOperator.sewerage_no_vat,
                      effectiveCurrency,
                      fxEurRon,
                    ),
                    2,
                  )}
                </div>
                <div className="text-xs text-ink-subtle">{moneyUnit}/m³</div>
              </div>
              <div className="p-3.5 rounded-xl bg-water-soft border border-water/30 text-center">
                <div className="text-xs text-water font-bold">Total / m³</div>
                <div className="mt-1 text-xl font-bold tabular-nums text-ink">
                  {fmtNum(convertCurrency(selectedTotal, effectiveCurrency, fxEurRon), 2)}
                </div>
                <div className="text-xs text-water font-medium">{effectiveVat ? 'TVA 11% inclus' : 'fără TVA'}</div>
              </div>
            </div>
          </div>

          {/* Simple Water Bill Calculator */}
          <div className="pt-4 border-t border-border/80 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                <Users className="w-4 h-4 text-water" />
                <span>Cât plătești estimativ pe lună la apă în {getCountyLabel(selectedCounty)}?</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {WATER_PRESETS.map((p) => (
                  <button
                    key={p.m3}
                    type="button"
                    onClick={() => setMonthlyM3(p.m3)}
                    className={`px-3.5 py-2 rounded-xl border text-sm font-semibold transition-colors cursor-pointer ${
                      monthlyM3 === p.m3
                        ? 'bg-water text-white border-water'
                        : 'bg-canvas text-ink border-border hover:bg-surface-subtle'
                    }`}
                  >
                    {p.label} ({p.m3} m³)
                  </button>
                ))}
              </div>
            </div>

            <div className="bg-canvas border border-border rounded-xl px-5 py-3.5 flex items-baseline gap-2 shrink-0">
              <span className="text-sm text-ink-muted">Factură estimată:</span>
              <span className="text-2xl font-bold tabular-nums text-water">
                ~{fmtNum(convertCurrency(selectedTotal * monthlyM3, effectiveCurrency, fxEurRon), 0)} {moneyUnit}/lună
              </span>
            </div>
          </div>

          {expertMode && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-border/60 text-xs text-ink-muted">
              <span className="inline-flex items-center gap-1.5">
                <FileCheck2 className="w-4 h-4 text-water" />
                {selectedOperator.approval_ref} · aplicat din {fmtShortDateRo(selectedOperator.effective_from)}
              </span>
              {waterData?.snapshot && (
                <span className="font-mono">
                  data/water-tariffs.json · SHA-256: {shortHash(waterData.snapshot.content_hash)}
                </span>
              )}
            </div>
          )}
        </section>
      )}

      {/* Map + Easy Searchable County List */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Interactive Romania Map */}
        <div className="lg:col-span-7 bg-surface border border-border rounded-2xl overflow-hidden shadow-[0_1px_3px_rgba(16,32,51,0.04)]">
          <div className="px-5 py-4 border-b border-border flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-ink flex items-center gap-2">
                <Droplets className="w-4 h-4 text-water" />
                Apasă pe orice județ de pe hartă
              </h2>
              <p className="text-xs text-ink-muted mt-0.5">
                {hoveredCounty ? `Județ: ${hoveredCounty}` : 'Toate cele 42 de județe ale României, colorate după tarif'}
              </p>
            </div>

            {expertMode && (
              <div className="inline-flex rounded-lg border border-border bg-canvas p-0.5 text-xs">
                {([['total', 'Total'], ['water', 'Apă'], ['sewerage', 'Canal']] as Array<[WaterMetric, string]>).map(
                  ([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setMetric(id)}
                      className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                        metric === id ? 'bg-water text-white' : 'text-ink-muted'
                      }`}
                    >
                      {label}
                    </button>
                  ),
                )}
              </div>
            )}
          </div>

          <div className="relative h-[440px] w-full bg-[#EEF3F8]">
            {!webglFailed ? (
              <div ref={mapContainerRef} className="w-full h-full" />
            ) : (
              <div className="p-6 text-sm text-ink-muted">Folosește lista din dreapta pentru a alege județul.</div>
            )}

            <div className="absolute bottom-3 left-3 bg-surface/95 border border-border rounded-xl px-3.5 py-2.5 text-xs space-y-1.5 shadow-xs">
              <div className="font-semibold text-ink">Mai ieftin → Mai scump ({moneyUnit}/m³)</div>
              <div className="flex items-center gap-1">
                {['#C9EAE7', '#7ECBC5', '#2FA39C', '#0A7B75', '#064E4B'].map((c) => (
                  <span key={c} className="w-7 h-3 rounded-[2px] inline-block" style={{ backgroundColor: c }} />
                ))}
              </div>
              <div className="flex items-center justify-between font-mono text-[11px] text-ink-muted">
                <span>{fmtNum(convertCurrency(minVal, effectiveCurrency, fxEurRon), 2)}</span>
                <span>{fmtNum(convertCurrency(maxVal, effectiveCurrency, fxEurRon), 2)}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Searchable Operator / County List */}
        <div className="lg:col-span-5 bg-surface border border-border rounded-2xl overflow-hidden shadow-[0_1px_3px_rgba(16,32,51,0.04)]">
          <div className="p-4 border-b border-border space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-ink">Clasament pe județe</h2>
              <span className="text-xs text-ink-muted font-medium">De la cel mai ieftin</span>
            </div>
            <div className="relative">
              <Search className="w-4 h-4 text-ink-subtle absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Caută orașul sau județul tău (ex: Cluj, Iași...)"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-canvas border border-border text-sm text-ink placeholder:text-ink-subtle"
              />
            </div>
          </div>

          <div className="max-h-[410px] overflow-y-auto divide-y divide-border">
            {filteredOperators.map((op, idx) => {
              const val = getOperatorMetric(op, metric, effectiveVat);
              const active = op.counties.includes(selectedCounty);
              return (
                <button
                  key={op.id}
                  type="button"
                  onClick={() => focusOperator(op)}
                  className={`w-full px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                    active ? 'bg-water-soft' : 'hover:bg-canvas'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-[15px] text-ink truncate">
                      <span className="text-ink-subtle text-xs mr-2">{idx + 1}.</span>
                      {op.counties.map(getCountyLabel).join(', ')}
                    </div>
                    <div className="text-xs text-ink-muted pl-5 truncate">{op.name}</div>
                  </div>
                  <div className="font-bold tabular-nums text-[15px] text-ink shrink-0">
                    {fmtNum(convertCurrency(val, effectiveCurrency, fxEurRon), 2)}{' '}
                    <span className="text-xs font-normal text-ink-muted">{moneyUnit}/m³</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
}
