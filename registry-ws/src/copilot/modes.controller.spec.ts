import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import supertest from 'supertest';
import { setupApp } from '../setup';
import { CopilotModesController } from './modes.controller';
import { CopilotClient, CopilotHealth } from './upstream';

const MODES = [
  { id: 'large', label: 'Large model', version: '1.0.0' },
  { id: 'details', label: 'Paper details', version: '1.0.0' },
];

describe('GET /api/copilot/modes', () => {
  let app: NestExpressApplication;
  let health: CopilotHealth | null;
  const client = { health: jest.fn(() => Promise.resolve(health)) };

  beforeAll(async () => {
    const compiled = await Test.createTestingModule({
      controllers: [CopilotModesController],
      providers: [{ provide: CopilotClient, useValue: client }],
    }).compile();
    app = compiled.createNestApplication<NestExpressApplication>();
    setupApp(app);
    await app.init();
  });

  afterAll(() => app.close());

  beforeEach(() => {
    health = {
      defaultModel: 'deepseek-flash',
      defaultAvailable: true,
      defaults: [],
      promptVersion: 'large@1.0.0',
      relayAvailable: false,
      modes: MODES.map((m) => ({ ...m, extra: 'not sent' })),
    };
  });

  it('lists the modes to anyone, with no sign-in, and only their id, label and version', async () => {
    const res = await supertest(app.getHttpServer()).get('/api/copilot/modes').expect(200);
    expect(res.body).toEqual({ modes: MODES });
  });

  it('lists none when Copilot is not available', async () => {
    health = null;
    const res = await supertest(app.getHttpServer()).get('/api/copilot/modes').expect(200);
    expect(res.body).toEqual({ modes: [] });
  });

  it('answers only GET', async () => {
    await supertest(app.getHttpServer()).post('/api/copilot/modes').expect(404);
  });
});
