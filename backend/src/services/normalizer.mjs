/**
 * Motor explicit de normalizare prețuri, unități și taxe (TVA 21% energie/gaze, 11% apă).
 * Previne amestecarea accidentală a tarifelor cu/fără TVA sau cu/fără distribuție.
 */

export const ROMANIA_VAT = {
  electricitate: 0.21,
  gaze: 0.21,
  apa: 0.11,
};

export function round(value, decimals = 4) {
  const factor = 10 ** decimals;
  return Math.round((Number(value) + Number.EPSILON) * factor) / factor;
}

export function ronPerMwhToRonPerKwh(ronMwh) {
  return round(ronMwh / 1000, 4);
}

export function ronToEur(ron, fxEurRon) {
  if (!fxEurRon || fxEurRon <= 0) return null;
  return round(ron / fxEurRon, 2);
}

export function applyVat(amountNoVat, vatRate) {
  return round(amountNoVat * (1 + vatRate), 4);
}

/**
 * Calculează defalcarea completă a facturii lunare pentru o ofertă de electricitate sau gaze.
 * Toate componentele intră explicit fără TVA; TVA-ul se aplică transparent la final.
 */
export function computeOfferEstimate({
  utilityType,
  activeEnergyNoVat,
  dailySubscriptionNoVat = 0,
  zone,
  monthlyKwh,
  daysInMonth = 30,
  vatRate = ROMANIA_VAT[utilityType] ?? 0.21,
  includeVat = true,
  gasProtectionCapWithVat = 0.31,
  clientType = 'casnic',
}) {
  const kwh = Math.max(1, Number(monthlyKwh) || 1);
  const distNoVat =
    utilityType === 'electricitate'
      ? Number(zone.electricity_dist_no_vat)
      : Number(zone.gas_dist_no_vat);
  const transportTaxesNoVat =
    utilityType === 'electricitate'
      ? Number(zone.electricity_transport_taxes_no_vat)
      : Number(zone.gas_transport_no_vat);

  const unitNoVat = activeEnergyNoVat + distNoVat + transportTaxesNoVat;
  const unitWithVat = unitNoVat * (1 + vatRate);

  const subscriptionMonthlyNoVat = dailySubscriptionNoVat * daysInMonth;
  const subscriptionMonthlyWithVat = subscriptionMonthlyNoVat * (1 + vatRate);

  const energyCostNoVat = activeEnergyNoVat * kwh;
  const distCostNoVat = distNoVat * kwh;
  const transportCostNoVat = transportTaxesNoVat * kwh;

  const contractualSubtotalNoVat = energyCostNoVat + distCostNoVat + transportCostNoVat + subscriptionMonthlyNoVat;
  const contractualVatAmount = contractualSubtotalNoVat * vatRate;
  const contractualTotalWithVat = contractualSubtotalNoVat + contractualVatAmount;

  // Pentru gaze naturale casnici: mecanismul legal OUG 12/2026 (minimul dintre prețul contractual și plafonul de referință)
  let gasCapApplied = false;
  let effectiveUnitWithVat = contractualTotalWithVat / kwh;
  let finalTotalWithVat = contractualTotalWithVat;
  let finalSubtotalNoVat = contractualSubtotalNoVat;
  let finalVatAmount = contractualVatAmount;

  if (utilityType === 'gaze' && clientType === 'casnic' && gasProtectionCapWithVat > 0) {
    const cappedTotalWithVat = gasProtectionCapWithVat * kwh;
    if (cappedTotalWithVat < contractualTotalWithVat) {
      gasCapApplied = true;
      finalTotalWithVat = cappedTotalWithVat;
      finalSubtotalNoVat = cappedTotalWithVat / (1 + vatRate);
      finalVatAmount = finalTotalWithVat - finalSubtotalNoVat;
      effectiveUnitWithVat = gasProtectionCapWithVat;
    }
  }

  const displayedTotal = includeVat ? finalTotalWithVat : finalSubtotalNoVat;
  const displayedUnitPerKwh = displayedTotal / kwh;
  const contractualUnitDisplayed = (includeVat ? contractualTotalWithVat : contractualSubtotalNoVat) / kwh;

  return {
    monthly_kwh: kwh,
    vat_rate: vatRate,
    include_vat: includeVat,
    components_ron_kwh_no_vat: {
      energie: round(activeEnergyNoVat, 4),
      distributie: round(distNoVat, 4),
      transport_taxe: round(transportTaxesNoVat, 4),
      total_fara_abonament: round(unitNoVat, 4),
    },
    components_monthly_ron: {
      energie: round(energyCostNoVat, 2),
      distributie: round(distCostNoVat, 2),
      transport_taxe: round(transportCostNoVat, 2),
      abonament: round(subscriptionMonthlyNoVat, 2),
      subtotal_fara_tva: round(finalSubtotalNoVat, 2),
      tva: round(finalVatAmount, 2),
    },
    daily_subscription_no_vat: round(dailySubscriptionNoVat, 4),
    daily_subscription_with_vat: round(dailySubscriptionNoVat * (1 + vatRate), 4),
    unit_with_vat_no_sub: round(unitWithVat, 4),
    effective_price_per_kwh: round(displayedUnitPerKwh, 4),
    contractual_price_per_kwh: round(contractualUnitDisplayed, 4),
    estimated_monthly_bill_ron: round(displayedTotal, 2),
    contractual_monthly_bill_ron: round(includeVat ? contractualTotalWithVat : contractualSubtotalNoVat, 2),
    gas_cap_applied: gasCapApplied,
    gas_cap_savings_ron: gasCapApplied
      ? round((includeVat ? contractualTotalWithVat : contractualSubtotalNoVat) - displayedTotal, 2)
      : 0,
  };
}

/**
 * Normalizează tarifele operatorilor regionali de apă-canal (TVA 11%).
 */
export function normalizeWaterOperator(op, vatRate = ROMANIA_VAT.apa) {
  const waterWithVat = round(op.water_no_vat * (1 + vatRate), 2);
  const sewerageWithVat = round(op.sewerage_no_vat * (1 + vatRate), 2);
  const totalNoVat = round(op.water_no_vat + op.sewerage_no_vat, 2);
  const totalWithVat = round(totalNoVat * (1 + vatRate), 2);

  const prev = op.history && op.history.length >= 2 ? op.history[op.history.length - 2] : null;
  const prevTotalNoVat = prev ? round(prev.water_no_vat + prev.sewerage_no_vat, 2) : null;
  const yoyChangePct =
    prevTotalNoVat && prevTotalNoVat > 0
      ? round(((totalNoVat - prevTotalNoVat) / prevTotalNoVat) * 100, 1)
      : null;

  return {
    ...op,
    vat_rate: vatRate,
    water_with_vat: waterWithVat,
    sewerage_with_vat: sewerageWithVat,
    total_no_vat: totalNoVat,
    total_with_vat: totalWithVat,
    yoy_change_pct: yoyChangePct,
  };
}
