import { DatePipe } from '@angular/common';
import { Component, Injectable, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import {
  Api, CLOSED, NEXT_STEP, OPEN, Order, OrderPage, OrderQuery, STATUSES, Sort, Status, Summary, UNFINISHED, Work, errorText, statusLabel,
} from './api';
import { ageText, dueInfo, today } from './dates';
import { autoRefresh } from './live';
import { RupeesPipe } from './money';

class ListState {
  readonly work = signal<Work | ''>('');
  readonly status = signal<Status | ''>('');
  readonly search = signal('');
  readonly tailor = signal('');
  readonly page = signal(1);
  readonly sort;
  constructor(sort: Sort) { this.sort = signal<Sort>(sort); }
}

/** Remembers the chosen lists, so they are still there after opening an order and coming back. */
@Injectable({ providedIn: 'root' })
class OrderLists {
  readonly open = new ListState('Due');
  readonly closed = new ListState('Newest');
}

/** The dashboard with open orders, and the same list for closed orders. */
@Component({
  imports: [FormsModule, RouterLink, DatePipe, RupeesPipe],
  template: `
    <div class="row between head">
      <div class="row">
        <h1>{{ closed() ? 'Closed orders' : 'Open orders' }}</h1>
        <div class="switch" role="group" aria-label="Which orders">
          <a routerLink="/admin" (click)="fresh(false)" [class.on]="!closed()" [attr.aria-current]="closed() ? null : 'page'">Open <b>{{ total(open) }}</b></a>
          <a routerLink="/admin/closed" (click)="fresh(true)" [class.on]="closed()" [attr.aria-current]="closed() ? 'page' : null">Closed <b>{{ total(closedStatuses) }}</b></a>
        </div>
      </div>
      <a class="button primary" routerLink="/admin/orders/new">New order</a>
    </div>

    @if (closed()) {
      <div class="tabs" role="group" aria-label="Closed orders by status">
        <button [class.on]="!f().status()" [attr.aria-pressed]="!f().status()" (click)="show('', '')">All closed</button>
        @for (s of closedStatuses; track s) {
          <button [class.on]="f().status() === s" [attr.aria-pressed]="f().status() === s" (click)="show('', s)">
            {{ label(s) }} <b>{{ counts()[s] ?? 0 }}</b>
          </button>
        }
      </div>
    } @else {
      <div class="stages" role="group" aria-label="Open orders by stage">
        @for (s of open; track s) {
          <button [class.on]="f().status() === s" [class.empty]="!counts()[s]" [attr.data-status]="s"
            [attr.aria-pressed]="f().status() === s" (click)="show('', f().status() === s ? '' : s)">
            <b>{{ counts()[s] ?? 0 }}</b><span>{{ label(s) }}</span>
          </button>
        }
      </div>
      <div class="tabs" role="group" aria-label="Open orders by ready date">
        <button [class.on]="!f().work() && !f().status()" [attr.aria-pressed]="!f().work() && !f().status()" (click)="show('', '')">All open</button>
        @for (w of dueTabs; track w.key) {
          <button [class.on]="f().work() === w.key" [attr.aria-pressed]="f().work() === w.key"
            [class.alert]="w.key === 'Late' && work()?.Late" (click)="show(w.key, '')">
            {{ w.label }} <b>{{ work()?.[w.key] ?? 0 }}</b>
          </button>
        }
      </div>
    }

    <div class="row tools">
      <form class="row grow" (ngSubmit)="load(1)">
        <input class="grow" name="search" type="search" [attr.aria-label]="'Search ' + (closed() ? 'closed' : 'open') + ' orders'"
          placeholder="Order number, phone or name" [(ngModel)]="f().search" />
        <button>Search</button>
      </form>
      @if (tailors().length) {
        <label class="sort">Tailor
          <select name="tailor" [ngModel]="f().tailor()" (ngModelChange)="f().tailor.set($event); load(1)">
            <option value="">All</option>
            @for (t of tailors(); track t) { <option [value]="t">{{ t }}</option> }
          </select>
        </label>
      }
      <label class="sort">Sort by
        <select name="sort" [ngModel]="f().sort()" (ngModelChange)="f().sort.set($event); load(1)">
          @if (!closed()) { <option value="Due">Due date</option> }
          <option value="Oldest">Oldest order</option>
          <option value="Newest">Newest order</option>
        </select>
      </label>
    </div>

    @if (elsewhere(); as n) {
      <p class="due">{{ n }} more {{ n === 1 ? 'match' : 'matches' }} in {{ closed() ? 'open' : 'closed' }} orders.
        <a [routerLink]="closed() ? '/admin' : '/admin/closed'" (click)="searchOther()">Show</a></p>
    }
    @if (selected().size) {
      <form class="card row bulk" (ngSubmit)="applyStatus()">
        <strong>{{ selected().size }} selected</strong>
        <select name="new" aria-label="New status" [(ngModel)]="newStatus">
          @for (s of statuses; track s) { <option [value]="s">{{ label(s) }}</option> }
        </select>
        <input class="grow" name="note" maxlength="300" aria-label="Note for the customers"
          placeholder="Note for the customers (optional)" [(ngModel)]="note" />
        <button class="primary" [disabled]="busy()">Update status</button>
      </form>
    }
    <div role="status">
      @if (message()) {
        <p class="notice">{{ message() }}
          @if (undo(); as u) { <button class="small" [disabled]="busy()" (click)="move(u.id, u.status, null)">Undo</button> }
        </p>
      }
    </div>
    @if (error()) { <p class="error" role="alert">{{ error() }}</p> }

    @if (data(); as d) {
      @if (d.items.length) {
        <table class="orders">
          <thead>
            <tr>
              <th><input type="checkbox" aria-label="Select all on this page" [checked]="allSelected()" (change)="toggleAll()" />
                <span class="small-only">Select all</span></th>
              <th>Customer</th><th>Work</th><th>{{ closed() ? 'Ordered' : 'Ready by' }}</th><th>Status</th><th>To pay</th>
              @if (!closed()) { <th>Next step</th> }
            </tr>
          </thead>
          <tbody>
            @for (o of d.items; track o.id) {
              <tr [class.is-late]="due(o)?.level === 'late'">
                <td class="pick"><input type="checkbox" [attr.aria-label]="'Select order ' + o.id"
                  [checked]="selected().has(o.id)" (change)="toggle(o.id)" /></td>
                <td class="who"><a [routerLink]="['/admin/orders', o.id]"><strong>{{ o.customerName }}</strong></a>
                  <span class="sub">#{{ o.id }}, {{ o.phone }}</span></td>
                <td class="what"><span class="clip">{{ o.items }}</span>
                  <span class="sub">{{ o.assignedTo ? o.assignedTo + ', ordered' : 'Ordered' }} {{ age(o).toLowerCase() }}</span></td>
                <td class="when-due">
                  @if (closed()) { {{ o.createdAt | date: 'd MMM y' }} }
                  @else if (due(o); as d) {
                    <strong class="due-{{ d.level }}">{{ d.text }}</strong> <span class="sub">{{ o.expectedDelivery | date: 'd MMM' }}</span>
                  } @else if (o.expectedDelivery) { {{ o.expectedDelivery | date: 'd MMM' }} }
                  @else { <span class="muted">No date</span> }
                </td>
                <td class="state"><span class="badge" [attr.data-status]="o.status">{{ label(o.status) }}</span>
                  @if (o.isUrgent && unfinished(o)) { <span class="urgent">Urgent</span> }</td>
                <td class="pay-left">
                  @if (o.status !== 'Cancelled' && o.balance > 0) { <span class="owed">{{ o.balance | rupees }}<span class="small-only"> to pay</span></span> }
                  @else { <span class="muted">{{ o.status === 'Cancelled' ? 'None' : 'Paid' }}</span> }
                </td>
                @if (!closed()) {
                  <td class="next">
                    @if (o.status === 'Ready' && o.balance > 0) {
                      <a class="button step" [routerLink]="['/admin/orders', o.id]">Take payment</a>
                    } @else if (next[o.status]; as n) {
                      <button class="step" [disabled]="busy()" [attr.aria-label]="n.action + ', order ' + o.id"
                        (click)="move(o.id, n.status, o.status)">{{ n.action }}</button>
                    }
                  </td>
                }
              </tr>
            }
          </tbody>
        </table>
        <div class="row between">
          <span class="muted">{{ d.total }} {{ d.total === 1 ? 'order' : 'orders' }}@if (pages() > 1) {, page {{ d.page }} of {{ pages() }}}. Updated {{ updated() | date: 'h:mm a' }}</span>
          @if (pages() > 1) {
            <div class="row">
              <button [disabled]="d.page <= 1" (click)="load(d.page - 1)">Previous</button>
              <button [disabled]="d.page >= pages()" (click)="load(d.page + 1)">Next</button>
            </div>
          }
        </div>
      } @else {
        <p class="card muted">{{ f().search() || f().tailor() ? 'No orders found.' : closed() ? 'No closed orders yet.' : 'No open orders here.' }}</p>
      }
    }
  `,
})
export class Orders {
  /** Set by the /admin/closed page. */
  readonly closed = input(false);

  private api = inject(Api);
  private lists = inject(OrderLists);
  private loading?: Subscription;
  /** What the list on the screen shows. The search box may already have other text. */
  private query?: OrderQuery;
  protected f = computed(() => (this.closed() ? this.lists.closed : this.lists.open));

  protected statuses = STATUSES;
  protected open = OPEN;
  protected closedStatuses = CLOSED;
  protected next = NEXT_STEP;
  protected label = statusLabel;
  protected dueTabs: { key: Work; label: string }[] = [
    { key: 'Late', label: 'Late' },
    { key: 'Today', label: 'Due today' },
    { key: 'Week', label: 'Next 7 days' },
    { key: 'NoDate', label: 'No date' },
  ];
  protected tailors = signal<string[]>([]);
  protected work = signal<Summary['work'] | null>(null);
  protected counts = signal<Partial<Record<Status, number>>>({});
  protected data = signal<OrderPage | null>(null);
  protected updated = signal(new Date());
  /** How many orders the same search finds in the other list. */
  protected elsewhere = computed(() => this.data()?.elsewhere ?? 0);
  protected selected = signal<ReadonlySet<number>>(new Set());
  protected newStatus = signal<Status>('Stitching');
  protected note = signal('');
  protected message = signal('');
  protected undo = signal<{ id: number; status: Status } | null>(null);
  protected error = signal('');
  protected busy = signal(false);

  protected total = (statuses: Status[]) => statuses.reduce((sum, s) => sum + (this.counts()[s] ?? 0), 0);
  protected pages = computed(() => Math.max(1, Math.ceil(this.data()!.total / this.data()!.pageSize)));
  protected allSelected = computed(() => this.data()!.items.every((o) => this.selected().has(o.id)));

  constructor() {
    effect(() => {
      const f = this.f();
      untracked(() => { this.data.set(null); this.load(f.page()); });
    });
    autoRefresh(() => this.refresh(), 20);
    this.api.tailors().subscribe({ next: (t) => this.tailors.set(t), error: () => {} });
  }

  protected show(work: Work | '', status: Status | '') {
    this.f().work.set(work);
    this.f().status.set(status);
    this.f().search.set('');
    this.load(1);
  }

  /** The Open and Closed buttons always show the whole list, without an old search. */
  protected fresh(closed: boolean) {
    const list = closed ? this.lists.closed : this.lists.open;
    if (list.search()) { list.search.set(''); list.page.set(1); }
    if (closed === this.closed()) this.load(list.page());
  }

  /** Opens the other list with the same search. The link changes the page. */
  protected searchOther() {
    const other = this.closed() ? this.lists.open : this.lists.closed;
    other.search.set(this.f().search());
    other.work.set('');
    other.status.set('');
    other.tailor.set('');
    other.page.set(1);
  }

  protected load(page: number) {
    const f = this.f();
    // A search looks through the whole list, not only the chosen stage.
    if (f.search().trim()) { f.work.set(''); f.status.set(''); }
    // The selection never includes orders that are not on the screen.
    this.selected.set(new Set());
    f.page.set(page);
    this.message.set('');
    this.undo.set(null);
    this.error.set('');
    this.loading?.unsubscribe();
    this.query = {
      group: this.closed() ? 'Closed' : 'Open', status: f.status(), work: f.work(),
      search: f.search(), tailor: f.tailor(), sort: f.sort(), page,
    };
    this.loading = this.api.orders(this.query).subscribe({
      next: (d) => {
        // The last order on this page may have just moved to another list.
        if (!d.items.length && page > 1) this.load(page - 1);
        else this.showPage(d);
      },
      error: (e) => this.error.set(errorText(e)),
    });
    this.count();
  }

  private showPage(d: OrderPage) {
    this.data.set(d);
    this.updated.set(new Date());
  }

  /** Brings in changes made on other phones. Leaves the choices and messages on the screen alone. */
  private refresh() {
    if (!this.query || this.busy() || this.selected().size || (this.loading && !this.loading.closed)) return;
    this.loading = this.api.orders(this.query).subscribe({
      next: (d) => {
        if (this.selected().size) return;
        if (!d.items.length && d.page > 1) return this.load(d.page - 1);
        if (!this.data()) this.error.set('');
        this.showPage(d);
      },
      error: () => {}, // the next try is soon, and the time under the list shows how old it is
    });
    this.count();
  }

  private count() {
    this.api.summary().subscribe({
      next: ({ statuses, work }) => {
        this.counts.set(Object.fromEntries(statuses.map((r) => [r.status, r.count])));
        this.work.set(work);
      },
      error: () => {},
    });
  }

  protected unfinished = (o: Order) => UNFINISHED.includes(o.status);
  protected due = (o: Order) =>
    o.expectedDelivery && this.unfinished(o) ? dueInfo(o.expectedDelivery, today()) : null;
  protected age = (o: Order) => ageText(o.createdAt, today());

  protected toggle(id: number) {
    const next = new Set(this.selected());
    if (!next.delete(id)) next.add(id);
    this.selected.set(next);
  }

  protected toggleAll() {
    this.selected.set(this.allSelected() ? new Set() : new Set(this.data()!.items.map((o) => o.id)));
  }

  /** One order, one step. `before` is where Undo puts it back. */
  protected move(id: number, status: Status, before: Status | null) {
    this.change([id], status, '', `Order #${id} is now: ${statusLabel(status)}.`, before && { id, status: before });
  }

  protected applyStatus() {
    this.change([...this.selected()], this.newStatus(), this.note(), '', null);
  }

  private change(ids: number[], status: Status, note: string, text: string, undo: { id: number; status: Status } | null) {
    this.busy.set(true);
    this.api.setStatus(ids, status, note).subscribe({
      next: ({ updated, messages }) => {
        this.busy.set(false);
        this.note.set('');
        this.load(this.f().page());
        this.message.set((text || `${updated} order(s) changed to ${statusLabel(status)}.`)
          + (messages ? ` ${messages} WhatsApp message(s) will be sent in 1 minute.` : ''));
        this.undo.set(undo);
      },
      error: (e) => { this.busy.set(false); this.error.set(errorText(e)); },
    });
  }
}
