import { CheckCircle2, Database, ExternalLink, FileCode2, Play, ShieldAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { HealthResponse, RawSnapshotSummary } from '../types/api';
import { cn } from '../utils/cn';
import { apiUrl } from '../utils/api';
import { fmtInt, shortHash } from '../utils/format';

export function SourcesHealthView() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [snapshots, setSnapshots] = useState<RawSnapshotSummary[]>([]);
  const [activeSnap, setActiveSnap] = useState<(RawSnapshotSummary & { payload: string }) | null>(null);
  const [runningCollector, setRunningCollector] = useState<string | null>(null);

  const loadData = async () => {
    const [h, s] = await Promise.all([
      fetch(apiUrl('/health')).then((r) => r.json() as Promise<HealthResponse>),
      fetch(apiUrl('/api/snapshots?limit=16')).then((r) => r.json() as Promise<{ items: RawSnapshotSummary[] }>),
    ]);
    setHealth(h);
    setSnapshots(s.items || []);
  };

  useEffect(() => {
    loadData();
  }, []);

  const runCollector = async (name: string) => {
    setRunningCollector(name);
    try {
      await fetch(apiUrl(`/api/collectors/${encodeURIComponent(name)}/run`), { method: 'POST' });
      await loadData();
    } finally {
      setRunningCollector(null);
    }
  };

  const inspectSnapshot = async (id: number) => {
    const detail = await fetch(apiUrl(`/api/snapshots/${id}`)).then((r) => r.json());
    setActiveSnap(detail);
  };

  return (
    <div className="space-y-6">
      {/* System Health Summary */}
      {health && (
        <section className="bg-surface border border-border rounded-xl grid grid-cols-2 lg:grid-cols-5 divide-y lg:divide-y-0 lg:divide-x divide-border overflow-hidden">
          <div className="p-4">
            <div className="text-xs text-ink-muted">Stare & Runtime</div>
            <div className="mt-1.5 flex items-center gap-2 font-semibold text-sm text-positive">
              <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
              <span>{health.status === 'ok' ? 'Operațional' : 'Degradat'}</span>
            </div>
            <div className="mt-1 text-[11px] font-mono text-ink-subtle truncate" title={health.database_engine}>
              {health.runtime || 'ASP.NET Core API'}
            </div>
          </div>
          <div className="p-4">
            <div className="text-xs text-ink-muted">Serii market_price</div>
            <div className="mt-1 font-mono tabular-nums text-lg font-semibold text-ink">
              {fmtInt(health.counts.market_prices)}
            </div>
            <div className="text-[11px] text-ink-subtle truncate">TimescaleDB hypertable</div>
          </div>
          <div className="p-4">
            <div className="text-xs text-ink-muted">Telemetrie SEN</div>
            <div className="mt-1 font-mono tabular-nums text-lg font-semibold text-ink">
              {fmtInt(health.counts.sen_telemetry)}
            </div>
            <div className="text-[11px] text-ink-subtle">Transelectrica SCADA</div>
          </div>
          <div className="p-4">
            <div className="text-xs text-ink-muted">Redis Cache & Audit</div>
            <div className="mt-1 font-mono tabular-nums text-sm font-semibold text-ink">
              {health.redis
                ? `${health.redis.connected ? 'Conectat' : 'Offline'} (${health.redis.hits}H/${health.redis.misses}M)`
                : `${fmtInt(health.counts.raw_snapshots)} snapshots`}
            </div>
            <div className="text-[11px] font-mono text-ink-subtle">
              {fmtInt(health.counts.raw_snapshots)} snapshot-uri SHA-256
            </div>
          </div>
          <div className="p-4 flex items-center justify-between gap-2">
            <div>
              <div className="text-xs text-ink-muted">Specificație API</div>
              <a
                href={apiUrl('/api/openapi.json')}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
              >
                OpenAPI 3.1 JSON
                <ExternalLink className="size-3" aria-hidden="true" />
              </a>
            </div>
            <a
              href={apiUrl('/health')}
              target="_blank"
              rel="noopener noreferrer"
              className="px-2.5 py-1 rounded-md bg-canvas border border-border font-mono text-[11px] text-ink hover:bg-surface-subtle transition-colors duration-150"
            >
              /health
            </a>
          </div>
        </section>
      )}

      {/* Collectors Health Table */}
      <section className="bg-surface border border-border rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-border flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-ink">Stare collectori (Worker Services)</h2>
            <p className="text-xs text-ink-muted mt-0.5">
              Monitorizare live a execuțiilor, latenței și detectării modificărilor prin hash SHA-256
            </p>
          </div>
          <span className="font-mono text-xs text-ink-subtle tabular-nums">
            Clienți SSE: {health?.sse_clients ?? 0}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-canvas border-b border-border text-[11px] font-semibold text-ink-muted">
                <th className="py-2.5 px-4">Collector</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3">Ultima rulare</th>
                <th className="py-2.5 px-3 text-right">Latență</th>
                <th className="py-2.5 px-3 text-right">Înregistrări</th>
                <th className="py-2.5 px-3">Hash SHA-256</th>
                <th className="py-2.5 px-4 text-right">Acțiune</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {(health?.collectors ?? []).map((c) => (
                <tr key={c.collector_name} className="hover:bg-canvas/60">
                  <td className="py-3 px-4 font-mono font-medium text-ink">{c.collector_name}</td>
                  <td className="py-3 px-3">
                    <span
                      className={cn(
                        'px-2 py-0.5 rounded-md text-[11px] font-semibold',
                        c.status === 'ok'
                          ? 'bg-positive-soft text-positive'
                          : c.status === 'degraded'
                            ? 'bg-gas-soft text-gas'
                            : 'bg-negative-soft text-negative',
                      )}
                    >
                      {c.status}
                    </span>
                  </td>
                  <td className="py-3 px-3 font-mono tabular-nums text-ink-muted">
                    {new Date(c.last_run_at).toLocaleString('ro-RO')}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-ink">
                    {fmtInt(c.latency_ms)} ms
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-ink">
                    {fmtInt(c.records_written)}
                  </td>
                  <td className="py-3 px-3 font-mono text-ink-subtle">{shortHash(c.last_hash)}</td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      disabled={runningCollector === c.collector_name}
                      onClick={() => runCollector(c.collector_name)}
                      className="inline-flex items-center gap-1.5 min-h-8 px-2.5 py-1 rounded-md border border-border bg-canvas text-ink hover:bg-surface-subtle disabled:opacity-50 transition-colors duration-150 cursor-pointer"
                    >
                      <Play className="size-3" aria-hidden="true" />
                      {runningCollector === c.collector_name ? 'Rulează…' : 'Rulează acum'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Raw Snapshot Inspector + Methodology */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 bg-surface border border-border rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-border flex items-center gap-2.5">
            <Database className="size-4 text-ink" aria-hidden="true" />
            <div>
              <h3 className="text-base font-bold text-ink">Jurnal audit raw_snapshot</h3>
              <p className="text-xs text-ink-muted">
                Click pe orice captură pentru a inspecta payload-ul brut și a verifica integritatea parsării
              </p>
            </div>
          </div>

          <div className="divide-y divide-border max-h-[340px] overflow-y-auto text-xs">
            {snapshots.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => inspectSnapshot(s.id)}
                className={cn(
                  'w-full px-5 py-2.5 flex items-center justify-between gap-3 text-left transition-colors duration-150 cursor-pointer',
                  activeSnap?.id === s.id ? 'bg-primary-soft/60' : 'hover:bg-canvas',
                )}
              >
                <div className="min-w-0">
                  <div className="font-mono font-medium text-ink truncate">{s.source}</div>
                  <div className="text-[11px] text-ink-subtle truncate">{s.source_url}</div>
                </div>
                <div className="text-right font-mono shrink-0 tabular-nums">
                  <div className="text-ink">{shortHash(s.content_hash)}</div>
                  <div className="text-[10px] text-ink-subtle">
                    {(s.byte_size / 1024).toFixed(1)} KB · HTTP {s.http_status}
                  </div>
                </div>
              </button>
            ))}
          </div>

          {activeSnap && (
            <div className="p-4 border-t border-border bg-canvas">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs mb-2">
                <span className="font-mono font-semibold text-ink flex items-center gap-1.5">
                  <FileCode2 className="size-3.5" aria-hidden="true" />
                  Snapshot #{activeSnap.id} ({activeSnap.source})
                </span>
                <span className="font-mono text-[11px] text-ink-subtle break-all">
                  SHA-256: {activeSnap.content_hash}
                </span>
              </div>
              <pre className="p-3 bg-surface border border-border rounded-lg text-[11px] font-mono text-ink overflow-x-auto max-h-52 whitespace-pre-wrap">
                {activeSnap.payload.slice(0, 2600)}
                {activeSnap.payload.length > 2600 ? '\n… (trunchiat pentru previzualizare)' : ''}
              </pre>
            </div>
          )}
        </div>

        {/* Methodology & Disclaimer */}
        <div className="lg:col-span-5 bg-surface border border-border rounded-xl p-5 sm:p-6 space-y-4 text-xs leading-relaxed">
          <h3 className="text-base font-bold text-ink">Surse de date și metodologie</h3>

          <div className="space-y-3 text-ink-muted">
            <p>
              <strong className="text-ink">1. Electricitate angro & rețea live:</strong> Prețurile PZU sunt colectate
              direct din exporturile oficiale CSV publicate de <strong>OPCOM</strong> (96 intervale/zi la 15 minute),
              cross-verificate cu <strong>ENTSO-E BZN RO</strong>, iar balanța producție/consum/mix și schimburile
              transfrontaliere vin live la 20s din feed-ul public <strong>Transelectrica SEN</strong>.
            </p>
            <p>
              <strong className="text-ink">2. Gaze naturale angro (BRM + TTF):</strong> Prețurile spot Day-Ahead și
              Within-Day din România sunt preluate din statisticile publice ale{' '}
              <strong>Bursei Române de Mărfuri (BRM)</strong>, alături de reperul european <strong>Dutch TTF</strong>{' '}
              convertit în lei la cursul EUR/RON al zilei.
            </p>
            <p>
              <strong className="text-ink">3. Oferte comerciale (electricitate & gaze):</strong> Combină un scraper HTML
              conform <code className="font-mono">robots.txt</code> (PPC Energie) cu catalogul ANRE/POSF, separând
              explicit energia activă, distribuția, transportul, abonamentul zilnic, <strong>TVA 21%</strong> și
              plafonul OUG nr. 12/2026 la gaze casnice (0,31 lei/kWh).
            </p>
            <p>
              <strong className="text-ink">4. Apă și canalizare (curatariat oficial):</strong> Tarifele celor 39 de
              operatori regionali (acoperind integral <strong>42/42 județe</strong>) sunt menținute într-un fișier JSON
              versionat și validat automat, cu referință la decizia <strong>ANRSC</strong> și <strong>TVA 11%</strong>.
            </p>
          </div>

          <div className="p-3.5 rounded-lg bg-canvas border border-border flex items-start gap-2.5">
            <ShieldAlert className="size-4 text-ink-muted shrink-0 mt-0.5" aria-hidden="true" />
            <div className="text-[11px] text-ink-muted">
              <strong className="text-ink">Notă informativă:</strong> Datele provin exclusiv din surse publice, cu
              respectarea frecvențelor rezonabile de interogare și citarea sursei oficiale. Valorile au caracter
              informativ; pentru contractare consultați comparatorul oficial{' '}
              <a
                href="https://posf.ro"
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary hover:underline font-medium"
              >
                ANRE / POSF
              </a>
              .
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
