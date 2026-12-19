export type PubSubHandler = (message: string) => void;

export interface PubSubPort {
  publish(channel: string, message: string): Promise<void>;
  subscribe(channel: string, handler: PubSubHandler): () => void;
}
