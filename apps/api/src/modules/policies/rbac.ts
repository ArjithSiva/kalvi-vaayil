import type { UserRole } from '@kalvi/contracts';

export type Action =
  | 'admin:access'
  | 'organizer:manage'
  | 'workshop:create'
  | 'workshop:manage'
  | 'certificate:issue'
  | 'certificate:revoke'
  | 'user:self';

export interface AuthActor {
  userId: string;
  orgId: string;
  role: UserRole;
  sessionId: string;
}

const ROLE_ACTIONS: Record<UserRole, ReadonlySet<Action>> = {
  admin: new Set([
    'admin:access',
    'organizer:manage',
    'workshop:create',
    'workshop:manage',
    'certificate:issue',
    'certificate:revoke',
    'user:self',
  ]),
  organizer: new Set([
    'workshop:create',
    'workshop:manage',
    'certificate:issue',
    'certificate:revoke',
    'user:self',
  ]),
  participant: new Set(['user:self']),
};

export function can(actor: AuthActor, action: Action): boolean {
  return ROLE_ACTIONS[actor.role]?.has(action) ?? false;
}
