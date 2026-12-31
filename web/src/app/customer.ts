import { DatePipe } from '@angular/common';
import { Component, ElementRef, computed, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Api, Customer, Garment, Measurement, errorText, statusLabel } from './api';
import { GARMENTS, MEASURES, garmentLabel, orderedValues } from './measurements';
import { RupeesPipe } from './money';

@Component({
  imports: [FormsModule, RouterLink, DatePipe, RupeesPipe],
  template: `
    <p><a routerLink="/admin/customers">← All customers</a></p>
    @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
    @if (customer(); as c) {
      <div class="row between">
        <div>
          <h1>{{ c.names.join(', ') || 'Customer' }}</h1>
          <p>
            <a [href]="'tel:' + (c.phone.length > 10 ? '+' : '') + c.phone">{{ c.phone }}</a>
            @if (c.balance > 0) { <strong class="owed">, {{ c.balance | rupees }} to pay</strong> }
          </p>
        </div>
        <a class="button primary" routerLink="/admin/orders/new" [queryParams]="{ phone: c.phone, name: c.names[0] }">New order</a>
      </div>

      <div class="columns">
        <section class="card" id="measurements">
          <h2>Measurements <span class="muted">(inches)</span></h2>
          @for (m of c.measurements; track m.id) {
            <div class="measure">
              <div class="row between">
                <strong>{{ m.personName }}, {{ garment(m.garment) }}</strong>
                <span class="row">
                  <button class="small" (click)="edit(m)">Edit</button>
                  @if (removing() === m.id) {
                    <button class="small danger" (click)="remove(m)">Yes, delete</button>
                    <button class="small" (click)="removing.set(0)">Keep</button>
                  } @else { <button class="small" (click)="removing.set(m.id)">Delete</button> }
                </span>
              </div>
              <dl class="sizes">
                @for (v of ordered(m); track v[0]) { <div><dt>{{ v[0] }}</dt><dd>{{ v[1] }}</dd></div> }
              </dl>
              @if (m.note) { <p>{{ m.note }}</p> }
              <p class="muted">Updated {{ m.updatedAt | date: 'd MMM y' }}</p>
            </div>
          } @empty { <p class="muted">No measurements saved yet.</p> }

          @if (editing()) {
            <form (ngSubmit)="save()" autocomplete="off">
              <h2>{{ garment(newGarment()) }} for {{ person() || '…' }}</h2>
              <div class="fields">
                <div class="field">
                  <label for="person">Whose measurements</label>
                  <input id="person" name="person" maxlength="100" list="people" [ngModel]="person()"
                    (ngModelChange)="person.set($event)" (change)="fill()" />
                  <datalist id="people">@for (n of c.names; track n) { <option [value]="n"></option> }</datalist>
                </div>
                <div class="field">
                  <label for="garment">Garment</label>
                  <select id="garment" name="garment" [ngModel]="newGarment()" (ngModelChange)="newGarment.set($event); fill()">
                    @for (g of garments; track g.key) { <option [value]="g.key">{{ g.label }}</option> }
                  </select>
                </div>
              </div>
              <div class="fields small-fields">
                @for (name of boxes(); track name) {
                  <div class="field">
                    <label [for]="'m-' + $index">{{ name }}</label>
                    <input [id]="'m-' + $index" [name]="'m-' + name" inputmode="decimal" maxlength="6"
                      [attr.aria-invalid]="tried() && bad(name) ? true : null" [(ngModel)]="values[name]" />
                  </div>
                }
              </div>
              <div class="field">
                <label for="mnote">Note (optional)</label>
                <input id="mnote" name="mnote" maxlength="500" placeholder="Likes a loose fit, hooks at the back" [(ngModel)]="note" />
              </div>
              @if (formError()) { <p class="error" role="alert">{{ formError() }}</p> }
              <div class="row actions">
                <button class="primary" [disabled]="busy()">Save measurements</button>
                <button type="button" (click)="editing.set(false)">Cancel</button>
              </div>
            </form>
          } @else {
            @if (message()) { <p role="status">{{ message() }}</p> }
            <button class="primary" (click)="add()">Add measurements</button>
          }
        </section>

        <section class="card">
          <h2>Orders</h2>
          <ul class="rows flat">
            @for (o of c.orders; track o.id) {
              <li>
                <a [routerLink]="['/admin/orders', o.id]">
                  <span><strong>#{{ o.id }} {{ o.customerName }}</strong><span class="sub">{{ o.items }}</span></span>
                  <span class="end">
                    <span class="badge" [attr.data-status]="o.status">{{ label(o.status) }}</span>
                    <span class="sub">{{ o.createdAt | date: 'd MMM y' }}</span>
                    @if (o.balance > 0 && o.status !== 'Cancelled') { <strong class="owed">{{ o.balance | rupees }} to pay</strong> }
                  </span>
                </a>
              </li>
            } @empty { <li class="muted">No orders with this number.</li> }
          </ul>
        </section>
      </div>
    }
  `,
})
export class CustomerView {
  readonly phone = input.required<string>();

  private api = inject(Api);
  private page: HTMLElement = inject(ElementRef).nativeElement;
  protected garments = GARMENTS;
  protected garment = garmentLabel;
  protected label = statusLabel;

  protected customer = signal<Customer | null>(null);
  protected error = signal('');
  protected formError = signal('');
  protected message = signal('');
  protected busy = signal(false);
  protected editing = signal(false);
  protected tried = signal(false);
  protected removing = signal(0);
  protected person = signal('');
  protected newGarment = signal<Garment>('Blouse');
  protected note = signal('');
  protected values: Record<string, string> = {};

  /** The usual boxes, plus any saved ones that are no longer in the list. */
  protected boxes = computed(() => {
    const usual = MEASURES[this.newGarment()];
    const saved = Object.keys(this.saved()?.values ?? {});
    return [...usual, ...saved.filter((k) => !usual.includes(k))];
  });
  private saved = computed(() => {
    const person = this.person().trim().toLowerCase();
    return this.customer()?.measurements.find(
      (m) => m.garment === this.newGarment() && m.personName.toLowerCase() === person);
  });

  constructor() {
    effect(() => this.load(this.phone()));
  }

  private load(phone: string) {
    this.api.customer(phone).subscribe({
      next: (c) => this.customer.set(c),
      error: (e) => this.error.set(e.status === 404 ? 'This phone number is not valid.' : errorText(e)),
    });
  }

  protected ordered = orderedValues;

  protected add() {
    this.person.set(this.customer()!.names[0] ?? '');
    this.newGarment.set('Blouse');
    this.open();
  }

  protected edit(m: Measurement) {
    this.person.set(m.personName);
    this.newGarment.set(m.garment);
    this.open();
  }

  private open() {
    this.fill();
    this.message.set('');
    this.editing.set(true);
    setTimeout(() => this.page.querySelector<HTMLElement>('#person')?.focus());
  }

  /** Shows what is already saved for this person and garment, so saving never hides old values. */
  protected fill() {
    const saved = this.saved();
    this.values = Object.fromEntries(Object.entries(saved?.values ?? {}).map(([k, v]) => [k, String(v)]));
    this.note.set(saved?.note ?? '');
    this.tried.set(false);
    this.formError.set('');
  }

  protected bad(name: string) {
    const text = (this.values[name] ?? '').trim();
    return !!text && (!/^\d+(\.\d{1,2})?$/.test(text) || Number(text) <= 0 || Number(text) > 100);
  }

  protected save() {
    this.tried.set(true);
    const filled = this.boxes().filter((b) => (this.values[b] ?? '').trim());
    if (!this.person().trim()) return this.formError.set('Enter whose measurements these are.');
    if (!filled.length) return this.formError.set('Enter at least one measurement.');
    if (filled.some((b) => this.bad(b))) return this.formError.set('Use numbers above 0 and up to 100, like 14.5.');

    this.busy.set(true);
    this.api.saveMeasurement(this.phone(), {
      personName: this.person().trim(), garment: this.newGarment(), note: this.note(),
      values: Object.fromEntries(filled.map((b) => [b, Number(this.values[b])])),
    }).subscribe({
      next: () => {
        this.busy.set(false);
        this.editing.set(false);
        this.message.set('Measurements saved.');
        this.load(this.phone());
      },
      error: (e) => { this.busy.set(false); this.formError.set(errorText(e)); },
    });
  }

  protected remove(m: Measurement) {
    this.api.deleteMeasurement(m.id).subscribe({
      next: () => { this.removing.set(0); this.load(this.phone()); },
      error: (e) => this.error.set(errorText(e)),
    });
  }
}
