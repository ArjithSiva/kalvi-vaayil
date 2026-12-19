import { describe, expect, it } from 'vitest';
import { locales } from '@kalvi/i18n';
import { buildQuizPayload, shouldForcePasswordChange } from '../src/lib/slice1.js';

describe('Slice 1 logic helpers', () => {
  it('validates and trims quiz payloads against CreateQuizSchema', () => {
    const res = buildQuizPayload({
      title: '  Tamil Quiz  ',
      passingScore: 70,
      maxAttempts: 2,
      questions: [
        {
          question: '  What is HTTP? ',
          options: [' Protocol ', ' Database '],
          correctOption: 0,
          explanation: '  Hypertext Transfer Protocol ',
          points: 2,
        },
      ],
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.title).toBe('Tamil Quiz');
      expect(res.data.questions[0]?.options).toEqual(['Protocol', 'Database']);
      expect(res.data.questions[0]?.correctOption).toBe(0);
    }
  });

  it('rejects quiz payloads with blank options or short titles', () => {
    const res = buildQuizPayload({
      title: 'A',
      passingScore: 60,
      maxAttempts: 3,
      questions: [
        {
          question: 'Valid?',
          options: ['Yes', ''],
          correctOption: 0,
          explanation: '',
          points: 1,
        },
      ],
    });
    expect(res.ok).toBe(false);
  });

  it('enforces mustChangePassword redirect only outside /change-password', () => {
    expect(shouldForcePasswordChange({ mustChangePassword: true }, '/')).toBe(true);
    expect(shouldForcePasswordChange({ mustChangePassword: true }, '/settings')).toBe(true);
    expect(shouldForcePasswordChange({ mustChangePassword: true }, '/change-password')).toBe(false);
    expect(shouldForcePasswordChange({ mustChangePassword: false }, '/settings')).toBe(false);
    expect(shouldForcePasswordChange(null, '/')).toBe(false);
  });

  it('has Slice 1 flat i18n keys in both English and Tamil', () => {
    const requiredKeys = [
      'quiz.builder.title',
      'quiz.builder.save',
      'resource.upload.title',
      'resource.upload.submit',
      'assignment.manage.title',
      'assignment.manage.saveGrade',
      'password.change.requiredTitle',
      'settings.delete.confirmButton',
    ];
    for (const key of requiredKeys) {
      expect(locales.en[key]).toBeTruthy();
      expect(locales.ta[key]).toBeTruthy();
    }
    expect(locales.en['auth.passwordHint']).toContain('8');
    expect(locales.ta['auth.passwordHint']).toContain('8');
  });
});
