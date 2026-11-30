import { runClone } from '../run';
import * as t from './servers';

/** Starts a slow copy that the parent kills. */
void runClone({
  source: t.source,
  target: t.target,
  sourceDatabase: t.SOURCE_DB,
  confirm: true,
  remoteApproved: false,
  batchSize: 20,
  throttleMs: 100,
  print: () => undefined,
  askPerson: async () => undefined,
  reportDirectory: t.tempDir(),
  lockDirectory: t.tempDir(),
  afterBatch: async (collection) => {
    if (collection === 'reviews') console.log('batch');
  },
});
