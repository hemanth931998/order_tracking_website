import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideRouter, withComponentInputBinding, withInMemoryScrolling, withNavigationErrorHandler } from '@angular/router';

import { loginExpired } from './api';
import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(
      routes,
      withComponentInputBinding(),
      withInMemoryScrolling({ scrollPositionRestoration: 'enabled' }),
      withNavigationErrorHandler(({ url, error }) => {
        // After an update of the site, an open page asks for files that are gone. Load the new version, once.
        const last = Number(sessionStorage.getItem('reloaded') ?? 0);
        if (!/module/i.test(String(error)) || Date.now() - last < 30_000) return;
        sessionStorage.setItem('reloaded', String(Date.now()));
        location.assign(url);
      }),
    ),
    provideHttpClient(withInterceptors([loginExpired])),
  ],
};
