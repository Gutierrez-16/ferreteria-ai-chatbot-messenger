import type { AdminSession, AdminUser } from '../../../domain/entities/admin-user.entity.js';

export interface AuthSessionIssued {
  readonly user: AdminUser;
  readonly rawToken: string;
  readonly expiresAt: Date;
}

export interface IAdminAuthService {
  hasAdmin(): Promise<boolean>;
  registerFirstAdmin(username: string, password: string): Promise<AuthSessionIssued>;
  login(username: string, password: string): Promise<AuthSessionIssued>;
  verifySessionToken(rawToken: string | undefined): Promise<AdminSession | null>;
  logout(rawToken: string | undefined): Promise<void>;
}
