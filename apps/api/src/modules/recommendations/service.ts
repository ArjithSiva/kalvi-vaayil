export interface RecommendationWeights {
  interestOverlap: number;
  categoryAffinity: number;
  popularity: number;
  startsSoon: number;
  languageMatch: number;
  seatsAvailable: number;
}

export const DEFAULT_RECOMMENDATION_WEIGHTS: RecommendationWeights = {
  interestOverlap: 0.35,
  categoryAffinity: 0.25,
  popularity: 0.15,
  startsSoon: 0.1,
  languageMatch: 0.1,
  seatsAvailable: 0.05,
};

export interface CandidateWorkshop {
  id: string;
  title: string;
  topics: string[];
  mode: 'online' | 'physical' | 'hybrid';
  capacity: number;
  confirmedCount: number;
  recentRegistrations14d: number;
  startsAt: Date | null;
}

export interface LearnerProfile {
  interests: string[];
  attendedTopics: string[];
  registeredWorkshopIds: string[];
  preferredLanguage: 'en' | 'ta';
}

export interface ScoredRecommendation {
  workshopId: string;
  title: string;
  score: number;
  reasons: string[];
}

export function rankWorkshops(
  learner: LearnerProfile,
  candidates: CandidateWorkshop[],
  weights: RecommendationWeights = DEFAULT_RECOMMENDATION_WEIGHTS,
  now: Date = new Date(),
): ScoredRecommendation[] {
  const registered = new Set(learner.registeredWorkshopIds);
  const interests = new Set(learner.interests.map((t) => t.toLowerCase()));
  const attended = new Set(learner.attendedTopics.map((t) => t.toLowerCase()));
  const maxPop = Math.max(1, ...candidates.map((c) => c.recentRegistrations14d));

  return candidates
    .filter((w) => !registered.has(w.id) && w.confirmedCount < w.capacity)
    .map((w) => {
      const reasons: string[] = [];
      const topicsLower = w.topics.map((t) => t.toLowerCase());
      const interestMatches = topicsLower.filter((t) => interests.has(t));
      const attendedMatches = topicsLower.filter((t) => attended.has(t));

      const interestScore =
        topicsLower.length > 0 ? interestMatches.length / topicsLower.length : 0;
      if (interestMatches.length > 0) {
        reasons.push(`Matches your interest: ${interestMatches.join(', ')}`);
      }

      const affinityScore =
        topicsLower.length > 0 ? attendedMatches.length / topicsLower.length : 0;
      if (attendedMatches.length > 0) {
        reasons.push(`Builds on topics you attended: ${attendedMatches.join(', ')}`);
      }

      const popScore = w.recentRegistrations14d / maxPop;
      const daysUntil = w.startsAt
        ? (w.startsAt.getTime() - now.getTime()) / (24 * 60 * 60 * 1000)
        : 99;
      const soonScore = daysUntil >= 0 && daysUntil <= 14 ? 1 - daysUntil / 14 : 0;
      const seatsScore = Math.max(0, (w.capacity - w.confirmedCount) / w.capacity);
      const langScore = 1; // Bilingual platform supports both EN and TA

      const total =
        weights.interestOverlap * interestScore +
        weights.categoryAffinity * affinityScore +
        weights.popularity * popScore +
        weights.startsSoon * soonScore +
        weights.languageMatch * langScore +
        weights.seatsAvailable * seatsScore;

      return {
        workshopId: w.id,
        title: w.title,
        score: Math.round(total * 1000) / 1000,
        reasons,
      };
    })
    .sort((a, b) => b.score - a.score);
}
