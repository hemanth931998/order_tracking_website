import { HttpClient, HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { catchError, map, of, throwError } from 'rxjs';
import { today } from './dates';

export type Status =
  | 'Received' | 'Cutting' | 'Stitching' | 'Finishing' | 'Ready' | 'Collected'
  | 'Alteration' | 'Delivered' | 'Cancelled';

/** The normal journey of an order. The other statuses are outside it. */
export const STEPS: Status[] = ['Received', 'Cutting', 'Stitching', 'Finishing', 'Ready', 'Collected'];
export const STATUSES: Status[] = [...STEPS, 'Alteration', 'Delivered', 'Cancelled'];

/** On the dashboard. The other statuses are closed: with the customer, or cancelled. */
export const OPEN: Status[] = ['Received', 'Cutting', 'Stitching', 'Finishing', 'Alteration', 'Ready'];
export const CLOSED: Status[] = ['Collected', 'Delivered', 'Cancelled'];

/** The button that moves an order one step on. */
export const NEXT_STEP: Partial<Record<Status, { status: Status; action: string }>> = {
  Received: { status: 'Cutting', action: 'Start cutting' },
  Cutting: { status: 'Stitching', action: 'Start stitching' },
  Stitching: { status: 'Finishing', action: 'Start finishing' },
  Finishing: { status: 'Ready', action: 'Mark ready' },
  Alteration: { status: 'Ready', action: 'Mark ready' },
  Ready: { status: 'Collected', action: 'Mark collected' },
};

/** The words people see. Change the wording here; the database keeps the short name. */
const LABELS: Partial<Record<Status, string>> = {
  Received: 'Order received',
  Ready: 'Ready for pickup',
  Alteration: 'In alteration',
};
export const statusLabel = (s: Status) => LABELS[s] ?? s;

/** One plain sentence for the customer about what the status means. */
export const STATUS_HINTS: Record<Status, string> = {
  Received: 'We have your order and will start on it soon.',
  Cutting: 'Your cloth is being cut to your measurements.',
  Stitching: 'Your garment is being stitched.',
  Finishing: 'We are adding the last touches and ironing it.',
  Ready: 'Your order is ready. Please collect it during shop hours.',
  Collected: 'You have collected this order. Thank you!',
  Alteration: 'We are altering your garment.',
  Delivered: 'This order has been delivered. Thank you!',
  Cancelled: 'This order was cancelled. Please call us if you have a question.',
};

export interface HistoryItem { status: Status; note: string | null; changedAt: string }

export interface TrackedOrder {
  orderNumber: number;
  customerName: string;
  items: string;
  status: Status;
  courierName: string | null;
  courierTrackingNumber: string | null;
  expectedDelivery: string | null;
  history: HistoryItem[];
}

export type PaymentMethod = 'Cash' | 'Upi' | 'Card' | 'Other';
export interface Payment { id: number; amount: number; method: PaymentMethod; paidAt: string }

export type MessageState = 'Queued' | 'Sending' | 'Sent' | 'Delivered' | 'Read' | 'Failed' | 'Skipped';
export interface WhatsAppMessage { id: number; status: Status; state: MessageState; problem: string | null; updatedAt: string }
export interface WhatsAppInfo {
  on: boolean;
  /** Keys from Meta that are not set yet. */
  missing: string[];
  /** The order statuses that send a message. */
  statuses: Status[];
  sent: number;
  failed: { id: number; orderId: number; customerName: string; problem: string | null; updatedAt: string }[];
}

export type Garment = 'Blouse' | 'Kurta' | 'Salwar' | 'Lehenga' | 'Frock' | 'Other';
export interface MeasurementForm {
  personName: string;
  garment: Garment;
  values: Record<string, number>;
  note: string | null;
}
export interface Measurement extends MeasurementForm { id: number; updatedAt: string }

export interface OrderForm {
  customerName: string;
  phone: string;
  items: string;
  amount: number;
  courierName: string | null;
  courierTrackingNumber: string | null;
  expectedDelivery: string | null;
  trialDate: string | null;
  assignedTo: string | null;
  isUrgent: boolean;
  privateNote: string | null;
  whatsAppUpdates: boolean;
}
/** The advance is saved as the first payment. */
export interface NewOrder extends OrderForm { advance: number; advanceMethod: PaymentMethod; requestId: string }

export interface Order extends OrderForm {
  id: number;
  trackingToken: string;
  /** Goes up when the details change. */
  edits: number;
  status: Status;
  createdAt: string;
  updatedAt: string;
  history: HistoryItem[];
  payments: Payment[];
  messages: WhatsAppMessage[];
  paid: number;
  balance: number;
}

export interface Customer {
  phone: string;
  names: string[];
  balance: number;
  orders: Order[];
  measurements: Measurement[];
}
export interface CustomerPage {
  total: number;
  page: number;
  pageSize: number;
  items: { phone: string; names: string[]; orders: number; lastOrder: string; balance: number }[];
}
export interface Report {
  received: { method: PaymentMethod; amount: number }[];
  orders: number;
  orderValue: number;
  stillToPay: number;
  unpaid: Order[];
  tailors: { name: string | null; orders: number; late: number }[];
}

export interface OrderPage { total: number; elsewhere: number; page: number; pageSize: number; items: Order[] }
/** Unfinished orders by due date. Week is the 7 days after today. */
export type Work = 'All' | 'Late' | 'Today' | 'Week' | 'NoDate';
export type Sort = 'Due' | 'Oldest' | 'Newest';
export interface OrderQuery { group: 'Open' | 'Closed'; status: Status | ''; work: Work | ''; search: string; tailor: string; sort: Sort; page: number }
export interface Summary { statuses: { status: Status; count: number }[]; work: Record<Work, number> }

/** The garment still needs work in these statuses. */
export const UNFINISHED: Status[] = ['Received', 'Cutting', 'Stitching', 'Finishing', 'Alteration'];

export interface Store {
  name: string;
  phone: string;
  countryCode: string;
  address: string;
  hours: string;
  mapUrl: string;
}

@Injectable({ providedIn: 'root' })
export class Api {
  private http = inject(HttpClient);

  store = () => this.http.get<Store>('/api/store');

  track = (orderNumber: number, phone: string) =>
    this.http.post<TrackedOrder>('/api/track', { orderNumber, phone });
  trackByLink = (token: string) =>
    this.http.get<TrackedOrder>(`/api/track/${encodeURIComponent(token)}`);

  login = (username: string, password: string) =>
    this.http.post<void>('/api/auth/login', { username, password });
  logout = () => this.http.post<void>('/api/auth/logout', {});
  me = () => this.http.get('/api/auth/me');

  orders(q: OrderQuery) {
    const params: Record<string, string | number> = { group: q.group, page: q.page, sort: q.sort, today: today() };
    if (q.status) params['status'] = q.status;
    if (q.work) params['work'] = q.work;
    if (q.tailor) params['tailor'] = q.tailor;
    if (q.search.trim()) params['search'] = q.search.trim();
    return this.http.get<OrderPage>('/api/orders', { params });
  }
  summary = () => this.http.get<Summary>('/api/orders/summary', { params: { today: today() } });
  order = (id: number) => this.http.get<Order>(`/api/orders/${id}`);
  create = (o: NewOrder) => this.http.post<Order>('/api/orders', o);
  update = (id: number, o: OrderForm & { edits: number }) => this.http.put<Order>(`/api/orders/${id}`, o);
  setStatus = (orderIds: number[], status: Status, note = '') =>
    this.http.post<{ updated: number; messages: number }>('/api/orders/status', { orderIds, status, note });

  /** `paid` is what the page shows as paid, so the same payment is never added twice. */
  addPayment = (id: number, amount: number, method: PaymentMethod, paid: number) =>
    this.http.post<Order>(`/api/orders/${id}/payments`, { amount, method, paid });
  removePayment = (id: number, paymentId: number) =>
    this.http.delete<Order>(`/api/orders/${id}/payments/${paymentId}`);

  customers = (search: string, page: number) =>
    this.http.get<CustomerPage>('/api/customers', { params: { search: search.trim(), page } });
  customer = (phone: string) => this.http.get<Customer>(`/api/customers/${encodeURIComponent(phone)}`);
  saveMeasurement = (phone: string, m: MeasurementForm) =>
    this.http.put<Measurement>(`/api/customers/${encodeURIComponent(phone)}/measurements`, m);
  deleteMeasurement = (id: number) => this.http.delete<void>(`/api/measurements/${id}`);

  whatsApp = () => this.http.get<WhatsAppInfo>('/api/whatsapp');
  setWhatsApp = (on: boolean) => this.http.put<void>('/api/whatsapp', { on });
  sendWhatsApp = (id: number) => this.http.post<Order>(`/api/orders/${id}/whatsapp`, {});

  tailors = () => this.http.get<string[]>('/api/tailors');
  report = (from: Date, to: Date) =>
    this.http.get<Report>('/api/reports', { params: { from: from.toISOString(), to: to.toISOString(), today: today() } });
}

export function errorText(e: HttpErrorResponse): string {
  if (e.status === 0) return 'No connection. Check your internet and try again.';
  if (e.status === 429) return 'Too many tries. Please wait a minute and try again.';
  if (e.status >= 400 && e.status < 500 && e.error?.detail) return e.error.detail;
  return 'Something went wrong. Please try again.';
}

/** Sends the shop user back to the login page when the login has expired. */
export const loginExpired: HttpInterceptorFn = (req, next) => {
  const router = inject(Router);
  return next(req).pipe(
    catchError((e: HttpErrorResponse) => {
      if (e.status === 401 && !req.url.startsWith('/api/auth/')) router.navigateByUrl('/login');
      return throwError(() => e);
    }),
  );
};

export const shopOnly: CanActivateFn = () => {
  const router = inject(Router);
  return inject(Api).me().pipe(
    map(() => true),
    catchError(() => of(router.parseUrl('/login'))),
  );
};
