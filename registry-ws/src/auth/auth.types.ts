import { Types } from 'mongoose';
import { ActorRequest } from '../seams';

/** The checked session behind this request. Never holds the cookie value. */
export interface SessionInfo {
  /** SHA-256 of the cookie value. */
  id: string;
  accountId: Types.ObjectId;
  identity: { issuer: string; subject: string };
  csrfHash: string;
  createdAt: Date;
  expiresAt: Date;
}

/** Set by the auth middleware beside `actor`. Present only for a cookie session. */
export interface AuthRequest extends ActorRequest {
  registrySession?: SessionInfo;
}

/** A short code for the sign-in page. The page turns it into a sentence. */
export type LoginProblem =
  | 'provider_unavailable'
  | 'cancelled'
  | 'login_failed'
  | 'login_expired'
  | 'suspended'
  | 'sign_in_again'
  | 'identity_in_use'
  | 'orcid_in_use';

export class LoginRefused extends Error {
  constructor(readonly code: LoginProblem) {
    super(code);
  }
}

/** What a provider proved about a person. Claims that only repeat another source are left out. */
export interface VerifiedIdentity {
  issuer: string;
  subject: string;
  provider: string;
  /** Set only for a direct login at ORCID. */
  orcid?: string;
}
export interface IdentityProfile {
  name?: string;
  email?: string;
}
