import { DatePipe, Location } from '@angular/common';
import { Component, ElementRef, computed, inject, input, linkedSignal, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { Pager } from '../../shared/pager';
import { Tab, Tabs } from '../../shared/tabs';
import { NEWS, NewsItem } from './news-items';

/** Laid out like the News pages of dome-ml.org, OSAI and the Observatory, with the same addresses. */
@Component({
  selector: 'app-news',
  imports: [DatePipe, Pager, Tabs],
  templateUrl: './news.html',
  styleUrl: './news.scss',
})
export class News {
  private readonly location = inject(Location);
  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');

  readonly items = input(NEWS, { transform: (v: NewsItem[] | undefined) => v ?? NEWS });

  /** Three full rows of two. */
  protected readonly limit = 6;
  protected readonly active = signal('news');
  protected readonly skip = linkedSignal({ source: this.active, computation: () => 0 });

  protected readonly tabs: (Tab & { heading: string; none: string })[] = [
    { id: 'news', label: 'News', icon: 'newspaper', heading: 'Latest news', none: 'No news yet' },
    { id: 'events', label: 'Events', icon: 'calendar', heading: 'Upcoming and past events', none: 'No events yet' },
  ];

  protected readonly found = computed(() => {
    const kind = this.active() === 'events' ? 'Event' : 'News';
    return this.items().filter((item) => item.kind === kind);
  });
  protected readonly shown = computed(() => this.found().slice(this.skip(), this.skip() + this.limit));

  constructor() {
    inject(ActivatedRoute).fragment.pipe(takeUntilDestroyed()).subscribe((id) => {
      this.active.set(id === 'events' ? 'events' : 'news');
    });
  }

  protected choose(id: string): void {
    this.active.set(id);
    // The address follows the tab. A router move would scroll the page to the top.
    this.location.replaceState(`${this.location.path().split('#')[0]}#${id}`);
  }

  protected turn(skip: number): void {
    this.skip.set(skip);
    const heading = this.heading()?.nativeElement;
    heading?.focus({ preventScroll: true });
    heading?.scrollIntoView?.();
  }
}
