import { DatePipe } from '@angular/common';
import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { forkJoin, of, switchMap } from 'rxjs';
import { Api, Measurement, Order, errorText } from './api';
import { garmentLabel, orderedValues } from './measurements';
import { RupeesPipe } from './money';
import { StoreInfo } from './store';

/** Two papers to print: a receipt for the customer and a work slip for the tailor. */
@Component({
  imports: [DatePipe, RouterLink, RupeesPipe],
  template: `
    <div class="row between no-print">
      <a [routerLink]="['/admin/orders', id()]">← Order #{{ id() }}</a>
      <div class="row">
        <button (click)="print('receipt')">Print receipt</button>
        <button (click)="print('tailor')">Print tailor slip</button>
        <button class="primary" (click)="print('both')">Print both</button>
      </div>
    </div>
    @if (error()) { <p class="error" role="alert">{{ error() }}</p> }

    @if (order(); as o) {
      <div class="slips" [attr.data-print]="what()">
        <section class="slip receipt">
          <h1>{{ store.info().name }}</h1>
          <p>{{ store.info().address }}<br />{{ store.info().phone }}</p>
          <h2>Receipt, order #{{ o.id }}</h2>
          <dl class="lines-list">
            <div><dt>Customer</dt><dd>{{ o.customerName }}, {{ o.phone }}</dd></div>
            <div><dt>Ordered</dt><dd>{{ o.createdAt | date: 'd MMM y' }}</dd></div>
            @if (o.trialDate) { <div><dt>Trial</dt><dd>{{ o.trialDate | date: 'd MMM y' }}</dd></div> }
            @if (o.expectedDelivery) { <div><dt>Ready by</dt><dd>{{ o.expectedDelivery | date: 'd MMM y' }}</dd></div> }
          </dl>
          <p class="lines">{{ o.items }}</p>
          <dl class="lines-list">
            <div><dt>Amount</dt><dd>{{ o.amount | rupees }}</dd></div>
            <div><dt>Paid</dt><dd>{{ o.paid | rupees }}</dd></div>
            <div class="strong"><dt>Balance</dt><dd>{{ o.balance | rupees }}</dd></div>
          </dl>
          <p>Track your order at {{ site }} with your order number and phone number.</p>
          <p>{{ store.info().hours }}</p>
        </section>

        <section class="slip tailor">
          <h1>#{{ o.id }} @if (o.isUrgent) { <span class="urgent">Urgent</span> }</h1>
          <dl class="lines-list">
            <div><dt>Customer</dt><dd>{{ o.customerName }}</dd></div>
            <div><dt>Tailor</dt><dd>{{ o.assignedTo || 'Not chosen' }}</dd></div>
            @if (o.trialDate) { <div><dt>Trial</dt><dd>{{ o.trialDate | date: 'EEE, d MMM y' }}</dd></div> }
            <div class="strong"><dt>Ready by</dt><dd>{{ o.expectedDelivery ? (o.expectedDelivery | date: 'EEE, d MMM y') : 'No date' }}</dd></div>
          </dl>
          <h2>Items</h2>
          <p class="lines">{{ o.items }}</p>
          @if (o.privateNote) { <h2>Note</h2><p class="lines">{{ o.privateNote }}</p> }
          @for (m of measurements(); track m.id) {
            <h2>{{ garment(m.garment) }} (inches)</h2>
            <dl class="sizes">
              @for (v of ordered(m); track v[0]) { <div><dt>{{ v[0] }}</dt><dd>{{ v[1] }}</dd></div> }
            </dl>
            @if (m.note) { <p>{{ m.note }}</p> }
          } @empty { <p>No measurements saved for {{ o.customerName }}.</p> }
        </section>
      </div>
    }
  `,
})
export class Slip {
  readonly id = input.required<string>();

  private api = inject(Api);
  protected store = inject(StoreInfo);
  protected garment = garmentLabel;
  protected site = location.host;
  protected order = signal<Order | null>(null);
  protected error = signal('');
  protected what = signal<'both' | 'receipt' | 'tailor'>('both');
  private all = signal<Measurement[]>([]);
  /** Only this person's. Others in the family may use the same phone number. */
  protected measurements = computed(() => {
    const name = this.order()!.customerName.toLowerCase();
    return this.all().filter((m) => m.personName.toLowerCase() === name);
  });

  constructor() {
    effect(() => {
      this.api.order(Number(this.id()))
        .pipe(switchMap((o) => forkJoin([of(o), this.api.customer(o.phone)])))
        .subscribe({
          next: ([o, c]) => { this.all.set(c.measurements); this.order.set(o); },
          error: (e) => this.error.set(e.status === 404 ? 'This order does not exist.' : errorText(e)),
        });
    });
  }

  protected ordered = orderedValues;

  protected print(what: 'both' | 'receipt' | 'tailor') {
    this.what.set(what);
    setTimeout(() => window.print());
  }
}
