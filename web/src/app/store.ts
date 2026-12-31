import { Injectable, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { catchError, of } from 'rxjs';
import { Api, Store } from './api';

@Injectable({ providedIn: 'root' })
export class StoreInfo {
  private empty: Store = { name: '', phone: '', countryCode: '', address: '', hours: '', mapUrl: '' };
  readonly info = toSignal(inject(Api).store().pipe(catchError(() => of(this.empty))), {
    initialValue: this.empty,
  });
}
