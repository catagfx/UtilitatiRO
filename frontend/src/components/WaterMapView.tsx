import { Droplets, ExternalLink, FileCheck2, MapPin } from 'lucide-react';
import maplibregl from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-csp-worker.js?url';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Currency, WaterOperator, WaterResponse } from '../types/api';
import { convertCurrency, fmtNum, fmtShortDateRo, shortHash } from '../utils/format';

maplibregl.setWorkerUrl(maplibreWorkerUrl);

interface WaterMapViewProps {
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

function getOperatorMetric(op: WaterOperator, metric: WaterMetric, includeVat: boolean): number {
  if (metric === 'water') return includeVat ? op.water_with_vat : op.water_no_vat;
  if (metric === 'sewerage') return includeVat ? op.sewerage_with_vat : op.sewerage_no_vat;
  return includeVat ? op.total_with_vat : op.total_no_vat;
}

function colorForValue(val: number | null, min: number, max: number): string {
  if (val === null) return '#DCE3EC';
  const t = max > min ? Math.max(0, Math.min(1, (val - min) / (max - min))) : 0.5;
  const stops = ['#C9EAE7', '#7ECBC5', '#2FA39C', '#0B7A75', '#064E4B'];
  const idx = Math.min(stops.length - 1, Math.floor(t * stops.length));
  return stops[idx];
}

function computeFeatureCenter(feature: GeoFeature): [number, number] {
  let minLon = 999;
  let maxLon = -999;
  let minLat = 999;
  let maxLat = -999;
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

export function WaterMapView({ currency, fxEurRon, includeVat }: WaterMapViewProps) {
  const [waterData, setWaterData] = useState<WaterResponse | null>(null);
  const [geoRaw, setGeoRaw] = useState<GeoCollection | null>(null);
  const [metric, setMetric] = useState<WaterMetric>('total');
  const [selectedCounty, setSelectedCounty] = useState<string>('Brasov');
  const [hoveredCounty, setHoveredCounty] = useState<string | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const popupRef = useRef<maplibregl.Popup | null>(null);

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
    if (!geoRaw || !waterData) return { enrichedGeo: null, minVal: 10, maxVal: 24 };
    const values = waterData.operators.map((op) => getOperatorMetric(op, metric, includeVat));
    const min = Math.min(...values);
    const max = Math.max(...values);

    const features: GeoFeature[] = geoRaw.features.map((f) => {
      const countyName = String(f.properties.name || '');
      const op = waterData.by_county[countyName] || null;
      const val = op ? getOperatorMetric(op, metric, includeVat) : null;
      return {
        ...f,
        properties: {
          name: countyName,
          has_data: Boolean(op),
          operator_id: op?.id || '',
          operator_name: op?.name || 'Neacoperit în setul curent',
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
  }, [geoRaw, waterData, metric, includeVat, selectedCounty]);

  const mapReadyRef = useRef(false);
  const latestGeoRef = useRef<GeoCollection | null>(null);
  const currencyRef = useRef(currency);
  const fxRef = useRef(fxEurRon);
  latestGeoRef.current = enrichedGeo;
  currencyRef.current = currency;
  fxRef.current = fxEurRon;

  // Inițializare MapLibre GL JS cu stil cartografic curat, local (zero dependență de tile API key)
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
            layers: [
              {
                id: 'bg',
                type: 'background',
                paint: { 'background-color': '#EEF3F8' },
              },
            ],
          },
        });

        map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
        const popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 12 });
        popupRef.current = popup;

        map.on('error', (err) => {
          console.error('[MapLibre Error]', err?.error?.message || err);
        });

        const setupLayers = () => {
          if (mapReadyRef.current) return;
          mapReadyRef.current = true;
          const initialGeo = latestGeoRef.current;
          if (!initialGeo) return;

          if (!map.getSource('romania')) {
            map.addSource('romania', {
              type: 'geojson',
              data: initialGeo as never,
            });
          }

          if (!map.getLayer('counties-fill')) {
            map.addLayer({
              id: 'counties-fill',
              type: 'fill',
              source: 'romania',
              paint: {
                'fill-color': ['get', 'fill_color'],
                'fill-opacity': 0.94,
              },
            });
          }

          if (!map.getLayer('counties-outline')) {
            map.addLayer({
              id: 'counties-outline',
              type: 'line',
              source: 'romania',
              paint: {
                'line-color': '#FFFFFF',
                'line-width': 1.2,
              },
            });
          }

          if (!map.getLayer('counties-selected')) {
            map.addLayer({
              id: 'counties-selected',
              type: 'line',
              source: 'romania',
              filter: ['==', ['get', 'is_selected'], true],
              paint: {
                'line-color': '#0F1D2E',
                'line-width': 2.6,
              },
            });
          }

          map.fitBounds(
            [
              [20.2, 43.6],
              [29.75, 48.3],
            ],
            { padding: 28, duration: 0 },
          );

          map.on('mousemove', 'counties-fill', (e) => {
            map.getCanvas().style.cursor = 'pointer';
            const feat = e.features?.[0];
            if (!feat) return;
            const county = String(feat.properties?.name || '');
            const opName = String(feat.properties?.operator_name || '');
            const rawVal = Number(feat.properties?.metric_value);
            setHoveredCounty(county);
            const cur = currencyRef.current;
            const fx = fxRef.current;
            const priceHtml =
              rawVal > 0
                ? `<div style="font-family:'IBM Plex Mono',monospace;font-weight:600;margin-top:4px;color:#0B7A75">${fmtNum(
                    convertCurrency(rawVal, cur, fx),
                    2,
                  )} ${cur === 'EUR' ? 'EUR' : 'lei'}/m³</div>`
                : `<div style="color:#6C7E93;font-size:11px;margin-top:4px">Curatoriere în curs</div>`;

            popup
              .setLngLat(e.lngLat)
              .setHTML(
                `<div style="font-size:12px;font-weight:600">${county}</div><div style="font-size:11px;color:#4A5D73">${opName}</div>${priceHtml}`,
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
            if (county) setSelectedCounty(county);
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
  }, [enrichedGeo, webglFailed]);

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
    setSelectedCounty(county);
    if (mapRef.current && geoRaw) {
      const feat = geoRaw.features.find((f) => f.properties.name === county);
      if (feat) {
        mapRef.current.flyTo({ center: computeFeatureCenter(feat), zoom: 6.7, duration: 500 });
      }
    }
  };

  const selectedOperator = waterData?.by_county[selectedCounty] || waterData?.operators[0] || null;
  const moneyUnit = currency === 'EUR' ? 'EUR' : 'lei';
  const vatPct = Math.round((waterData?.vat_rate ?? 0.11) * 100);

  return (
    <div className="space-y-5">
      {/* Header & Curated Methodology Banner */}
      <section className="bg-surface border border-border rounded p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="max-w-3xl">
          <div className="flex items-center gap-2">
            <Droplets className="w-4 h-4 text-water" />
            <h2 className="text-[15px] font-semibold text-ink">
              Tarife regionale apă potabilă și canalizare-epurare (ANRSC)
            </h2>
          </div>
          <p className="text-xs text-ink-muted mt-1 leading-relaxed">
            Spre deosebire de piața PZU, tarifele la apă se aprobă local (de 1–2 ori pe an) și nu dispun
            de un API public național. Setul de date este{' '}
            <strong className="text-ink">curatariat și versionat în repo</strong> ({waterData?.summary.operator_count ?? 39}{' '}
            operatori regionali, <strong className="text-ink">{waterData?.summary.covered_counties ?? 42}/42 județe acoperite integral</strong>,
            TVA {vatPct}%), fiecare tarif având decizia ANRSC și sursa oficială atașată.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="inline-flex rounded-[2px] border border-border bg-canvas p-0.5 text-xs">
            {(
              [
                ['total', 'Total apă + canal'],
                ['water', 'Doar apă'],
                ['sewerage', 'Doar canalizare'],
              ] as Array<[WaterMetric, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setMetric(id)}
                className={`px-2.5 py-1.5 rounded-[2px] font-medium cursor-pointer ${
                  metric === id ? 'bg-water text-white' : 'text-ink-muted hover:text-ink'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Summary KPI Bar */}
      {waterData && (
        <section className="bg-surface border border-border rounded grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-border">
          <div className="p-4">
            <div className="text-xs text-ink-muted">Medie operatori monitorizați ({includeVat ? `cu TVA ${vatPct}%` : 'fără TVA'})</div>
            <div className="mt-1 font-mono tabular-nums text-xl font-semibold text-ink">
              {fmtNum(
                convertCurrency(
                  includeVat ? waterData.summary.avg_total_with_vat : waterData.summary.avg_total_no_vat,
                  currency,
                  fxEurRon,
                ),
                2,
              )}{' '}
              <span className="text-xs font-normal text-ink-muted">{moneyUnit}/m³</span>
            </div>
          </div>
          <div className="p-4">
            <div className="text-xs text-ink-muted">Cel mai mic tarif cumulat</div>
            <div className="mt-1 flex items-baseline justify-between gap-2">
              <span className="text-sm font-semibold text-positive truncate">
                {waterData.summary.cheapest.name}
              </span>
              <span className="font-mono tabular-nums text-base font-semibold text-ink">
                {fmtNum(
                  convertCurrency(
                    includeVat
                      ? waterData.summary.cheapest.total_with_vat
                      : waterData.summary.cheapest.total_no_vat,
                    currency,
                    fxEurRon,
                  ),
                  2,
                )}{' '}
                {moneyUnit}/m³
              </span>
            </div>
          </div>
          <div className="p-4">
            <div className="text-xs text-ink-muted">Cel mai ridicat tarif cumulat</div>
            <div className="mt-1 flex items-baseline justify-between gap-2">
              <span className="text-sm font-semibold text-negative truncate">
                {waterData.summary.most_expensive.name}
              </span>
              <span className="font-mono tabular-nums text-base font-semibold text-ink">
                {fmtNum(
                  convertCurrency(
                    includeVat
                      ? waterData.summary.most_expensive.total_with_vat
                      : waterData.summary.most_expensive.total_no_vat,
                    currency,
                    fxEurRon,
                  ),
                  2,
                )}{' '}
                {moneyUnit}/m³
              </span>
            </div>
          </div>
        </section>
      )}

      {/* MapLibre Choropleth + Inspector */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left 7 cols: MapLibre GL JS Map */}
        <div className="lg:col-span-7 bg-surface border border-border rounded overflow-hidden">
          <div className="px-5 py-3 border-b border-border flex items-center justify-between text-xs">
            <span className="font-semibold text-ink">
              Hartă județeană — România (MapLibre GL JS)
            </span>
            <span className="text-ink-muted">
              {hoveredCounty ? `Județ: ${hoveredCounty}` : 'Click pe un județ pentru detalii ANRSC'}
            </span>
          </div>

          <div className="relative h-[470px] w-full bg-[#EEF3F8]">
            {!webglFailed ? (
              <div ref={mapContainerRef} className="w-full h-full" />
            ) : (
              <SvgRomaniaFallback
                geo={enrichedGeo}
                selectedCounty={selectedCounty}
                onSelect={setSelectedCounty}
                onHover={setHoveredCounty}
              />
            )}

            {/* Legend */}
            <div className="absolute bottom-3 left-3 bg-surface/95 border border-border rounded-[2px] px-3 py-2 text-[11px] space-y-1.5">
              <div className="font-medium text-ink">
                Scală tarif ({moneyUnit}/m³ {includeVat ? `cu TVA ${vatPct}%` : 'fără TVA'})
              </div>
              <div className="flex items-center gap-1">
                {['#C9EAE7', '#7ECBC5', '#2FA39C', '#0B7A75', '#064E4B'].map((c) => (
                  <span key={c} className="w-6 h-2.5 inline-block" style={{ backgroundColor: c }} />
                ))}
              </div>
              <div className="flex items-center justify-between font-mono text-[10px] text-ink-muted">
                <span>{fmtNum(convertCurrency(minVal, currency, fxEurRon), 2)}</span>
                <span>{fmtNum(convertCurrency(maxVal, currency, fxEurRon), 2)}</span>
              </div>
              {waterData && waterData.summary.covered_counties < 42 && (
                <div className="flex items-center gap-1.5 text-[10px] text-ink-subtle pt-0.5">
                  <span className="w-3 h-2.5 inline-block bg-[#DCE3EC] border border-border" />
                  <span>Județ neacoperit încă</span>
                </div>
              )}
            </div>
          </div>

          <div className="px-5 py-2.5 bg-canvas/70 border-t border-border flex items-center justify-between text-[11px] text-ink-muted">
            <span>Dataset versionat: data/water-tariffs.json</span>
            {waterData?.snapshot && (
              <span className="font-mono">
                SHA-256: {shortHash(waterData.snapshot.content_hash)} · actualizat{' '}
                {fmtShortDateRo(waterData.last_curated_at)}
              </span>
            )}
          </div>
        </div>

        {/* Right 5 cols: County Inspector + Ranked Table */}
        <div className="lg:col-span-5 space-y-5">
          {/* Selected county inspector */}
          <div className="bg-surface border border-border rounded p-5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5 text-xs text-ink-muted">
                  <MapPin className="w-3.5 h-3.5 text-water" />
                  <span>Județ selectat: {selectedCounty}</span>
                </div>
                {selectedOperator ? (
                  <h3 className="text-base font-semibold text-ink mt-1">{selectedOperator.name}</h3>
                ) : (
                  <h3 className="text-base font-semibold text-ink mt-1">
                    Operator regional neinclus în lotul inițial
                  </h3>
                )}
              </div>
              {selectedOperator && (
                <a
                  href={selectedOperator.source_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-water font-medium hover:underline shrink-0"
                >
                  Sursă oficială
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>

            {selectedOperator ? (
              <div className="mt-4 space-y-3 text-xs">
                <div className="grid grid-cols-3 gap-2">
                  <div className="p-2.5 rounded-[2px] bg-canvas border border-border/80">
                    <div className="text-[11px] text-ink-muted">Apă potabilă</div>
                    <div className="font-mono tabular-nums font-semibold text-sm text-ink mt-1">
                      {fmtNum(
                        convertCurrency(
                          includeVat ? selectedOperator.water_with_vat : selectedOperator.water_no_vat,
                          currency,
                          fxEurRon,
                        ),
                        2,
                      )}
                    </div>
                    <div className="text-[10px] text-ink-subtle">{moneyUnit}/m³</div>
                  </div>
                  <div className="p-2.5 rounded-[2px] bg-canvas border border-border/80">
                    <div className="text-[11px] text-ink-muted">Canalizare</div>
                    <div className="font-mono tabular-nums font-semibold text-sm text-ink mt-1">
                      {fmtNum(
                        convertCurrency(
                          includeVat
                            ? selectedOperator.sewerage_with_vat
                            : selectedOperator.sewerage_no_vat,
                          currency,
                          fxEurRon,
                        ),
                        2,
                      )}
                    </div>
                    <div className="text-[10px] text-ink-subtle">{moneyUnit}/m³</div>
                  </div>
                  <div className="p-2.5 rounded-[2px] bg-water-soft border border-water/25">
                    <div className="text-[11px] text-water font-medium">Total cumulat</div>
                    <div className="font-mono tabular-nums font-semibold text-sm text-ink mt-1">
                      {fmtNum(
                        convertCurrency(
                          includeVat ? selectedOperator.total_with_vat : selectedOperator.total_no_vat,
                          currency,
                          fxEurRon,
                        ),
                        2,
                      )}
                    </div>
                    <div className="text-[10px] text-water">{moneyUnit}/m³</div>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-border/70">
                  <span className="inline-flex items-center gap-1.5 text-ink-muted">
                    <FileCheck2 className="w-3.5 h-3.5 text-water" />
                    {selectedOperator.approval_ref}
                  </span>
                  <span className="font-mono text-ink">
                    Din {fmtShortDateRo(selectedOperator.effective_from)}
                  </span>
                </div>

                {selectedOperator.yoy_change_pct !== null && (
                  <div className="text-[11px] text-ink-muted">
                    Ajustare față de tariful anterior:{' '}
                    <span className="font-mono font-semibold text-negative">
                      +{fmtNum(selectedOperator.yoy_change_pct, 1)}%
                    </span>{' '}
                    · Regiune: {selectedOperator.region}
                  </div>
                )}
              </div>
            ) : (
              <p className="mt-2 text-xs text-ink-muted">
                Acest județ poate fi adăugat ușor prin completarea fișierului{' '}
                <code className="font-mono">data/water-tariffs.json</code> și rularea scriptului de validare.
              </p>
            )}
          </div>

          {/* Ranked operators list */}
          <div className="bg-surface border border-border rounded overflow-hidden">
            <div className="px-4 py-3 border-b border-border flex items-center justify-between text-xs">
              <span className="font-semibold text-ink">Clasament operatori (crescător)</span>
              <span className="font-mono text-ink-subtle">{waterData?.operators.length ?? 0} operatori</span>
            </div>
            <div className="max-h-[290px] overflow-y-auto divide-y divide-border text-xs">
              {(waterData?.operators ?? []).map((op, i) => {
                const val = getOperatorMetric(op, metric, includeVat);
                const active = op.counties.includes(selectedCounty);
                return (
                  <button
                    key={op.id}
                    type="button"
                    onClick={() => focusOperator(op)}
                    className={`w-full px-4 py-2.5 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                      active ? 'bg-water-soft/70' : 'hover:bg-canvas'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-ink truncate">
                        <span className="font-mono text-ink-subtle mr-2">{i + 1}.</span>
                        {op.name}
                      </div>
                      <div className="text-[11px] text-ink-subtle pl-5">
                        {op.city} · {op.counties.join(', ')}
                      </div>
                    </div>
                    <div className="font-mono tabular-nums font-semibold text-ink shrink-0">
                      {fmtNum(convertCurrency(val, currency, fxEurRon), 2)}{' '}
                      <span className="text-[10px] font-normal text-ink-muted">{moneyUnit}/m³</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

/**
 * Fallback vectorial pur SVG din același GeoJSON oficial (activat doar dacă mediul nu suportă WebGL).
 */
function SvgRomaniaFallback({
  geo,
  selectedCounty,
  onSelect,
  onHover,
}: {
  geo: GeoCollection | null;
  selectedCounty: string;
  onSelect: (c: string) => void;
  onHover: (c: string | null) => void;
}) {
  if (!geo) return null;
  const minLon = 20.1;
  const maxLon = 29.8;
  const minLat = 43.5;
  const maxLat = 48.35;
  const w = 720;
  const h = 470;
  const project = (lon: number, lat: number): [number, number] => [
    ((lon - minLon) / (maxLon - minLon)) * (w - 40) + 20,
    ((maxLat - lat) / (maxLat - minLat)) * (h - 40) + 20,
  ];
  const ringToPath = (ring: number[][]) =>
    ring
      .map(([lon, lat], i) => {
        const [x, y] = project(lon, lat);
        return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ') + ' Z';

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-full">
      {geo.features.map((f) => {
        const name = String(f.properties.name);
        const fill = String(f.properties.fill_color || '#DCE3EC');
        const paths =
          f.geometry.type === 'Polygon'
            ? (f.geometry.coordinates as number[][][]).map(ringToPath).join(' ')
            : (f.geometry.coordinates as number[][][][])
                .flatMap((poly) => poly.map(ringToPath))
                .join(' ');
        const isSel = name === selectedCounty;
        return (
          <path
            key={name}
            d={paths}
            fill={fill}
            stroke={isSel ? '#0F1D2E' : '#FFFFFF'}
            strokeWidth={isSel ? 2.2 : 1}
            className="cursor-pointer transition-opacity hover:opacity-85"
            onClick={() => onSelect(name)}
            onMouseEnter={() => onHover(name)}
            onMouseLeave={() => onHover(null)}
          />
        );
      })}
    </svg>
  );
}
