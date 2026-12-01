import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { devInterceptors, devPanel, devProviders } from '../environments/dev-tools';
import { App } from './app';

describe('App', () => {
  it('has a skip link, a header with the main links, one main and a footer', async () => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    const fixture = TestBed.createComponent(App);
    TestBed.inject(HttpTestingController).expectOne('/api/auth/me').flush({ account: null });
    await fixture.whenStable();
    const page = fixture.nativeElement as HTMLElement;
    expect(page.querySelector('.skip-link')?.textContent).toContain('Skip to content');
    expect([...page.querySelectorAll('nav a')].map((a) => a.textContent?.trim())).toEqual([
      'Browse', 'Submit', 'Journals', 'Statistics', 'Download', 'News & Events', 'About', 'Help',
    ]);
    expect(page.querySelectorAll('main')).toHaveLength(1);
    expect(page.querySelector('footer')?.textContent).toContain('CC BY 4.0');
  });

  it('carries no example data by default', () => {
    expect(devInterceptors).toEqual([]);
    expect(devProviders).toEqual([]);
    expect(devPanel).toBeNull();
  });
});
