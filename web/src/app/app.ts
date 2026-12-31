import { Component, computed, effect, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Title } from '@angular/platform-browser';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { Api } from './api';
import { StoreInfo } from './store';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  template: `
    <header class="top">
      <div class="bar">
        <a class="brand" [routerLink]="inShop() ? '/admin' : '/'">{{ store.info().name || 'Order tracking' }}</a>
        @if (inShop()) {
          <nav aria-label="Shop">
            <a routerLink="/admin" routerLinkActive="on" [routerLinkActiveOptions]="{ exact: true }">Orders</a>
            <a routerLink="/admin/customers" routerLinkActive="on">Customers</a>
            <a routerLink="/admin/reports" routerLinkActive="on">Reports</a>
            <button (click)="logout()">Log out</button>
          </nav>
        }
      </div>
    </header>
    <main>
      @if (failed()) { <p class="error" role="alert">Could not log out. Please try again.</p> }
      <router-outlet />
    </main>
    @if (!inShop()) {
      <footer class="foot">
        <span>{{ store.info().name }}</span>
        <a routerLink="/admin">Shop login</a>
      </footer>
    }
  `,
})
export class App {
  private api = inject(Api);
  private router = inject(Router);
  protected store = inject(StoreInfo);
  protected failed = signal(false);

  private url = toSignal(
    this.router.events.pipe(filter((e) => e instanceof NavigationEnd), map((e) => e.urlAfterRedirects)),
    { initialValue: '/' },
  );
  protected inShop = computed(() => this.url().startsWith('/admin'));

  constructor() {
    const title = inject(Title);
    effect(() => {
      const name = this.store.info().name;
      if (name) title.setTitle(`${name} | Order status`);
    });
  }

  protected logout() {
    this.failed.set(false);
    this.api.logout().subscribe({
      next: () => this.router.navigateByUrl('/login'),
      error: () => this.failed.set(true),
    });
  }
}
