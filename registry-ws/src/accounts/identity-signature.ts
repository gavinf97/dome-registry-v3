import type { Types } from 'mongoose';
import { sign, verify } from '../common/signing';
import type { Identity } from '../models';

const PURPOSE = 'identity';
type Unsigned = Omit<Identity, 'signature'>;

const signed = (accountId: Types.ObjectId, i: Unsigned) => ({
  accountId: String(accountId),
  issuer: i.issuer,
  subject: i.subject,
  provider: i.provider,
  linkedAt: i.linkedAt,
});

/** Ties a login to one account, so a login added by editing the database is not trusted. */
export const signIdentity = (key: string, accountId: Types.ObjectId, i: Unsigned): Identity => ({
  ...i,
  signature: sign(key, PURPOSE, signed(accountId, i)),
});

export const isOwnIdentity = (key: string, accountId: Types.ObjectId, i: Identity): boolean =>
  i.linkedAt instanceof Date && verify(key, PURPOSE, signed(accountId, i), i.signature);
