import { DatePipe } from '@angular/common';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Observable } from 'rxjs';
import { Api, Order, PaymentMethod, errorText } from './api';
import { amountProblem, toAmount } from './check-order';
import { METHODS, RupeesPipe, methodLabel, rupees } from './money';

/** What the customer has paid for one order and what is left. */
@Component({
  selector: 'app-payments',
  imports: [FormsModule, DatePipe, RupeesPipe],
  template: `
    <h2>Payment</h2>
    <dl class="totals">
      <div><dt>Amount</dt><dd>{{ order().amount | rupees }}</dd></div>
      <div><dt>Paid</dt><dd>{{ order().paid | rupees }}</dd></div>
      <div><dt>Balance</dt><dd [class.owed]="order().balance > 0">{{ order().balance | rupees }}</dd></div>
    </dl>
    @if (order().payments.length) {
      <ul class="history">
        @for (p of order().payments; track p.id) {
          <li class="row between">
            <span><strong>{{ p.amount | rupees }}</strong> {{ method(p.method) }}
              <span class="muted">{{ p.paidAt | date: 'd MMM y, h:mm a' }}</span></span>
            @if (removing() === p.id) {
              <span class="row">
                <button class="small danger" [disabled]="busy()" (click)="remove(p.id)">Yes, remove</button>
                <button class="small" (click)="removing.set(0)">Keep</button>
              </span>
            } @else {
              <button class="small" [attr.aria-label]="'Remove payment of ' + p.amount" (click)="removing.set(p.id)">Remove</button>
            }
          </li>
        }
      </ul>
    }
    @if (order().balance > 0 && order().status !== 'Cancelled') {
      <form class="pay" (ngSubmit)="add()">
        <div class="money">
          <span aria-hidden="true">₹</span>
          <input name="payAmount" aria-label="Amount received" inputmode="decimal" maxlength="12"
            placeholder="Amount received" [(ngModel)]="amount" />
        </div>
        <select name="payMethod" aria-label="Paid by" [(ngModel)]="newMethod">
          @for (m of methods; track m.key) { <option [value]="m.key">{{ m.label }}</option> }
        </select>
        <button class="primary" [disabled]="busy()">Add payment</button>
      </form>
      <button type="button" class="link tight" (click)="amount.set('' + order().balance)">
        Fill in the full balance, {{ order().balance | rupees }}
      </button>
    }
    @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
  `,
})
export class Payments {
  readonly order = input.required<Order>();
  readonly changed = output<Order>();

  private api = inject(Api);
  protected methods = METHODS;
  protected method = methodLabel;
  protected amount = signal('');
  protected newMethod = signal<PaymentMethod>('Cash');
  protected removing = signal(0);
  protected busy = signal(false);
  protected error = signal('');
  private id = computed(() => this.order().id);

  protected add() {
    const value = toAmount(this.amount());
    const problem = amountProblem(this.amount())
      ?? (value === 0 ? 'Enter an amount above 0.' : null)
      ?? (value > this.order().balance ? `Only ${rupees(this.order().balance)} is left to pay.` : null);
    if (problem) return this.error.set(problem);
    this.run(this.api.addPayment(this.id(), value, this.newMethod(), this.order().paid));
  }

  protected remove(paymentId: number) {
    this.run(this.api.removePayment(this.id(), paymentId));
  }

  private run(request: Observable<Order>) {
    this.busy.set(true);
    this.error.set('');
    request.subscribe({
      next: (o) => {
        this.busy.set(false);
        this.amount.set('');
        this.removing.set(0);
        this.changed.emit(o);
      },
      error: (e) => { this.busy.set(false); this.error.set(errorText(e)); },
    });
  }
}
