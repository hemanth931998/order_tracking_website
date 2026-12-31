import { DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Api, WhatsAppInfo, errorText, statusLabel } from './api';
import { StoreInfo } from './store';

@Component({
  imports: [RouterLink, DatePipe],
  template: `
    <p><a routerLink="/admin/reports">← Reports</a></p>
    <h1>WhatsApp messages</h1>
    @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
    @if (info(); as i) {
      <div class="columns">
        <section class="card">
          <h2>Automatic messages are {{ i.on ? 'on' : 'off' }}</h2>
          @if (i.missing.length) {
            <p>They can be switched on after these keys from Meta are added in Azure:</p>
            <ul>@for (m of i.missing; track m) { <li>{{ m }}</li> }</ul>
            <p class="muted">The "Send on WhatsApp" button on each order works without them.</p>
          } @else {
            <p>{{ i.on ? 'Messages waiting to go out are dropped if you switch them off.' : 'Meta charges for each message after you switch them on.' }}</p>
            <button [class.primary]="!i.on" [disabled]="busy()" (click)="turn(!i.on)">
              {{ i.on ? 'Switch off' : 'Switch on' }}
            </button>
          }
          <h2>When a message is sent</h2>
          <p>One minute after an order changes to <strong>{{ names(i) }}</strong>, if the customer agreed to WhatsApp
            updates. Correct a wrong status within that minute and nothing is sent.</p>
        </section>

        <section class="card">
          <h2>What the customer gets</h2>
          <p class="due">Hello Lakshmi, your order 10001 at {{ store.info().name }} is ready for pickup.
            Balance to pay: ₹700. Please collect it during shop hours.</p>
          <p class="muted">With a "Track order" button. The real wording is the template that Meta approved.</p>
          <h2>Last 30 days</h2>
          <p>{{ i.sent }} sent, {{ i.failed.length }}{{ i.failed.length === 50 ? ' or more' : '' }} failed</p>
          <ul class="history">
            @for (m of i.failed; track m.id) {
              <li><a [routerLink]="['/admin/orders', m.orderId]">#{{ m.orderId }} {{ m.customerName }}</a>
                <span class="muted">{{ m.updatedAt | date: 'd MMM, h:mm a' }}</span><p>{{ m.problem }}</p></li>
            }
          </ul>
        </section>
      </div>
    }
  `,
})
export class WhatsAppPage {
  private api = inject(Api);
  protected store = inject(StoreInfo);
  protected info = signal<WhatsAppInfo | null>(null);
  protected error = signal('');
  protected busy = signal(false);
  protected names = (i: WhatsAppInfo) => i.statuses.map(statusLabel).join(' or ');

  constructor() { this.load(); }

  private load() {
    this.api.whatsApp().subscribe({
      next: (i) => { this.busy.set(false); this.info.set(i); },
      error: (e) => { this.busy.set(false); this.error.set(errorText(e)); },
    });
  }

  protected turn(on: boolean) {
    this.busy.set(true);
    this.error.set('');
    this.api.setWhatsApp(on).subscribe({
      next: () => this.load(),
      error: (e) => { this.busy.set(false); this.error.set(errorText(e)); },
    });
  }
}
