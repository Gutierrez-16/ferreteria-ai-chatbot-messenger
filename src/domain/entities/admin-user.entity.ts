export interface AdminUser {
  readonly id: number;
  readonly username: string;
  readonly createdAt: Date;
}

export interface AdminSession {
  readonly adminUserId: number;
  readonly username: string;
  readonly expiresAt: Date;
}
