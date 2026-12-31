import type { PaymentMethod } from './api';

/** The rules for the order form. The server checks the same rules in api/OrderEndpoints.cs. */
export interface OrderInput {
  customerName: string;
  phone: string;
  items: string;
  amount: string;
  courierName: string | null;
  courierTrackingNumber: string | null;
  expectedDelivery: string | null;
  trialDate: string | null;
  assignedTo: string | null;
  isUrgent: boolean;
  privateNote: string | null;
  whatsAppUpdates: boolean;
  /** Only used for a new order. */
  advance: string;
  advanceMethod: PaymentMethod;
}
/** What the order already has, so an old order can still be edited. */
export interface Saved { expectedDelivery: string | null; trialDate: string | null; paid: number }
export type Field = keyof OrderInput;

export const MAX_AMOUNT = 999_999;

const digits = (s: string) => s.replace(/\D/g, '');

function phoneProblem(phone: string): string | null {
  const text = phone.trim();
  if (!text) return 'Enter the phone number.';
  if (!/^\+?[\d\s()-]+$/.test(text)) return 'Use only numbers in the phone number.';
  let d = digits(text);
  if (text.startsWith('+') && !d.startsWith('91')) {
    return d.length >= 11 && d.length <= 15 ? null : 'Enter the full number with its country code.';
  }
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (d.length !== 10) return `Enter a 10-digit mobile number. This one has ${d.length}.`;
  if (!/^[6-9]/.test(d)) return 'A mobile number starts with 6, 7, 8 or 9.';
  return null;
}

export function amountProblem(amount: string): string | null {
  const text = amount.trim().replaceAll(',', '');
  if (!text) return 'Enter the amount. Use 0 if it is free.';
  if (text.startsWith('-')) return 'The amount cannot be less than 0.';
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return 'Enter the amount in numbers, like 1500 or 1500.50.';
  if (Number(text) > MAX_AMOUNT) return 'The amount can be at most ₹9,99,999.';
  return null;
}

function dateProblem(date: string | null, saved: string | null | undefined, today: string): string | null {
  if (!date || date === saved) return null;
  const nextYear = `${Number(today.slice(0, 4)) + 1}${today.slice(4)}`;
  if (date < today) return 'Choose today or a later date.';
  return date > nextYear ? 'Choose a date within one year.' : null;
}

/** Returns a message for each box that needs fixing. */
export function checkOrder(o: OrderInput, today: string, saved: Saved | null = null) {
  const problems: Partial<Record<Field, string>> = {};
  const add = (field: Field, message: string | null) => { if (message) problems[field] = message; };

  const name = o.customerName.trim();
  add('customerName', !name ? 'Enter the customer name.' : !/\p{L}/u.test(name) ? 'The name needs letters.' : null);
  add('phone', phoneProblem(o.phone));
  add('items', o.items.trim() ? null : 'Enter what the customer ordered.');
  const amount = amountProblem(o.amount);
  const paid = saved?.paid ?? 0;
  add('amount', amount ?? (toAmount(o.amount) < paid ? `The customer already paid ₹${paid}. The amount cannot be less.` : null));
  if (!saved && o.advance.trim()) {
    add('advance', amountProblem(o.advance)
      ?? (!amount && toAmount(o.advance) > toAmount(o.amount) ? 'The advance is more than the amount.' : null));
  }

  add('expectedDelivery', dateProblem(o.expectedDelivery, saved?.expectedDelivery, today));
  const late = o.trialDate && o.expectedDelivery && o.trialDate > o.expectedDelivery;
  add('trialDate', dateProblem(o.trialDate, saved?.trialDate, today)
    ?? (late ? 'The trial must be on or before the ready date.' : null));
  return problems;
}

export const toAmount = (amount: string) => Number(amount.trim().replaceAll(',', ''));
