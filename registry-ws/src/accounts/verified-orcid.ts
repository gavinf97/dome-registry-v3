import type { Account } from '../models';
import { isOwnIdentity } from './identity-signature';
import { isOrcid } from './orcid';

/**
 * The account's ORCID iD, only when a direct ORCID login with a valid signature proves it. An iD
 * that another provider repeats, or one written into the row, does not count.
 */
export function verifiedOrcidOf(
  key: string,
  row: Pick<Account, '_id' | 'orcid' | 'identities'> | null | undefined,
): string | null {
  const orcid = row?.orcid;
  const proved = row?.identities?.some(
    (i) => i.provider === 'orcid' && i.subject === orcid && isOwnIdentity(key, row._id, i),
  );
  return isOrcid(orcid) && proved ? orcid : null;
}
