import { Pipe, PipeTransform } from '@angular/core';
import { PaymentMethod } from './api';

/** 125000 becomes ₹1,25,000. */
export const rupees = (n: number) =>
  '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 });

@Pipe({ name: 'rupees' })
export class RupeesPipe implements PipeTransform {
  transform = rupees;
}

export const METHODS: { key: PaymentMethod; label: string }[] = [
  { key: 'Cash', label: 'Cash' },
  { key: 'Upi', label: 'UPI' },
  { key: 'Card', label: 'Card' },
  { key: 'Other', label: 'Other' },
];
export const methodLabel = (m: PaymentMethod) => METHODS.find((x) => x.key === m)!.label;
