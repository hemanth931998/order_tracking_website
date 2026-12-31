import { Garment, Measurement } from './api';

export const GARMENTS: { key: Garment; label: string }[] = [
  { key: 'Blouse', label: 'Blouse' },
  { key: 'Kurta', label: 'Kurta / churidar top' },
  { key: 'Salwar', label: 'Salwar / pant' },
  { key: 'Lehenga', label: 'Lehenga / skirt' },
  { key: 'Frock', label: 'Frock' },
  { key: 'Other', label: 'Other' },
];
export const garmentLabel = (g: Garment) => GARMENTS.find((x) => x.key === g)!.label;

/** The boxes for each garment, in inches. Add or rename boxes here. */
export const MEASURES: Record<Garment, string[]> = {
  Blouse: ['Length', 'Shoulder', 'Chest', 'Under bust', 'Waist', 'Front neck', 'Back neck', 'Armhole', 'Sleeve length', 'Sleeve round'],
  Kurta: ['Length', 'Shoulder', 'Chest', 'Waist', 'Hip', 'Front neck', 'Back neck', 'Armhole', 'Sleeve length', 'Sleeve round'],
  Salwar: ['Length', 'Waist', 'Hip', 'Thigh', 'Knee', 'Bottom'],
  Lehenga: ['Length', 'Waist', 'Hip'],
  Frock: ['Length', 'Shoulder', 'Chest', 'Waist', 'Front neck', 'Back neck', 'Armhole', 'Sleeve length'],
  Other: ['Length', 'Shoulder', 'Chest', 'Waist', 'Hip'],
};

/** The saved sizes in the same order as the boxes. */
export const orderedValues = (m: Measurement) => {
  const usual = MEASURES[m.garment];
  const place = (k: string) => (usual.includes(k) ? usual.indexOf(k) : usual.length);
  return Object.entries(m.values).sort((a, b) => place(a[0]) - place(b[0]));
};
