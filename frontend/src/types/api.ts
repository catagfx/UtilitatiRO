export type Currency = 'RON' | 'EUR';
export type TabId = 'live' | 'offers' | 'house' | 'water' | 'alerts' | 'health';

export interface PzuInterval {
  ts: string;
  delivery_date: string;
  market: string;
  interval_index: number;
  price_ron_mwh: number;
  price_eur_mwh: number | null;
  volume_mw: number | null;
  buy_volume_mw: number | null;
  sell_volume_mw: number | null;
}

export interface PzuResponse {
  delivery_date: string;
  yesterday_date: string | null;
  available_dates: string[];
  resolution: '15m' | '60m';
  is_today: boolean;
  current_interval_index: number | null;
  bucharest_time: string;
  fx_eur_ron: number;
  fx_date: string | null;
  summary: {
    current_ron_mwh: number;
    current_eur_mwh: number | null;
    current_ron_kwh: number;
    delta_vs_daily_avg_pct: number;
    base_ron_mwh: number;
    base_eur_mwh: number | null;
    base_vs_yesterday_pct: number | null;
    peak_ron_mwh: number | null;
    off_peak_ron_mwh: number | null;
    total_volume_mwh: number | null;
    entsoe_avg_eur_mwh?: number | null;
    entsoe_mode?: string | null;
    min_interval: { interval_index: number; ts: string; price_ron_mwh: number } | null;
    max_interval: { interval_index: number; ts: string; price_ron_mwh: number } | null;
  };
  source: {
    name: string;
    url: string;
    snapshot_id: number | null;
    content_hash: string | null;
    fetched_at: string | null;
  };
  intervals: PzuInterval[];
  yesterday_intervals: Array<{
    interval_index: number;
    price_ron_mwh: number;
    price_eur_mwh: number | null;
    volume_mw: number | null;
  }>;
}

export interface PzuHistoryItem {
  delivery_date: string;
  base_ron_mwh: number;
  peak_ron_mwh: number;
  off_peak_ron_mwh: number;
  total_volume_mwh: number;
}

export interface GasWholesaleResponse {
  fx_eur_ron: number;
  oug_cap_ron_kwh_with_vat: number;
  latest_brm_da: {
    delivery_date: string;
    price_ron_mwh: number;
    price_eur_mwh: number | null;
    price_ron_kwh: number;
    volume_mwh: number | null;
    delta_vs_prev_pct: number | null;
  } | null;
  latest_brm_wd: {
    delivery_date: string;
    price_ron_mwh: number;
    price_ron_kwh: number;
    volume_mwh: number | null;
  } | null;
  latest_ttf: {
    delivery_date: string;
    price_eur_mwh: number | null;
    price_ron_mwh: number;
    price_ron_kwh: number;
  } | null;
  source: {
    brm_name: string;
    brm_url: string;
    ttf_name: string;
    content_hash: string | null;
    fetched_at: string | null;
  };
  history_brm: Array<{
    delivery_date: string;
    price_ron_mwh: number;
    price_eur_mwh: number | null;
    price_ron_kwh: number;
    volume_mwh: number | null;
  }>;
  history_ttf: Array<{
    delivery_date: string;
    price_eur_mwh: number | null;
    price_ron_mwh: number;
    price_ron_kwh: number;
  }>;
}

export interface SenTelemetry {
  ts: string;
  grid_timestamp: string;
  consumption_mw: number;
  production_mw: number;
  balance_mw: number;
  nuclear_mw: number;
  gas_mw: number;
  hydro_mw: number;
  wind_mw: number;
  coal_mw: number;
  solar_mw: number;
  biomass_mw: number;
  storage_mw: number;
  cross_border: Record<string, number>;
}

export interface SenResponse {
  latest: SenTelemetry | null;
  history: Array<{
    ts: string;
    grid_timestamp: string;
    consumption_mw: number;
    production_mw: number;
    balance_mw: number;
  }>;
}

export interface DistributionZone {
  id: string;
  name: string;
  region: string;
  electricity_dist_no_vat: number;
  electricity_transport_taxes_no_vat: number;
  gas_dist_no_vat: number;
  gas_transport_no_vat: number;
}

export interface OfferItem {
  id: string;
  provider_id: string;
  provider_name: string;
  provider_website: string;
  utility_type: 'electricitate' | 'gaze';
  name: string;
  client_type: 'casnic' | 'noncasnic';
  pricing_type: 'fix' | 'variabil';
  contract_months: number;
  valid_from: string;
  valid_to: string | null;
  source_url: string;
  approval_ref: string | null;
  notes: string;
  scrape_status?: string;
  content_hash: string;
  version_no: number;
  fetched_at: string;
  rank: number;
  diff_vs_cheapest_ron: number;
  history: Array<{ date: string; active_energy_no_vat: number; daily_subscription_no_vat: number }>;
  estimate: {
    monthly_kwh: number;
    vat_rate: number;
    include_vat: boolean;
    components_ron_kwh_no_vat: {
      energie: number;
      distributie: number;
      transport_taxe: number;
      total_fara_abonament: number;
    };
    components_monthly_ron: {
      energie: number;
      distributie: number;
      transport_taxe: number;
      abonament: number;
      subtotal_fara_tva: number;
      tva: number;
    };
    daily_subscription_no_vat: number;
    daily_subscription_with_vat: number;
    effective_price_per_kwh: number;
    contractual_price_per_kwh: number;
    estimated_monthly_bill_ron: number;
    contractual_monthly_bill_ron: number;
    gas_cap_applied: boolean;
    gas_cap_savings_ron: number;
  };
}

export interface OffersResponse {
  utility: 'electricitate' | 'gaze';
  client_type: 'casnic' | 'noncasnic';
  pricing_type: string;
  consumption_kwh: number;
  include_vat: boolean;
  vat_rate: number;
  gas_protection_ref: string;
  gas_protection_cap_ron_kwh_with_vat: number;
  selected_zone: DistributionZone;
  distribution_zones: DistributionZone[];
  last_curated_at: string;
  offers: OfferItem[];
}

export interface WaterOperator {
  id: string;
  name: string;
  city: string;
  region: string;
  counties: string[];
  water_no_vat: number;
  sewerage_no_vat: number;
  water_with_vat: number;
  sewerage_with_vat: number;
  total_no_vat: number;
  total_with_vat: number;
  vat_rate: number;
  yoy_change_pct: number | null;
  effective_from: string;
  approval_ref: string;
  source_url: string;
  history: Array<{
    effective_from: string;
    water_no_vat: number;
    sewerage_no_vat: number;
    approval_ref: string;
  }>;
}

export interface WaterResponse {
  vat_rate: number;
  last_curated_at: string;
  methodology: string;
  summary: {
    operator_count: number;
    covered_counties: number;
    total_counties: number;
    avg_total_with_vat: number;
    avg_total_no_vat: number;
    cheapest: WaterOperator;
    most_expensive: WaterOperator;
  };
  snapshot: { id: number; content_hash: string; fetched_at: string } | null;
  operators: WaterOperator[];
  by_county: Record<string, WaterOperator>;
}

export interface AlertRule {
  id: string;
  name: string;
  metric: 'pzu_ron_mwh' | 'pzu_eur_mwh' | 'elec_offer_ron_kwh' | 'gas_offer_ron_kwh' | 'sen_balance_mw';
  operator: 'lt' | 'lte' | 'gt' | 'gte';
  threshold: number;
  channel: 'in_app' | 'email' | 'telegram';
  target: string;
  enabled: number;
  created_at: string;
}

export interface AlertEvent {
  id: number;
  rule_id: string;
  rule_name: string;
  channel: string;
  target: string;
  triggered_at: string;
  observed_value: number;
  message: string;
}

export interface CollectorStatus {
  collector_name: string;
  last_run_at: string;
  status: 'ok' | 'degraded' | 'error';
  latency_ms: number;
  records_written: number;
  last_hash: string | null;
  error_message: string | null;
}

export interface HealthResponse {
  status: string;
  runtime?: string;
  uptime_seconds: number;
  sse_clients: number;
  fx_eur_ron: number;
  fx_date: string | null;
  entsoe_mode?: string | null;
  database_engine: string;
  redis?: { connected: boolean; hits: number; misses: number };
  counts: Record<string, number>;
  collectors: CollectorStatus[];
  timestamp: string;
}

export interface RawSnapshotSummary {
  id: number;
  source: string;
  source_url: string;
  fetched_at: string;
  content_hash: string;
  http_status: number;
  byte_size: number;
  changed: number;
}
