import { describe, expect, it } from 'vitest';
import { locales } from '@kalvi/i18n';
import {
  canResubmitAssignment,
  isValidFeedbackRating,
  shouldResetAfterDelete,
} from '../src/lib/slice2.js';

describe('Slice 2 logic helpers', () => {
  it('resets active conversation state only when deleting the active conversation', () => {
    expect(shouldResetAfterDelete('abc', 'abc')).toBe(true);
    expect(shouldResetAfterDelete('abc', 'xyz')).toBe(false);
    expect(shouldResetAfterDelete(undefined, 'abc')).toBe(false);
  });

  it('prevents resubmission after an assignment is graded', () => {
    expect(canResubmitAssignment(null)).toBe(true);
    expect(canResubmitAssignment({ score: null })).toBe(true);
    expect(canResubmitAssignment({ score: 0 })).toBe(false);
    expect(canResubmitAssignment({ score: 45 })).toBe(false);
  });

  it('validates feedback ratings strictly in integer range 1..5', () => {
    expect(isValidFeedbackRating(1)).toBe(true);
    expect(isValidFeedbackRating(5)).toBe(true);
    expect(isValidFeedbackRating(0)).toBe(false);
    expect(isValidFeedbackRating(6)).toBe(false);
    expect(isValidFeedbackRating(3.5)).toBe(false);
  });

  it('has Slice 2 flat i18n keys in both English and Tamil', () => {
    const requiredKeys = [
      'assignment.submit.title',
      'assignment.submit.gradedReadOnly',
      'feedback.summary.average',
      'feedback.summary.alreadySubmitted',
      'tutor.history.title',
      'tutor.history.new',
      'tutor.history.delete',
    ];
    for (const key of requiredKeys) {
      expect(locales.en[key]).toBeTruthy();
      expect(locales.ta[key]).toBeTruthy();
    }
  });
});
