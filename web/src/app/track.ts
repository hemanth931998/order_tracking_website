import { DatePipe } from '@angular/common';
import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Observable } from 'rxjs';
import { Api, STATUS_HINTS, STEPS, TrackedOrder, errorText, statusLabel } from './api';
import { autoRefresh } from './live';
import { ShopCard } from './shop-card';

@Component({
  imports: [FormsModule, DatePipe, ShopCard],
  template: `
    <div class="customer">
      <div>
        @if (order(); as o) {
          <section class="card">
            <p class="muted">Order #{{ o.orderNumber }} for {{ o.customerName }}</p>
            <h1>{{ label(o.status) }}</h1>
            <p class="lead">{{ hints[o.status] }}</p>
            @if (o.expectedDelivery && inProgress()) {
              <p class="due">Expected ready by <strong>{{ o.expectedDelivery | date: 'd MMMM y' }}</strong></p>
            }
            @if (step() >= 0) {
              <ol class="steps">
                @for (s of steps; track s) {
                  <li [class.done]="$index <= step()" [attr.aria-current]="$index === step() ? 'step' : null">
                    {{ label(s) }}
                  </li>
                }
              </ol>
            }
            <dl>
              <dt>Items</dt><dd class="lines">{{ o.items }}</dd>
              @if (o.courierName) { <dt>Courier</dt><dd>{{ o.courierName }}</dd> }
              @if (o.courierTrackingNumber) { <dt>Courier tracking no.</dt><dd>{{ o.courierTrackingNumber }}</dd> }
            </dl>
            <h2>Updates</h2>
            <p class="muted">This page updates by itself. Last checked {{ checked() | date: 'h:mm a' }}.</p>
            <ul class="history">
              @for (h of newestFirst(); track $index) {
                <li>
                  <strong>{{ label(h.status) }}</strong>
                  <span class="muted">{{ h.changedAt | date: 'd MMM y, h:mm a' }}</span>
                  @if (h.note) { <p>{{ h.note }}</p> }
                </li>
              }
            </ul>
          </section>
          <button class="link" (click)="order.set(null)">Track another order</button>
        } @else if (loading()) {
          <p class="card muted" role="status">Loading your order…</p>
        } @else {
          <form class="card" (ngSubmit)="search()">
            <h1>Track your order</h1>
            <p class="lead">See if your garment is being stitched or is ready to collect.</p>
            <label>Order number
              <input name="number" inputmode="numeric" placeholder="10001" required [(ngModel)]="number" />
            </label>
            <label>Phone number used for the order
              <input name="phone" type="tel" autocomplete="tel" required [(ngModel)]="phone" />
            </label>
            @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
            <button class="primary wide">Show status</button>
          </form>
        }
      </div>
      <app-shop-card />
    </div>
  `,
})
export class Track {
  /** Filled from the address when the customer opens the link we sent: /t/<token> */
  readonly token = input<string>();

  private api = inject(Api);
  protected steps = STEPS;
  protected label = statusLabel;
  protected hints = STATUS_HINTS;

  protected number = signal('');
  protected phone = signal('');
  protected order = signal<TrackedOrder | null>(null);
  protected loading = signal(false);
  protected checked = signal(new Date());
  private ask?: () => Observable<TrackedOrder>;
  protected error = signal('');

  protected step = computed(() => STEPS.indexOf(this.order()!.status));
  protected inProgress = computed(() => !['Ready', 'Collected', 'Delivered', 'Cancelled'].includes(this.order()!.status));
  protected newestFirst = computed(() => [...this.order()!.history].reverse());

  constructor() {
    effect(() => {
      const token = this.token();
      if (token) this.show(() => this.api.trackByLink(token));
    });
    autoRefresh(() => this.refresh(), 60);
  }

  protected search() {
    const number = Number(this.number().replace(/\D/g, ''));
    if (!number || number > 2147483647 || this.phone().replace(/\D/g, '').length < 10) {
      this.error.set('Enter your order number and your full phone number.');
      return;
    }
    const phone = this.phone();
    this.show(() => this.api.track(number, phone));
  }

  private refresh() {
    const before = this.order();
    if (!before || !this.ask) return;
    this.ask().subscribe({
      next: (o) => {
        if (this.order()?.orderNumber !== o.orderNumber) return;
        this.order.set(o);
        this.checked.set(new Date());
      },
      error: () => {},
    });
  }

  private show(ask: () => Observable<TrackedOrder>) {
    this.ask = ask;
    this.loading.set(true);
    this.error.set('');
    ask().subscribe({
      next: (o) => { this.order.set(o); this.checked.set(new Date()); this.loading.set(false); },
      error: (e) => { this.error.set(errorText(e)); this.loading.set(false); },
    });
  }
}
