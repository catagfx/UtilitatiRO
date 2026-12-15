/**
 * Mapare completă a tuturor celor 42 de județe ale României:
 *   - key: exact numele din data/romania-counties.geojson & data/water-tariffs.json
 *   - label: denumire oficială cu diacritice românești
 *   - zoneId: operatorul de distribuție electricitate/gaze aferent județului
 * Astfel, utilizatorul alege o singură dată județul lui și nu trebuie să știe ce înseamnă "DEER" sau "Delgaz".
 */
export interface CountyInfo {
  key: string;
  label: string;
  zoneId: string;
}

export const ROMANIA_COUNTIES: CountyInfo[] = [
  { key: 'Alba', label: 'Alba', zoneId: 'deer-ts' },
  { key: 'Arad', label: 'Arad', zoneId: 're-banat' },
  { key: 'Arges', label: 'Argeș', zoneId: 'distributie-oltenia' },
  { key: 'Bacau', label: 'Bacău', zoneId: 'delgaz-grid' },
  { key: 'Bihor', label: 'Bihor', zoneId: 'deer-tn' },
  { key: 'Bistrita-Nasaud', label: 'Bistrița-Năsăud', zoneId: 'deer-tn' },
  { key: 'Botosani', label: 'Botoșani', zoneId: 'delgaz-grid' },
  { key: 'Braila', label: 'Brăila', zoneId: 'deer-mn' },
  { key: 'Brasov', label: 'Brașov', zoneId: 'deer-ts' },
  { key: 'Bucuresti', label: 'București', zoneId: 're-muntenia' },
  { key: 'Buzau', label: 'Buzău', zoneId: 'deer-mn' },
  { key: 'Calarasi', label: 'Călărași', zoneId: 're-dobrogea' },
  { key: 'Caras-Severin', label: 'Caraș-Severin', zoneId: 're-banat' },
  { key: 'Cluj', label: 'Cluj', zoneId: 'deer-tn' },
  { key: 'Constanta', label: 'Constanța', zoneId: 're-dobrogea' },
  { key: 'Covasna', label: 'Covasna', zoneId: 'deer-ts' },
  { key: 'Dambovita', label: 'Dâmbovița', zoneId: 'deer-mn' },
  { key: 'Dolj', label: 'Dolj', zoneId: 'distributie-oltenia' },
  { key: 'Galati', label: 'Galați', zoneId: 'deer-mn' },
  { key: 'Giurgiu', label: 'Giurgiu', zoneId: 're-muntenia' },
  { key: 'Gorj', label: 'Gorj', zoneId: 'distributie-oltenia' },
  { key: 'Harghita', label: 'Harghita', zoneId: 'deer-ts' },
  { key: 'Hunedoara', label: 'Hunedoara', zoneId: 're-banat' },
  { key: 'Ialomita', label: 'Ialomița', zoneId: 're-dobrogea' },
  { key: 'Iasi', label: 'Iași', zoneId: 'delgaz-grid' },
  { key: 'Ilfov', label: 'Ilfov', zoneId: 're-muntenia' },
  { key: 'Maramures', label: 'Maramureș', zoneId: 'deer-tn' },
  { key: 'Mehedinti', label: 'Mehedinți', zoneId: 'distributie-oltenia' },
  { key: 'Mures', label: 'Mureș', zoneId: 'deer-ts' },
  { key: 'Neamt', label: 'Neamț', zoneId: 'delgaz-grid' },
  { key: 'Olt', label: 'Olt', zoneId: 'distributie-oltenia' },
  { key: 'Prahova', label: 'Prahova', zoneId: 'deer-mn' },
  { key: 'Salaj', label: 'Sălaj', zoneId: 'deer-tn' },
  { key: 'Satu Mare', label: 'Satu Mare', zoneId: 'deer-tn' },
  { key: 'Sibiu', label: 'Sibiu', zoneId: 'deer-ts' },
  { key: 'Suceava', label: 'Suceava', zoneId: 'delgaz-grid' },
  { key: 'Teleorman', label: 'Teleorman', zoneId: 'distributie-oltenia' },
  { key: 'Timis', label: 'Timiș', zoneId: 're-banat' },
  { key: 'Tulcea', label: 'Tulcea', zoneId: 're-dobrogea' },
  { key: 'Valcea', label: 'Vâlcea', zoneId: 'distributie-oltenia' },
  { key: 'Vaslui', label: 'Vaslui', zoneId: 'delgaz-grid' },
  { key: 'Vrancea', label: 'Vrancea', zoneId: 'deer-mn' },
];

export const COUNTY_MAP = new Map(ROMANIA_COUNTIES.map((c) => [c.key, c]));

export function getCountyLabel(key: string): string {
  return COUNTY_MAP.get(key)?.label ?? key;
}

export function getZoneForCounty(key: string): string {
  return COUNTY_MAP.get(key)?.zoneId ?? 'deer-ts';
}
