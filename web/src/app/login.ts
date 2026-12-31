import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { Api, errorText } from './api';

@Component({
  imports: [FormsModule],
  template: `
    <form class="card narrow" (ngSubmit)="login()">
      <h1>Shop login</h1>
      <p class="lead">For shop staff. Customers do not need to log in.</p>
      <label>Username
        <input name="username" autocomplete="username" required [(ngModel)]="username" />
      </label>
      <label>Password
        <input name="password" type="password" autocomplete="current-password" required [(ngModel)]="password" />
      </label>
      @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
      <button class="primary wide" [disabled]="busy()">Log in</button>
    </form>
  `,
})
export class Login {
  private api = inject(Api);
  private router = inject(Router);
  protected username = signal('');
  protected password = signal('');
  protected error = signal('');
  protected busy = signal(false);

  protected login() {
    this.busy.set(true);
    this.api.login(this.username(), this.password()).subscribe({
      next: () => this.router.navigateByUrl('/admin'),
      error: (e) => { this.error.set(errorText(e)); this.busy.set(false); },
    });
  }
}
