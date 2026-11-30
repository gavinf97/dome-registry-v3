import { provideRouter } from '@angular/router';
import { TestBed } from '@angular/core/testing';
import { News } from './news';
import { NEWS } from './news-items';

describe('News', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideRouter([])] }));

  it('lists the newest first, each with a full date', () => {
    const dates = NEWS.map((item) => item.date);
    expect(dates).toEqual([...dates].sort().reverse());
    expect(dates.every((date) => /^\d{4}-\d{2}-\d{2}$/.test(date))).toBe(true);
  });

  it('says so when there is none', () => {
    const fixture = TestBed.createComponent(News);
    fixture.componentRef.setInput('items', []);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('No news yet');
  });
});
