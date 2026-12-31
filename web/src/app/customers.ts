import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { Api, CustomerPage, errorText } from './api';
import { RupeesPipe } from './money';

@Component({
  imports: [FormsModule, RouterLink, DatePipe, RupeesPipe],
  template: `
    <h1>Customers</h1>
    <p class="lead">Everyone who has ordered. Open a customer for measurements and past orders.</p>
    <form class="row" (ngSubmit)="load(1)">
      <input class="grow" name="search" type="search" aria-label="Search customers" placeholder="Search by name or phone"
        [(ngModel)]="search" />
      <button>Search</button>
    </form>
    @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
    @if (data(); as d) {
      @if (d.items.length) {
        <ul class="rows">
          @for (c of d.items; track c.phone) {
            <li>
              <a [routerLink]="['/admin/customers', c.phone]">
                <span><strong>{{ c.names.join(', ') }}</strong><span class="sub">{{ c.phone }}</span></span>
                <span class="end">
                  @if (c.balance > 0) { <strong class="owed">{{ c.balance | rupees }} to pay</strong> }
                  <span class="sub">{{ c.orders }} {{ c.orders === 1 ? 'order' : 'orders' }}, last {{ c.lastOrder | date: 'd MMM y' }}</span>
                </span>
              </a>
            </li>
          }
        </ul>
        @if (pages() > 1) {
          <div class="row between">
            <span class="muted">Page {{ d.page }} of {{ pages() }}</span>
            <div class="row">
              <button [disabled]="d.page <= 1" (click)="load(d.page - 1)">Previous</button>
              <button [disabled]="d.page >= pages()" (click)="load(d.page + 1)">Next</button>
            </div>
          </div>
        }
      } @else { <p class="card muted">No customers found.</p> }
    }
  `,
})
export class Customers {
  private api = inject(Api);
  private loading?: Subscription;
  protected search = signal('');
  protected data = signal<CustomerPage | null>(null);
  protected error = signal('');
  protected pages = computed(() => Math.max(1, Math.ceil(this.data()!.total / this.data()!.pageSize)));

  constructor() { this.load(1); }

  protected load(page: number) {
    this.error.set('');
    this.loading?.unsubscribe();
    this.loading = this.api.customers(this.search(), page).subscribe({
      next: (d) => this.data.set(d),
      error: (e) => this.error.set(errorText(e)),
    });
  }
}
