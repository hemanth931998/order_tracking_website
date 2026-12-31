import { DatePipe, formatDate } from '@angular/common';
import { Component, DestroyRef, ElementRef, computed, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Api, Customer, MessageState, NEXT_STEP, NewOrder, Order, OrderForm, STATUSES, STEPS, Status, UNFINISHED, errorText, statusLabel } from './api';
import { Field, OrderInput, checkOrder, toAmount } from './check-order';
import { ageText, dueInfo, today } from './dates';
import { autoRefresh } from './live';
import { METHODS, RupeesPipe, rupees } from './money';
import { Payments } from './payments';
import { StoreInfo } from './store';

const dayFromNow = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return formatDate(d, 'yyyy-MM-dd', 'en-US');
};

const blank = (): OrderInput => ({
  customerName: '', phone: '', items: '', amount: '',
  courierName: '', courierTrackingNumber: '', expectedDelivery: null,
  trialDate: null, assignedTo: '', isUrgent: false, privateNote: '', whatsAppUpdates: false, advance: '', advanceMethod: 'Cash',
});

@Component({
  imports: [FormsModule, RouterLink, DatePipe, Payments, RupeesPipe],
  template: `
    <p><a routerLink="/admin">← Open orders</a></p>
    <div class="row between">
      <h1>{{ id() ? 'Order #' + id() : 'New order' }}</h1>
      @if (order(); as o) {
        <div class="row">
          <a class="button" [routerLink]="['/admin/customers', o.phone]">Measurements</a>
          <a class="button" [routerLink]="['/admin/orders', o.id, 'slip']">Print</a>
        </div>
      }
    </div>
    @if (message()) { <p role="status">{{ message() }}</p> }
    @if (error()) { <p class="error" role="alert">{{ error() }}</p> }

    <div class="columns" [class.single]="!id()">
      @if (order(); as o) {
        <section class="card">
          <p><span class="badge" [attr.data-status]="o.status">{{ label(o.status) }}</span>
            @if (o.isUrgent) { <span class="urgent">Urgent</span> }</p>
          <p>
            Ordered {{ o.createdAt | date: 'd MMM' }} <span class="muted">({{ age(o) }})</span>
            @if (due(o); as d) {
              <br />Ready by {{ o.expectedDelivery | date: 'd MMM' }} <strong class="due-{{ d.level }}">{{ d.text }}</strong>
            }
            @if (o.assignedTo) { <br />Tailor: {{ o.assignedTo }} }
          </p>
          @if (step(o) >= 0) {
            <ol class="stitch" aria-hidden="true">
              @for (s of steps; track s) { <li [class.done]="$index <= step(o)" [class.now]="$index === step(o)"></li> }
            </ol>
          }
          @if (next[o.status]; as n) {
            @if (o.status === 'Ready' && o.balance > 0) { <p class="due">{{ o.balance | rupees }} is still to be paid.</p> }
            <button class="primary wide" [disabled]="busy()" (click)="advance(n.status)">{{ n.action }}</button>
          }
          <details class="other" [open]="!next[o.status]">
          <summary>Other status, or add a note</summary>
          <form (ngSubmit)="changeStatus()">
            <label>New status
              <select name="status" [(ngModel)]="newStatus">
                @for (s of statuses; track s) { <option [value]="s">{{ label(s) }}</option> }
              </select>
            </label>
            <label>Note for the customer (optional)
              <input name="note" maxlength="300" [(ngModel)]="note" />
            </label>
            @if (o.balance > 0 && (newStatus() === 'Collected' || newStatus() === 'Delivered')) {
              <p class="due">{{ o.balance | rupees }} is still to be paid.</p>
            }
            <button class="primary" [disabled]="busy()">Update status</button>
          </form>
          </details>

          <app-payments [order]="o" (changed)="order.set($event)" />

          <h2>Tell the customer</h2>
          <div class="row tell">
            <a class="button whatsapp" target="_blank" rel="noopener" [href]="whatsapp()">Send on WhatsApp</a>
            <button (click)="copyLink()" aria-live="polite">{{ copied() ? 'Link copied' : 'Copy tracking link' }}</button>
          </div>

          @if (whatsAppOn() || o.messages.length) {
            <h2>Automatic WhatsApp</h2>
            <ul class="history">
              @for (m of o.messages; track m.id) {
                <li>
                  <strong [class.due-late]="m.state === 'Failed'">{{ stateText[m.state] }}</strong>: {{ label(m.status) }}
                  <span class="muted">{{ m.updatedAt | date: 'd MMM, h:mm a' }}</span>
                  @if (m.problem) { <p>{{ m.problem }}</p> }
                </li>
              } @empty { <li class="muted">{{ o.whatsAppUpdates ? 'Nothing sent yet.' : 'This customer has not agreed to WhatsApp updates.' }}</li> }
            </ul>
            @if (canSend(o)) {
              <button [disabled]="busy()" (click)="sendNow()">Send "{{ label(o.status) }}" message now</button>
            }
          }

          <h2>History</h2>
          <ul class="history">
            @for (h of o.history; track $index) {
              <li>
                <strong>{{ label(h.status) }}</strong>
                <span class="muted">{{ h.changedAt | date: 'd MMM y, h:mm a' }}</span>
                @if (h.note) { <p>{{ h.note }}</p> }
              </li>
            }
          </ul>
        </section>
      }

      @if (!id() || order()) {
        <form class="card order-form" (ngSubmit)="save()" autocomplete="off">
          <h2>Customer</h2>
          <div class="fields">
            <div class="field">
              <label for="customerName">Name</label>
              <input id="customerName" name="customerName" [(ngModel)]="form.customerName" (blur)="touch('customerName')"
                [attr.aria-invalid]="shown('customerName') ? true : null" [attr.aria-describedby]="shown('customerName') ? 'customerName-problem' : null"
                maxlength="100" autocapitalize="words" />
              @if (shown('customerName'); as m) { <p class="problem" id="customerName-problem">{{ m }}</p> }
            </div>
            <div class="field">
              <label for="phone">Mobile number</label>
              <input id="phone" name="phone" [(ngModel)]="form.phone" (blur)="touch('phone')"
                [attr.aria-invalid]="shown('phone') ? true : null" [attr.aria-describedby]="shown('phone') ? 'phone-problem' : null"
                type="tel" inputmode="tel" maxlength="18" placeholder="98765 43210"
                (beforeinput)="allow($event, phoneKeys)" />
              @if (shown('phone'); as m) { <p class="problem" id="phone-problem">{{ m }}</p> }
            </div>
          </div>
          <label class="check agree"><input type="checkbox" name="whatsAppUpdates" [(ngModel)]="form.whatsAppUpdates" />
            The customer agrees to WhatsApp updates</label>
          @if (known(); as c) {
            <p class="due known">
              Ordered before: {{ c.names.join(', ') }}, {{ c.orders.length }} {{ c.orders.length === 1 ? 'order' : 'orders' }}@if (c.balance > 0) {, {{ c.balance | rupees }} to pay}.
              {{ c.measurements.length ? 'Measurements are saved.' : 'No measurements yet.' }}
            </p>
          }

          <h2>Order</h2>
          <div class="fields">
            <div class="field full">
              <label for="items">Items</label>
              <textarea id="items" name="items" [(ngModel)]="form.items" (blur)="touch('items')"
                [attr.aria-invalid]="shown('items') ? true : null" [attr.aria-describedby]="shown('items') ? 'items-problem' : null"
                rows="3" maxlength="1000" placeholder="1 x blouse stitching, red silk"></textarea>
              @if (shown('items'); as m) { <p class="problem" id="items-problem">{{ m }}</p> }
            </div>
            <div class="field">
              <label for="amount">Amount</label>
              <div class="money">
                <span aria-hidden="true">₹</span>
                <input id="amount" name="amount" [(ngModel)]="form.amount" (blur)="touch('amount')"
                [attr.aria-invalid]="shown('amount') ? true : null" [attr.aria-describedby]="shown('amount') ? 'amount-problem' : null"
                  inputmode="decimal" maxlength="12" placeholder="1500" (beforeinput)="allow($event, amountKeys)" />
              </div>
              @if (shown('amount'); as m) { <p class="problem" id="amount-problem">{{ m }}</p> }
            </div>
            <div class="field">
              <label for="expectedDelivery">Ready by (optional)</label>
              <input id="expectedDelivery" name="expectedDelivery" [(ngModel)]="form.expectedDelivery" (blur)="touch('expectedDelivery')"
                [attr.aria-invalid]="shown('expectedDelivery') ? true : null" [attr.aria-describedby]="shown('expectedDelivery') ? 'expectedDelivery-problem' : null"
                type="date" [min]="id() ? '' : today" />
              <div class="chips" role="group" aria-label="Quick dates">
                @for (d of quickDates; track d.date) {
                  <button type="button" [class.on]="form.expectedDelivery === d.date"
                    [attr.aria-pressed]="form.expectedDelivery === d.date" (click)="form.expectedDelivery = d.date">
                    {{ d.label }}
                  </button>
                }
              </div>
              @if (shown('expectedDelivery'); as m) { <p class="problem" id="expectedDelivery-problem">{{ m }}</p> }
            </div>
            @if (!id()) {
              <div class="field">
                <label for="advance">Advance paid (optional)</label>
                <div class="money">
                  <span aria-hidden="true">₹</span>
                  <input id="advance" name="advance" [(ngModel)]="form.advance" (blur)="touch('advance')"
                [attr.aria-invalid]="shown('advance') ? true : null" [attr.aria-describedby]="shown('advance') ? 'advance-problem' : null"
                    inputmode="decimal" maxlength="12" (beforeinput)="allow($event, amountKeys)" />
                </div>
                @if (shown('advance'); as m) { <p class="problem" id="advance-problem">{{ m }}</p> }
              </div>
              <div class="field">
                <label for="advanceMethod">Advance paid by</label>
                <select id="advanceMethod" name="advanceMethod" [(ngModel)]="form.advanceMethod">
                  @for (m of methods; track m.key) { <option [value]="m.key">{{ m.label }}</option> }
                </select>
              </div>
            }
          </div>

          <h2>Work</h2>
          <div class="fields">
            <div class="field">
              <label for="assignedTo">Tailor (optional)</label>
              <input id="assignedTo" name="assignedTo" maxlength="100" list="tailors" autocapitalize="words" [(ngModel)]="form.assignedTo" />
              <datalist id="tailors">@for (t of tailors(); track t) { <option [value]="t"></option> }</datalist>
            </div>
            <div class="field">
              <label for="trialDate">Trial date (optional)</label>
              <input id="trialDate" name="trialDate" [(ngModel)]="form.trialDate" (blur)="touch('trialDate')"
                [attr.aria-invalid]="shown('trialDate') ? true : null" [attr.aria-describedby]="shown('trialDate') ? 'trialDate-problem' : null"
                type="date" [min]="id() ? '' : today" />
              @if (shown('trialDate'); as m) { <p class="problem" id="trialDate-problem">{{ m }}</p> }
            </div>
            <div class="field full">
              <label for="privateNote">Private note (optional)</label>
              <textarea id="privateNote" name="privateNote" rows="2" maxlength="1000" aria-describedby="privateNote-hint"
                [(ngModel)]="form.privateNote"></textarea>
              <span class="sub" id="privateNote-hint">For the shop and tailor. The customer does not see it.</span>
            </div>
            <label class="check full"><input type="checkbox" name="isUrgent" [(ngModel)]="form.isUrgent" /> Urgent order</label>
          </div>

          <details [open]="!!order()?.courierName || !!order()?.courierTrackingNumber">
            <summary>Send by courier</summary>
            <div class="fields">
              <div class="field">
                <label for="courierName">Courier name</label>
                <input id="courierName" name="courierName" maxlength="100" [(ngModel)]="form.courierName" />
              </div>
              <div class="field">
                <label for="courierTrackingNumber">Courier tracking no.</label>
                <input id="courierTrackingNumber" name="courierTrackingNumber" maxlength="100"
                  [(ngModel)]="form.courierTrackingNumber" />
              </div>
            </div>
          </details>

          <div class="submit">
            @if (formError()) { <p class="error" role="alert">{{ formError() }}</p> }
            @if (formMessage()) { <p role="status">{{ formMessage() }}</p> }
            <button class="primary" [disabled]="busy()">{{ id() ? 'Save details' : 'Create order' }}</button>
          </div>
        </form>
      }
    </div>
  `,
})
export class OrderPageView {
  /** From the address. Missing on /admin/orders/new. */
  readonly id = input<string>();
  /** From the "New order" button of a customer: ?phone=...&name=... */
  readonly phone = input<string>();
  readonly name = input<string>();

  private api = inject(Api);
  private router = inject(Router);
  private store = inject(StoreInfo);
  protected statuses = STATUSES;
  protected label = statusLabel;
  protected methods = METHODS;
  protected steps = STEPS;
  protected next = NEXT_STEP;
  protected step = (o: Order) => STEPS.indexOf(o.status);
  protected stateText: Record<MessageState, string> = {
    Queued: 'Waiting to send', Sending: 'Sending', Sent: 'Sent', Delivered: 'Delivered', Read: 'Read',
    Failed: 'Failed', Skipped: 'Not sent',
  };
  protected whatsAppOn = signal(false);
  private messageStatuses = signal<Status[]>([]);
  protected tailors = signal<string[]>([]);
  /** The customer with the typed phone number, when they ordered before. */
  protected known = signal<Customer | null>(null);

  protected order = signal<Order | null>(null);
  protected form = blank();
  private edits = 0;
  /** The details form as it was filled in. Different now means unsaved changes. */
  private filled = '';
  private sent?: { text: string; id: string };
  protected newStatus = signal<Status>('Received');
  protected note = signal('');
  protected message = signal('');
  protected error = signal('');
  protected busy = signal(false);
  protected copied = signal(false);
  protected due = (o: Order) =>
    o.expectedDelivery && UNFINISHED.includes(o.status) ? dueInfo(o.expectedDelivery, today()) : null;
  protected age = (o: Order) => ageText(o.createdAt, today());
  protected formMessage = signal('');
  protected formError = signal('');

  protected today = dayFromNow(0);
  protected quickDates = [
    { label: '3 days', date: dayFromNow(3) },
    { label: '1 week', date: dayFromNow(7) },
    { label: '2 weeks', date: dayFromNow(14) },
  ];
  protected phoneKeys = /^[\d\s+()-]$/;
  protected amountKeys = /^[\d.,]$/;

  private page: HTMLElement = inject(ElementRef).nativeElement;
  /** Boxes the user has left. A box shows no message before that. */
  private touched = signal<ReadonlySet<Field>>(new Set());

  private link = computed(() => `${location.origin}/t/${this.order()!.trackingToken}`);

  protected whatsapp = computed(() => {
    const o = this.order()!;
    const { name, countryCode } = this.store.info();
    const phone = o.phone.length === 10 ? countryCode + o.phone : o.phone;
    const text =
      `Hello ${o.customerName}, your order #${o.id} from ${name} is now: ${statusLabel(o.status)}.\n` +
      (o.balance > 0 && o.status === 'Ready' ? `Balance to pay: ${rupees(o.balance)}.\n` : '') +
      `See the latest status any time: ${this.link()}`;
    return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
  });

  constructor() {
    if (this.router.currentNavigation()?.extras.state?.['created']) {
      this.message.set('Order created. Send the customer the tracking link.');
    }
    effect(() => {
      const id = this.id();
      if (id) this.reload(Number(id));
      else if (this.phone()) {
        this.form = { ...blank(), phone: this.shownPhone(this.phone()!), customerName: this.name() ?? '' };
        this.lookUp();
      }
    });
    this.api.whatsApp().subscribe({
      next: (w) => { this.whatsAppOn.set(w.on); this.messageStatuses.set(w.statuses); },
      error: () => {},
    });
    autoRefresh(() => this.refresh(), 20);
    // A waiting message changes sooner than that.
    const timer = setInterval(() => {
      const o = this.order();
      if (o?.messages.some((m) => m.state === 'Queued' || m.state === 'Sending')) {
        this.refresh();
      }
    }, 10_000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
    this.api.tailors().subscribe({ next: (t) => this.tailors.set(t), error: () => {} });
  }

  private problems = () => checkOrder(this.form, this.today, this.order());

  protected shown = (field: Field) => (this.touched().has(field) ? this.problems()[field] : undefined);

  protected touch(field: Field) {
    this.touched.update((t) => new Set(t).add(field));
    if (field === 'phone' && !this.id()) this.lookUp();
  }

  private lookUp() {
    this.known.set(null);
    const phone = this.form.phone;
    if (this.problems().phone) return;
    this.api.customer(phone).subscribe({
      // Ignore the answer if the number was changed in the meantime.
      next: (c) => { if (c.orders.length && phone === this.form.phone) this.known.set(c); },
      error: () => {},
    });
  }

  /** Numbers from other countries are saved without the +, so put it back. */
  private shownPhone = (phone: string) => (phone.length > 10 ? '+' + phone : phone);

  /** Ignores a typed key that can never be right, such as a letter in a phone number. */
  protected allow(e: Event, keys: RegExp) {
    const { inputType, data } = e as InputEvent;
    if (inputType === 'insertText' && data && !keys.test(data)) e.preventDefault();
  }

  protected save() {
    this.formMessage.set('');
    this.formError.set('');
    const wrong = Object.keys(this.problems()) as Field[];
    if (wrong.length) {
      this.touched.set(new Set(wrong));
      this.formError.set(wrong.length === 1 ? 'Please fix 1 box.' : `Please fix ${wrong.length} boxes.`);
      this.page.querySelector<HTMLElement>(`#${wrong[0]}`)?.focus();
      return;
    }

    const { advance, advanceMethod, ...details } = this.form;
    const body: OrderForm = {
      ...details,
      amount: toAmount(details.amount),
      expectedDelivery: details.expectedDelivery || null,
      trialDate: details.trialDate || null,
    };
    const id = this.id();
    this.busy.set(true);
    (id ? this.api.update(Number(id), { ...body, edits: this.edits })
      : this.api.create(this.numbered({ ...body, advance: toAmount(advance), advanceMethod }))).subscribe({
      next: (o) => {
        this.busy.set(false);
        if (id) {
          this.show(o);
          this.formMessage.set('Details saved.');
        } else {
          this.router.navigate(['/admin/orders', o.id], { replaceUrl: true, state: { created: true } });
        }
      },
      error: (e) => {
        this.busy.set(false);
        this.formError.set(errorText(e));
      },
    });
  }

  /** The same form gets the same number when it is sent again, so a lost connection never makes two orders. */
  private numbered(order: Omit<NewOrder, 'requestId'>): NewOrder {
    const text = JSON.stringify(order);
    if (this.sent?.text !== text) this.sent = { text, id: crypto.randomUUID() };
    return { ...order, requestId: this.sent.id };
  }

  /** The message for the present status failed, or was never sent. */
  protected canSend(o: Order) {
    if (!this.whatsAppOn() || !o.whatsAppUpdates || !this.messageStatuses().includes(o.status)) return false;
    if (o.messages.some((m) => m.state === 'Queued' || m.state === 'Sending')) return false;
    const last = o.messages.filter((m) => m.status === o.status).at(-1);
    return !last || last.state === 'Failed' || last.state === 'Skipped';
  }

  protected sendNow() {
    this.start();
    this.api.sendWhatsApp(this.order()!.id).subscribe({
      next: (o) => { this.busy.set(false); this.order.set(o); },
      error: (e) => this.fail(e),
    });
  }

  protected advance(status: Status) {
    this.newStatus.set(status);
    this.changeStatus();
  }

  protected changeStatus() {
    const o = this.order()!;
    this.start();
    this.api.setStatus([o.id], this.newStatus(), this.note()).subscribe({
      next: ({ updated, messages }) => {
        this.busy.set(false);
        this.note.set('');
        this.message.set(updated ? 'Status updated.' + (messages ? ' The WhatsApp message goes out in 1 minute.' : '') : 'The order already has this status.');
        // Refresh only the status part, so unsaved edits in the details form are kept.
        this.api.order(o.id).subscribe({ next: (x) => this.order.set(x), error: (e) => this.fail(e) });
      },
      error: (e) => this.fail(e),
    });
  }

  protected async copyLink() {
    try {
      await navigator.clipboard.writeText(this.link());
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2_500);
    } catch {
      this.message.set(`Tracking link: ${this.link()}`);
    }
  }

  /** Brings in changes made on other phones, but never touches unsaved changes in the form. */
  private refresh() {
    const before = this.order();
    if (!before || this.busy()) return;
    this.api.order(before.id).subscribe({
      next: (o) => {
        const now = this.order();
        // An answer that left before the latest change on this page is old news.
        if (this.busy() || now?.id !== o.id || Date.parse(o.updatedAt) < Date.parse(now.updatedAt)) return;
        const chosen = this.newStatus();
        if (o.edits !== this.edits && JSON.stringify(this.form) === this.filled) this.show(o);
        else this.order.set(o);
        this.newStatus.set(chosen === now.status ? o.status : chosen);
      },
      error: () => {},
    });
  }

  private reload(id: number) {
    this.api.order(id).subscribe({
      next: (o) => this.show(o),
      error: (e) => (e.status === 404 ? this.error.set('This order does not exist.') : this.fail(e)),
    });
  }

  private show(o: Order) {
    this.edits = o.edits;
    this.form = {
      customerName: o.customerName,
      phone: this.shownPhone(o.phone),
      items: o.items,
      amount: String(o.amount),
      courierName: o.courierName, courierTrackingNumber: o.courierTrackingNumber,
      expectedDelivery: o.expectedDelivery,
      trialDate: o.trialDate, assignedTo: o.assignedTo, isUrgent: o.isUrgent, privateNote: o.privateNote,
      whatsAppUpdates: o.whatsAppUpdates,
      advance: '', advanceMethod: 'Cash',
    };
    this.filled = JSON.stringify(this.form);
    this.newStatus.set(o.status);
    this.order.set(o);
  }

  private start() {
    this.busy.set(true);
    this.message.set('');
    this.error.set('');
  }

  private fail(e: Parameters<typeof errorText>[0]) {
    this.busy.set(false);
    this.error.set(errorText(e));
  }
}
