export const TOUR_REPLAY_EVENT = 'kv-tour';

export function replayTour(): void {
  window.dispatchEvent(new Event(TOUR_REPLAY_EVENT));
}
