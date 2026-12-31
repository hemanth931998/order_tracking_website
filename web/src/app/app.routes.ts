import { Routes } from '@angular/router';
import { shopOnly } from './api';
import { Track } from './track';

export const routes: Routes = [
  { path: '', component: Track },
  { path: 't/:token', component: Track },
  { path: 'login', loadComponent: () => import('./login').then((m) => m.Login) },
  {
    path: 'admin',
    canActivate: [shopOnly],
    children: [
      { path: '', loadComponent: () => import('./orders').then((m) => m.Orders) },
      { path: 'closed', data: { closed: true }, loadComponent: () => import('./orders').then((m) => m.Orders) },
      { path: 'orders/new', loadComponent: () => import('./order').then((m) => m.OrderPageView) },
      { path: 'orders/:id/slip', loadComponent: () => import('./slip').then((m) => m.Slip) },
      { path: 'customers', loadComponent: () => import('./customers').then((m) => m.Customers) },
      { path: 'customers/:phone', loadComponent: () => import('./customer').then((m) => m.CustomerView) },
      { path: 'reports', loadComponent: () => import('./reports').then((m) => m.Reports) },
      { path: 'whatsapp', loadComponent: () => import('./whatsapp').then((m) => m.WhatsAppPage) },
      { path: 'orders/:id', loadComponent: () => import('./order').then((m) => m.OrderPageView) },
    ],
  },
  { path: '**', redirectTo: '' },
];
