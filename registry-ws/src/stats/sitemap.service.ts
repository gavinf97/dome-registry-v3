import { Inject, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import { publicEntries } from '../entries/public-entries';
import { ENTRY_MODEL } from '../models';
import type { Entry } from '../models';

const KEEP_MS = 10 * 60_000;
/** The most a sitemap file may hold. */
const MAX_URLS = 50_000;
const PAGES = ['/', '/browse', '/journals', '/statistics', '/about', '/help', '/agent-skill'];

type Row = Pick<Entry, 'shortid' | 'updatedAt'>;

/** Public pages and published entries, for search engines. */
@Injectable()
export class SitemapService {
  private cached?: { until: number; xml: Promise<string> };

  constructor(
    @InjectModel(ENTRY_MODEL) private readonly entries: Model<Entry>,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  xml(): Promise<string> {
    if (!this.cached || this.cached.until < Date.now()) {
      const cached = { until: Date.now() + KEEP_MS, xml: this.build() };
      this.cached = cached;
      cached.xml.catch(() => {
        if (this.cached === cached) this.cached = undefined;
      });
    }
    return this.cached.xml;
  }

  private async build(): Promise<string> {
    const rows = await this.entries
      .aggregate<Row>([
        ...publicEntries(),
        { $sort: { _id: 1 } },
        { $limit: MAX_URLS - PAGES.length },
        { $project: { _id: 0, shortid: 1, updatedAt: 1 } },
      ])
      .option({ maxTimeMS: this.config.mongo.maxTimeMs });
    const origin = this.config.publicOrigin;
    const urls = [
      ...PAGES.map((path) => `<url><loc>${origin}${path}</loc></url>`),
      ...rows
        .filter((r) => /^[A-Za-z0-9_-]{1,64}$/.test(r.shortid))
        .map(
          (r) =>
            `<url><loc>${origin}/review/${r.shortid}</loc><lastmod>${new Date(r.updatedAt).toISOString().slice(0, 10)}</lastmod></url>`,
        ),
    ];
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
  }
}
