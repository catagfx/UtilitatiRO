import { Droplets, ExternalLink, FileCheck2, MapPin, Search, Users } from 'lucide-react';
import maplibregl from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-csp-worker.js?url';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Currency, WaterOperator, WaterResponse } from '../types/api';
import { cn } from '../utils/cn';
import { apiUrl } from '../utils/api';
import { getCountyLabel } from '../utils/counties';
import { convertCurrency, fmtNum, fmtShortDateRo, shortHash } from '../utils/format';
import { getPublicShareLink } from '../utils/share';
import { WhatsAppButton } from './WhatsAppButton';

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
  { label: '1 pers.', m3: 4 },
  { label: '2 pers.', m3: 8 },
  { label: '3–4 pers.', m3: 14 },
  { label: 'Casă', m3: 20 },
];

function getOperatorMetric(op: WaterOperator, metric: WaterMetric, includeVat: boolean): number {
  if (metric === 'water') return includeVat ? op.water_with_vat : op.water_no_vat;
  if (metric === 'sewerage') return includeVat ? op.sewerage_with_vat : op.sewerage_no_vat;
  return includeVat ? op.total_with_vat : op.total_no_vat;
}

function colorForValue(val: number | null, min: number, max: number): string {
  if (val === null) return '#DCE3EC';
  const t = max > min ? Math.max(0, Math.min(1, (val - min) / (max - min))) : 0.5;
  const stops = ['#C9EAE7', '#7ECBC5', '#2FA39C', '#0D6E6E', '#064E4B'];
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
  const countyLabel = getCountyLabel(selectedCounty);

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
      fetch(apiUrl('/api/water')).then((r) => r.json() as Promise<WaterResponse>),
      fetch(apiUrl('/api/water/geojson')).then((r) => r.json() as Promise<GeoCollection>),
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
            layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#EEF2F6' } }],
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
            paint: { 'line-color': '#111827', 'line-width': 2.8 },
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
                  `<div style="font-size:12px;color:#4B5563">${opName}</div>` +
                  `<div style="font-size:15px;font-weight:700;margin-top:4px;color:#0D6E6E">${fmtNum(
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

  const whatsAppWaterMessage = useMemo(() => {
    const shareLink = getPublicShareLink(selectedCounty, 'water');
    if (!selectedOperator) return `Vezi prețul apei în ${countyLabel} pe UtilitățiRO: ${shareLink}`;
    return (
      `Tariful apei în ${countyLabel} (${selectedOperator.name}):\n` +
      `• Apă potabilă: ${fmtNum(selectedOperator.water_with_vat, 2)} lei/m³\n` +
      `• Canalizare: ${fmtNum(selectedOperator.sewerage_with_vat, 2)} lei/m³\n` +
      `• Total (TVA 11% inclus): ${fmtNum(selectedOperator.total_with_vat, 2)} lei/m³\n` +
      `• Estimare pentru ${monthlyM3} m³/lună: ~${fmtNum(selectedOperator.total_with_vat * monthlyM3, 0)} lei/lună\n\n` +
      `Vezi harta tarifelor pe toate cele 42 de județe: ${shareLink}`
    );
  }, [selectedCounty, countyLabel, selectedOperator, monthlyM3]);

  return (
    <div className="space-y-8">
      {/* County Answer Card + Monthly Estimator */}
      {selectedOperator && (
        <section className="bg-surface border border-border rounded-xl p-6 sm:p-8 space-y-6">
          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-6">
            <div className="space-y-2">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-subtle">
                <MapPin className="size-3.5 text-water" aria-hidden="true" />
                <span>Apă și canalizare · {countyLabel}</span>
              </div>
              <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-ink leading-tight">
                {selectedOperator.name}
              </h1>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm pt-0.5">
                <span
                  className={cn(
                    'font-semibold',
                    diffVsAvgPct <= 0 ? 'text-positive' : 'text-warning',
                  )}
                >
                  {diffVsAvgPct <= 0
                    ? `Cu ${fmtNum(Math.abs(diffVsAvgPct), 0)}% sub media națională`
                    : `Cu ${fmtNum(diffVsAvgPct, 0)}% peste media națională (${fmtNum(avgNational, 2)} lei/m³)`}
                </span>
                <a
                  href={selectedOperator.source_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-primary font-semibold hover:underline"
                >
                  <span>Tarif oficial operator</span>
                  <ExternalLink className="size-3.5" aria-hidden="true" />
                </a>
              </div>
            </div>

            {/* Unified 3-cell Tariff Strip */}
            <div className="grid grid-cols-3 divide-x divide-border border border-border rounded-lg bg-canvas sm:min-w-[390px] shrink-0">
              <div className="p-3.5 text-center">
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
              <div className="p-3.5 text-center">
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
              <div className="p-3.5 text-center bg-surface rounded-r-lg">
                <div className="text-xs text-water font-semibold">Total / m³</div>
                <div className="mt-1 text-xl font-bold tabular-nums text-ink">
                  {fmtNum(convertCurrency(selectedTotal, effectiveCurrency, fxEurRon), 2)}
                </div>
                <div className="text-xs text-ink-muted">{effectiveVat ? 'TVA 11% inclus' : 'fără TVA'}</div>
              </div>
            </div>
          </div>

          {/* Monthly Bill Estimator + WhatsApp */}
          <div className="pt-5 border-t border-border flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                <Users className="size-4 text-ink-muted" aria-hidden="true" />
                <span>Cât plătești estimativ pe lună în {countyLabel}:</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {WATER_PRESETS.map((p) => (
                  <button
                    key={p.m3}
                    type="button"
                    onClick={() => setMonthlyM3(p.m3)}
                    className={cn(
                      'min-h-10 px-3.5 py-2 rounded-lg border text-sm font-semibold transition-colors duration-150 cursor-pointer',
                      monthlyM3 === p.m3
                        ? 'bg-primary text-white border-primary'
                        : 'bg-canvas text-ink border-border hover:bg-surface-subtle',
                    )}
                  >
                    {p.label} ({p.m3} m³)
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <div className="bg-canvas border border-border rounded-lg px-4 py-2.5 flex items-baseline gap-2">
                <span className="text-xs font-medium text-ink-muted">Estimat lunar:</span>
                <span className="text-2xl font-bold tabular-nums text-ink">
                  ~{fmtNum(convertCurrency(selectedTotal * monthlyM3, effectiveCurrency, fxEurRon), 0)}{' '}
                  <span className="text-sm font-semibold text-ink-muted">{moneyUnit}</span>
                </span>
              </div>
              <WhatsAppButton message={whatsAppWaterMessage} label="Trimite pe WhatsApp" />
            </div>
          </div>

          {expertMode && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-4 border-t border-border text-xs text-ink-muted">
              <span className="inline-flex items-center gap-1.5">
                <FileCheck2 className="size-4 text-water shrink-0" aria-hidden="true" />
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

      {/* Map + Searchable County Ranking */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 bg-surface border border-border rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-border flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-ink flex items-center gap-2">
                <Droplets className="size-4 text-water" aria-hidden="true" />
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
                      className={cn(
                        'px-2.5 py-1 rounded-md font-semibold cursor-pointer transition-colors duration-150',
                        metric === id ? 'bg-primary text-white' : 'text-ink-muted hover:text-ink',
                      )}
                    >
                      {label}
                    </button>
                  ),
                )}
              </div>
            )}
          </div>

          <div className="relative h-[440px] w-full bg-[#EEF2F6]">
            {!webglFailed ? (
              <div ref={mapContainerRef} className="w-full h-full" />
            ) : (
              <div className="p-6 text-sm text-ink-muted">Folosește lista din dreapta pentru a alege județul.</div>
            )}

            <div className="absolute bottom-3 left-3 bg-surface/95 border border-border rounded-lg px-3 py-2 text-xs space-y-1.5">
              <div className="font-semibold text-ink">Mai ieftin → Mai scump ({moneyUnit}/m³)</div>
              <div className="flex items-center gap-1" aria-hidden="true">
                {['#C9EAE7', '#7ECBC5', '#2FA39C', '#0D6E6E', '#064E4B'].map((c) => (
                  <span key={c} className="w-7 h-2.5 rounded-[2px] inline-block" style={{ backgroundColor: c }} />
                ))}
              </div>
              <div className="flex items-center justify-between font-mono text-[11px] text-ink-muted tabular-nums">
                <span>{fmtNum(convertCurrency(minVal, effectiveCurrency, fxEurRon), 2)}</span>
                <span>{fmtNum(convertCurrency(maxVal, effectiveCurrency, fxEurRon), 2)}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Searchable Operator / County List */}
        <div className="lg:col-span-5 bg-surface border border-border rounded-xl overflow-hidden">
          <div className="p-4 border-b border-border space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-ink">Clasament pe județe</h2>
              <span className="text-xs text-ink-muted font-medium">De la cel mai ieftin</span>
            </div>
            <div className="relative">
              <label htmlFor="water-county-search" className="sr-only">
                Caută orașul sau județul
              </label>
              <Search
                className="size-4 text-ink-subtle absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="water-county-search"
                name="water_county_search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Caută orașul sau județul (ex: Cluj, Iași…)"
                className="w-full min-h-10 pl-10 pr-4 py-2 rounded-lg bg-canvas border border-border text-sm text-ink placeholder:text-ink-subtle"
              />
            </div>
          </div>

          <div className="max-h-[410px] overflow-y-auto divide-y divide-border">
            {filteredOperators.length === 0 ? (
              <div className="p-6 text-sm text-ink-muted">
                Niciun județ sau operator nu corespunde căutării „{searchQuery}”.
              </div>
            ) : (
              filteredOperators.map((op, idx) => {
                const val = getOperatorMetric(op, metric, effectiveVat);
                const active = op.counties.includes(selectedCounty);
                return (
                  <button
                    key={op.id}
                    type="button"
                    onClick={() => focusOperator(op)}
                    className={cn(
                      'w-full px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors duration-150 cursor-pointer',
                      active ? 'bg-primary-soft/60' : 'hover:bg-canvas',
                    )}
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-sm text-ink truncate">
                        <span className="text-ink-subtle text-xs tabular-nums mr-2">{idx + 1}.</span>
                        {op.counties.map(getCountyLabel).join(', ')}
                      </div>
                      <div className="text-xs text-ink-muted pl-5 truncate">{op.name}</div>
                    </div>
                    <div className="font-bold tabular-nums text-sm text-ink shrink-0">
                      {fmtNum(convertCurrency(val, effectiveCurrency, fxEurRon), 2)}{' '}
                      <span className="text-xs font-normal text-ink-muted">{moneyUnit}/m³</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
