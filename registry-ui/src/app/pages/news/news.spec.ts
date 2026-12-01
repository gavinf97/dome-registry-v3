import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { News } from './news';
import { NEWS } from './news-items';

describe('News', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideRouter([{ path: 'news', component: News }])] }));

  const open = async (address: string): Promise<HTMLElement> => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(address, News);
    harness.detectChanges();
    return harness.routeNativeElement!;
  };
  const titles = (page: HTMLElement) => [...page.querySelectorAll('article h3')].map((h) => h.textContent);
  const ofKind = (kind: string) => NEWS.filter((item) => item.kind === kind).map((item) => item.title);

  it('lists the newest first, each with a full date', () => {
    const dates = NEWS.map((item) => item.date);
    expect(dates).toEqual([...dates].sort().reverse());
    expect(dates.every((date) => /^\d{4}-\d{2}-\d{2}$/.test(date))).toBe(true);
  });

  it('opens on the news, six at a time', async () => {
    expect(titles(await open('/news'))).toEqual(ofKind('News').slice(0, 6));
  });

  it('opens on the events when the address says so', async () => {
    expect(titles(await open('/news#events'))).toEqual(ofKind('Event').slice(0, 6));
  });

  it('starts at the first page again after a change of tab', async () => {
    const page = await open('/news');
    const press = async (name: string) => {
      [...page.querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith(name))!.click();
      await TestBed.tick();
    };
    await press('Next');
    expect(titles(page)).toEqual(ofKind('News').slice(6, 12));
    await press('Events');
    await press('News');
    expect(titles(page)).toEqual(ofKind('News').slice(0, 6));
  });

  it('says so when there is none', () => {
    const fixture = TestBed.createComponent(News);
    fixture.componentRef.setInput('items', []);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('No news yet');
  });
});
