import { AppError } from '../../lib/errors.js';
import type { AuthActor } from '../policies/rbac.js';
import { WorkshopModel, type WorkshopDoc } from '../workshops/schema.js';
import { RegistrationModel } from './schema.js';

export interface WorkshopAccess {
  workshop: WorkshopDoc;
  isManager: boolean;
  isParticipant: boolean;
}

export async function isConfirmedParticipant(userId: string, workshopId: string): Promise<boolean> {
  return Boolean(await RegistrationModel.exists({ userId, workshopId, status: 'confirmed' }));
}

/** True when the actor owns the workshop or is an admin. */
export function isWorkshopManager(
  actor: Pick<AuthActor, 'userId' | 'role'> | undefined,
  workshop: Pick<WorkshopDoc, 'organizerId'>,
): boolean {
  if (!actor) return false;
  return actor.role === 'admin' || workshop.organizerId.toString() === actor.userId;
}

/**
 * Loads a workshop and checks that the actor may see its private material
 * (resources, assignments, announcements, quizzes): owners, admins and
 * confirmed participants only.
 */
export async function requireWorkshopAccess(
  workshopId: string,
  actor: Pick<AuthActor, 'userId' | 'role'>,
): Promise<WorkshopAccess> {
  const workshop = await WorkshopModel.findOne({ _id: workshopId, deletedAt: null });
  if (!workshop) {
    throw new AppError({ status: 404, code: 'WORKSHOP_NOT_FOUND', title: 'Workshop not found' });
  }
  const isManager = isWorkshopManager(actor, workshop);
  const isParticipant = isManager ? false : await isConfirmedParticipant(actor.userId, workshopId);
  if (!isManager && !isParticipant) {
    throw new AppError({
      status: 403,
      code: 'NOT_REGISTERED',
      title: 'Not registered for this workshop',
      message: 'Register for this workshop to access its material.',
    });
  }
  return { workshop, isManager, isParticipant };
}
