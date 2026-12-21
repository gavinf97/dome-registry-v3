import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AboutCopilot, promptLinks } from './copilot';

const MODES = [
  { id: 'large', label: 'Large model', version: '1.0.0' },
  { id: 'small', label: 'Small model', version: '1.1.0' },
  { id: 'short-context', label: 'Short context', version: '2.0.0' },
  { id: 'details', label: 'Paper details', version: '1.0.1' },
];
const REPO = 'https://github.com/gavinf97/dome-copilot-local';

describe('About Copilot', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<AboutCopilot>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(AboutCopilot);
    fixture.detectChanges();
  });
  afterEach(() => http.verify());

  const page = () => fixture.nativeElement as HTMLElement;
  const settle = async () => {
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const section = (id: string) => page().querySelector(`h2#${id}`)!.closest('section')!;
  const prompts = (id: string) => section(id).querySelector('.prompts');

  it('has one title and a part for each mode, in order, that pages can link to', async () => {
    http.expectOne('/api/copilot/modes').flush({ modes: MODES });
    await settle();
    expect(page().querySelectorAll('h1')).toHaveLength(1);
    const headings = [...page().querySelectorAll('h2')].map((h) => [h.id, h.textContent?.trim()]);
    expect(headings).toEqual([
      ['large', 'Large model'],
      ['small', 'Small model'],
      ['short-context', 'Short context'],
      ['details', 'Paper details'],
      ['versions', 'How versions work'],
    ]);
    for (const id of ['large', 'small', 'short-context', 'details'])
      expect(section(id).querySelectorAll('ol li').length).toBeGreaterThan(1);
  });

  it('shows the version of each mode with its prompts, shared words and changes at that version', async () => {
    http.expectOne('/api/copilot/modes').flush({ modes: MODES });
    await settle();
    expect(prompts('small')?.textContent).toContain('Version 1.1.0');
    const links = [...prompts('small')!.querySelectorAll('a')].map((a) => [a.textContent?.trim(), a.getAttribute('href')]);
    expect(links).toEqual([
      ['Prompts of Small model', `${REPO}/tree/prompts-small-1.1.0/src/dome_copilot/core/prompts/small`],
      ['Shared words of Small model', `${REPO}/tree/prompts-small-1.1.0/src/dome_copilot/core/prompts/shared`],
      ['Settings of Small model', `${REPO}/blob/prompts-small-1.1.0/src/dome_copilot/core/prompts/small/settings.json`],
      ['Changes of Small model', `${REPO}/blob/prompts-small-1.1.0/src/dome_copilot/core/prompts/small/CHANGELOG.md`],
    ]);
    expect(prompts('short-context')?.textContent).toContain('Version 2.0.0');
  });

  it('shows no version when Copilot cannot be asked, and keeps the rest of the page', async () => {
    http.expectOne('/api/copilot/modes').flush({ message: 'down' }, { status: 503, statusText: 'Unavailable' });
    await settle();
    expect(page().querySelectorAll('.prompts')).toHaveLength(0);
    expect(page().querySelectorAll('h2')).toHaveLength(5);
  });

  it('shows no version for a mode Copilot does not list, or one that is not a version', async () => {
    http.expectOne('/api/copilot/modes').flush({ modes: [MODES[0], { id: 'small', label: 'Small model', version: '../main' }] });
    await settle();
    expect(prompts('large')).not.toBeNull();
    expect(prompts('small')).toBeNull();
    expect(prompts('details')).toBeNull();
  });
});

describe('promptLinks', () => {
  it('points at the tag of the version', () => {
    expect(promptLinks('large', '1.0.0').map((l) => l.href)).toEqual([
      `${REPO}/tree/prompts-large-1.0.0/src/dome_copilot/core/prompts/large`,
      `${REPO}/tree/prompts-large-1.0.0/src/dome_copilot/core/prompts/shared`,
      `${REPO}/blob/prompts-large-1.0.0/src/dome_copilot/core/prompts/large/settings.json`,
      `${REPO}/blob/prompts-large-1.0.0/src/dome_copilot/core/prompts/large/CHANGELOG.md`,
    ]);
  });

  it('leaves out settings for the paper details, which have no file of their own', () => {
    expect(promptLinks('details', '1.0.0').map((l) => l.label)).toEqual([
      'Prompts',
      'Shared words',
      'Changes',
    ]);
  });
});
