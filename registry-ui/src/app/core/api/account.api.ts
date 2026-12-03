import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Account, AlertChoice, ApiToken, ClaimResult, Claimable, Me, MyClaimRequest, Provider } from './types';

export interface AccountPatch {
  name?: string;
  showName?: boolean;
  alerts?: AlertChoice;
  email?: string;
}

@Injectable({ providedIn: 'root' })
export class AccountApi {
  private readonly http = inject(HttpClient);

  providers() {
    return this.http.get<Provider[]>('/api/auth/providers');
  }
  me() {
    return this.http.get<Me>('/api/auth/me');
  }
  logout() {
    return this.http.post<void>('/api/auth/logout', {});
  }
  update(patch: AccountPatch) {
    return this.http.patch<Account>('/api/account', patch);
  }
  confirmEmail(token: string) {
    return this.http.post<void>('/api/account/confirm-email', { token });
  }
  claims() {
    return this.http.get<Claimable[]>('/api/account/claims');
  }
  claim(ids: string[]) {
    return this.http.post<ClaimResult>('/api/account/claims', { ids });
  }
  claimRequests() {
    return this.http.get<MyClaimRequest[]>('/api/account/claims/requests');
  }
  askToTakeOver(entryId: string, message: string) {
    return this.http.post<MyClaimRequest>('/api/account/claims/requests', {
      entryId,
      ...(message.trim() ? { message: message.trim() } : {}),
    });
  }
  tokens() {
    return this.http.get<ApiToken[]>('/api/account/tokens');
  }
  createToken(name: string, days: number) {
    return this.http.post<ApiToken & { token: string }>('/api/account/tokens', { name, days });
  }
  revokeToken(id: string) {
    return this.http.delete<void>(`/api/account/tokens/${id}`);
  }
  remove() {
    return this.http.delete<void>('/api/account');
  }
}
