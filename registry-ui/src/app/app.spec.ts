import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Component } from '@angular/core';
import { Router, provideRouter } from '@angular/router';
import { devInterceptors, devPanel, devProviders } from '../environments/dev-tools';
import { App } from './app';
import { SubmitSession } from './pages/submit/submit-session';

@Component({ template: '' })
class Blank {}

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

  it('keeps the page, and the files of a submission, when the next page does not load', async () => {
    const look = vi.spyOn(globalThis, 'fetch');
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: '', component: Blank },
          { path: 'gone', loadComponent: () => Promise.reject<typeof Blank>(new Error('404')) },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    const fixture = TestBed.createComponent(App);
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/');
    TestBed.inject(SubmitSession).start('e1', null, [new File(['x'], 'paper.pdf')]);
    await router.navigateByUrl('/gone').catch(() => undefined);
    await fixture.whenStable();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('This page did not load');
    expect(look).not.toHaveBeenCalled();
    look.mockRestore();
  });
});
