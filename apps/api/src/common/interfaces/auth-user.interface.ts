import type { Request } from 'express';
import type { UserRole, UserStatus } from '../../../generated/prisma/enums';

export interface JwtAccessPayload {
  sub: string;
  email: string;
  role: UserRole;
  sid: string;
}

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  role: UserRole;
  status: UserStatus;
  sessionId: string;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
}
