import { DatePipe } from '@angular/common';
import { Component, computed, input } from '@angular/core';
import { NEWS, NewsItem } from './news-items';

@Component({
  selector: 'app-news',
  imports: [DatePipe],
  templateUrl: './news.html',
  styleUrl: './news.scss',
})
export class News {
  readonly items = input(NEWS, { transform: (v: NewsItem[] | undefined) => v ?? NEWS });

  protected readonly years = computed(() => {
    const years: { year: string; items: NewsItem[] }[] = [];
    for (const item of this.items()) {
      const year = item.date.slice(0, 4);
      const last = years.at(-1);
      if (last?.year === year) last.items.push(item);
      else years.push({ year, items: [item] });
    }
    return years;
  });
}
