import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { DuplicateRef } from '../../core/api/types';
import { EntriesApi } from '../../core/api/entries.api';
import { DuplicateNotice } from './duplicate-notice';

const DUPLICATES: DuplicateRef[] = [
  { id: 'mine1', title: 'My entry', relation: 'own' },
  { id: 'free1', title: 'Entry with no owner', relation: 'claimable' },
  { id: 'other1', title: 'Someone else entry', relation: 'other' },
];

describe('DuplicateNotice', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  let fixture: ComponentFixture<DuplicateNotice>;
  const render = (actions = true): HTMLElement => {
    fixture = TestBed.createComponent(DuplicateNotice);
    fixture.componentRef.setInput('duplicates', DUPLICATES);
    fixture.componentRef.setInput('actions', actions);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };
  const settle = async () => {
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const items = (el: HTMLElement) => [...el.querySelectorAll('li')];
  const press = (el: HTMLElement, name: string) => {
    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === name)!.click();
    fixture.detectChanges();
  };

  it('offers edit, claim or a request, by what the person can do', () => {
    const el = render();
    const actions = items(el).map((li) => li.querySelector('.action')?.textContent?.trim());
    expect(actions).toEqual(['Edit this entry', 'Claim this entry', 'Ask to take over this entry']);
    expect(items(el)[0].querySelector('.action a')?.getAttribute('href')).toBe('/submit/mine1');
  });

  it('shows the links only when asked to', () => {
    const el = render(false);
    expect(el.querySelectorAll('.action')).toHaveLength(0);
    expect(el.querySelectorAll('li a')).toHaveLength(3);
  });

  it('claims an entry and then offers to edit it', async () => {
    const el = render();
    press(el, 'Claim this entry');
    const call = http.expectOne({ method: 'POST', url: '/api/account/claims' });
    expect(call.request.body).toEqual({ ids: ['free1'] });
    call.flush({ claimed: ['free1'], refused: [] });
    await settle();
    expect(items(el)[1].querySelector('.action')?.textContent?.trim()).toBe('Edit this entry');
  });

  it('sends a request with the message, and says it was sent', async () => {
    const el = render();
    press(el, 'Ask to take over this entry');
    const box = el.querySelector('textarea')!;
    box.value = '  I am the first author.  ';
    box.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    const call = http.expectOne({ method: 'POST', url: '/api/account/claims/requests' });
    expect(call.request.body).toEqual({ entryId: 'other1', message: 'I am the first author.' });
    call.flush({ id: 'r1', entry: { id: 'other1', title: 'x' }, state: 'open', createdAt: '2026-12-01T00:00:00Z' });
    await settle();
    expect(items(el)[2].querySelector('[role="status"]')?.textContent).toContain('Request sent');
  });

  it('sends the author answer only when it is ticked', () => {
    const api = TestBed.inject(EntriesApi);
    api.submit('e1', 3, 'note').subscribe();
    api.submit('e1', 3, 'note', true).subscribe();
    const [plain, author] = http.match({ method: 'POST', url: '/api/entries/e1/submit' });
    expect(plain.request.body).toEqual({ rev: 3, changeNote: 'note' });
    expect(author.request.body).toEqual({ rev: 3, changeNote: 'note', submitterIsAuthor: true });
    plain.flush({});
    author.flush({});
  });
});
