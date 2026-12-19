/** True when deleting a conversation should clear the currently open chat state. */
export function shouldResetAfterDelete(
  activeConversationId: string | undefined,
  deletedId: string,
): boolean {
  return Boolean(activeConversationId && activeConversationId === deletedId);
}

/** True when a learner submission can still be edited (not yet graded). */
export function canResubmitAssignment(submission: { score: number | null } | null): boolean {
  return submission === null || submission.score === null;
}

/** Validates a feedback rating integer in [1, 5]. */
export function isValidFeedbackRating(rating: number): boolean {
  return Number.isInteger(rating) && rating >= 1 && rating <= 5;
}
