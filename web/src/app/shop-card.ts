import { Component, computed, inject } from '@angular/core';
import { StoreInfo } from './store';

/** The shop's address, hours and phone. The details come from the Store settings of the API. */
@Component({
  selector: 'app-shop-card',
  template: `
    @if (store.info(); as s) {
      @if (s.address || s.phone) {
        <section class="shop" aria-labelledby="shop-title">
          <h2 id="shop-title">Visit the shop</h2>
          <dl>
            @if (s.address) { <dt>Address</dt><dd>{{ s.address }}</dd> }
            @if (s.hours) { <dt>Hours</dt><dd>{{ s.hours }}</dd> }
            @if (s.phone) { <dt>Phone</dt><dd>{{ s.phone }}</dd> }
          </dl>
          <div class="row">
            @if (s.phone) { <a class="button gold" [href]="tel()">Call the shop</a> }
            @if (s.mapUrl) {
              <a class="button ghost" [href]="s.mapUrl" target="_blank" rel="noopener">Get directions</a>
            }
          </div>
        </section>
      }
    }
  `,
})
export class ShopCard {
  protected store = inject(StoreInfo);
  protected tel = computed(() => 'tel:' + this.store.info().phone.replaceAll(' ', ''));
}
