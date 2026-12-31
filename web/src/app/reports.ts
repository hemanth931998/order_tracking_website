import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { Api, Report, errorText, statusLabel } from './api';
import { today } from './dates';
import { RupeesPipe, methodLabel } from './money';

type Period = 'day' | 'month';

@Component({
  imports: [FormsModule, RouterLink, DatePipe, RupeesPipe],
  template: `
    <div class="row between">
      <h1>Reports</h1>
      <div class="row">
        <a class="button" routerLink="/admin/whatsapp">WhatsApp messages</a>
        <a class="button" [href]="exportUrl" download>Download all orders (Excel CSV)</a>
      </div>
    </div>

    <div class="row">
      <div class="tabs" role="group" aria-label="Period">
        <button [class.on]="period() === 'day'" [attr.aria-pressed]="period() === 'day'" (click)="period.set('day'); load()">Day</button>
        <button [class.on]="period() === 'month'" [attr.aria-pressed]="period() === 'month'" (click)="period.set('month'); load()">Month</button>
      </div>
      @if (period() === 'day') {
        <input class="when" type="date" aria-label="Day" name="day" [ngModel]="day()" (ngModelChange)="day.set($event); load()" />
      } @else {
        <input class="when" type="month" aria-label="Month" name="month" [ngModel]="month()" (ngModelChange)="month.set($event); load()" />
      }
    </div>
    @if (error()) { <p class="error" role="alert">{{ error() }}</p> }

    @if (report(); as r) {
      <div class="columns">
        <section class="card">
          <h2>Money received</h2>
          <p class="big">{{ received() | rupees }}</p>
          <dl class="lines-list">
            @for (m of r.received; track m.method) { <div><dt>{{ method(m.method) }}</dt><dd>{{ m.amount | rupees }}</dd></div> }
          </dl>
          <h2>New orders</h2>
          <p>{{ r.orders }} {{ r.orders === 1 ? 'order' : 'orders' }}, worth {{ r.orderValue | rupees }}</p>
        </section>

        <section class="card">
          <h2>Work with each tailor now</h2>
          <dl class="lines-list">
            @for (t of r.tailors; track t.name) {
              <div>
                <dt>{{ t.name || 'Not given to a tailor' }}</dt>
                <dd>{{ t.orders }} to finish@if (t.late) {, <span class="due-late">{{ t.late }} late</span>}</dd>
              </div>
            } @empty { <p class="muted">No unfinished orders.</p> }
          </dl>
        </section>
      </div>

      <section class="card gap">
        <h2>Still to be paid</h2>
        <p>{{ r.stillToPay | rupees }} on all orders. These orders are finished but not fully paid:</p>
        <ul class="rows flat">
          @for (o of r.unpaid; track o.id) {
            <li>
              <a [routerLink]="['/admin/orders', o.id]">
                <span><strong>#{{ o.id }} {{ o.customerName }}</strong><span class="sub">{{ o.phone }}</span></span>
                <span class="end"><strong class="owed">{{ o.balance | rupees }}</strong>
                  <span class="sub">{{ label(o.status) }}, ordered {{ o.createdAt | date: 'd MMM' }}</span></span>
              </a>
            </li>
          } @empty { <li class="muted">Every finished order is paid.</li> }
        </ul>
      </section>
    }
  `,
})
export class Reports {
  private api = inject(Api);
  private loading?: Subscription;
  protected label = statusLabel;
  protected method = methodLabel;
  protected period = signal<Period>('day');
  protected day = signal(today());
  protected month = signal(today().slice(0, 7));
  protected report = signal<Report | null>(null);
  protected error = signal('');
  protected received = computed(() => this.report()!.received.reduce((sum, m) => sum + m.amount, 0));
  protected exportUrl = `/api/orders/export?offset=${-new Date().getTimezoneOffset()}`;

  constructor() { this.load(); }

  protected load() {
    const byDay = this.period() === 'day';
    const text = byDay ? this.day() : this.month();
    if (!text) return; // the date box was cleared
    const [y, m, d = 1] = text.split('-').map(Number);
    const from = new Date(y, m - 1, d);
    const to = byDay ? new Date(y, m - 1, d + 1) : new Date(y, m, 1);
    this.error.set('');
    this.loading?.unsubscribe();
    this.loading = this.api.report(from, to).subscribe({
      next: (r) => this.report.set(r),
      error: (e) => this.error.set(errorText(e)),
    });
  }
}
