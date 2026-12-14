/**
 * Motor de evaluare alerte în timp real (PZU, SEN, oferte).
 * Previne spam-ul prin cooldown de 30 minute per regulă.
 */

const OP_LABELS = {
  lt: '<',
  lte: '≤',
  gt: '>',
  gte: '≥',
};

const METRIC_META = {
  pzu_ron_mwh: { label: 'Preț PZU curent', unit: 'lei/MWh' },
  pzu_eur_mwh: { label: 'Preț PZU curent (EUR)', unit: 'EUR/MWh' },
  elec_offer_ron_kwh: { label: 'Cea mai ieftină ofertă electricitate', unit: 'lei/kWh' },
  gas_offer_ron_kwh: { label: 'Cea mai ieftină ofertă gaze', unit: 'lei/kWh' },
  sen_balance_mw: { label: 'Sold SEN ((-) export / (+) import)', unit: 'MW' },
};

export function matchesCondition(value, operator, threshold) {
  if (typeof value !== 'number' || Number.isNaN(value)) return false;
  switch (operator) {
    case 'lt': return value < threshold;
    case 'lte': return value <= threshold;
    case 'gt': return value > threshold;
    case 'gte': return value >= threshold;
    default: return false;
  }
}

export function evaluateAlerts(db, metrics, onTriggered) {
  const rules = db.prepare('SELECT * FROM alert_rule WHERE enabled = 1').all();
  const triggered = [];

  for (const rule of rules) {
    const observed = metrics[rule.metric];
    if (observed === undefined || observed === null) continue;
    if (!matchesCondition(observed, rule.operator, rule.threshold)) continue;

    // Cooldown de 30 minute per regulă
    const recent = db
      .prepare(`
        SELECT id FROM alert_event
        WHERE rule_id = ? AND datetime(triggered_at) >= datetime('now', '-30 minutes')
        ORDER BY id DESC LIMIT 1
      `)
      .get(rule.id);
    if (recent) continue;

    const meta = METRIC_META[rule.metric] ?? { label: rule.metric, unit: '' };
    const message = `${rule.name}: ${meta.label} a atins ${observed.toFixed(2)} ${meta.unit} (prag ${OP_LABELS[rule.operator]} ${rule.threshold} ${meta.unit}).`;

    const res = db
      .prepare('INSERT INTO alert_event (rule_id, triggered_at, observed_value, message) VALUES (?, ?, ?, ?)')
      .run(rule.id, new Date().toISOString(), observed, message);

    const event = {
      id: Number(res.lastInsertRowid),
      rule_id: rule.id,
      rule_name: rule.name,
      channel: rule.channel,
      target: rule.target,
      triggered_at: new Date().toISOString(),
      observed_value: observed,
      message,
    };
    triggered.push(event);
    if (onTriggered) onTriggered(event);
  }

  return triggered;
}
