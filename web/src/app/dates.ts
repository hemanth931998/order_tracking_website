import { formatDate } from '@angular/common';

const DAY = 86_400_000;

/** Today in the shop, as 2026-12-31. */
export const today = () => formatDate(new Date(), 'yyyy-MM-dd', 'en-US');

export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to.slice(0, 10)) - Date.parse(from.slice(0, 10))) / DAY);

export interface Due { text: string; level: 'late' | 'soon' | 'later' }

export function dueInfo(date: string, now: string): Due {
  const days = daysBetween(now, date);
  if (days < 0) return { text: days === -1 ? '1 day late' : `${-days} days late`, level: 'late' };
  if (days === 0) return { text: 'Due today', level: 'soon' };
  if (days === 1) return { text: 'Due tomorrow', level: 'soon' };
  return { text: `In ${days} days`, level: 'later' };
}

/** How long ago the order was taken. The server sends UTC, so change it to the local day first. */
export function ageText(createdAt: string, now: string): string {
  const days = daysBetween(formatDate(createdAt, 'yyyy-MM-dd', 'en-US'), now);
  return days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : `${days} days ago`;
}
