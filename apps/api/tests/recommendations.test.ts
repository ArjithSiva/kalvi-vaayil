import { describe, expect, it } from 'vitest';
import { rankWorkshops } from '../src/modules/recommendations/service.js';

describe('Phase 8 Recommendations scoring', () => {
  it('excludes registered and full workshops and ranks matches with reasons', () => {
    const now = new Date('2026-12-18T00:00:00Z');
    const ranked = rankWorkshops(
      {
        interests: ['python', 'security'],
        attendedTopics: ['api'],
        registeredWorkshopIds: ['w-reg'],
        preferredLanguage: 'ta',
      },
      [
        {
          id: 'w-reg',
          title: 'Already Registered',
          topics: ['python'],
          mode: 'online',
          capacity: 10,
          confirmedCount: 2,
          recentRegistrations14d: 50,
          startsAt: now,
        },
        {
          id: 'w-full',
          title: 'Full Workshop',
          topics: ['python'],
          mode: 'online',
          capacity: 10,
          confirmedCount: 10,
          recentRegistrations14d: 50,
          startsAt: now,
        },
        {
          id: 'w-match',
          title: 'API Security with Python',
          topics: ['python', 'security', 'api'],
          mode: 'hybrid',
          capacity: 50,
          confirmedCount: 10,
          recentRegistrations14d: 25,
          startsAt: new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000),
        },
        {
          id: 'w-other',
          title: 'Cloud Basics',
          topics: ['cloud'],
          mode: 'online',
          capacity: 50,
          confirmedCount: 5,
          recentRegistrations14d: 5,
          startsAt: null,
        },
      ],
      undefined,
      now,
    );

    expect(ranked.map((r) => r.workshopId)).toEqual(['w-match', 'w-other']);
    expect(ranked[0]!.reasons.length).toBeGreaterThan(0);
    expect(ranked[0]!.score).toBeGreaterThan(ranked[1]!.score);
  });
});
