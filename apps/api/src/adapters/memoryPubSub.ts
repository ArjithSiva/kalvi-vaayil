import { EventEmitter } from 'node:events';
import type { PubSubHandler, PubSubPort } from '../ports/pubSub.js';

export class MemoryPubSubAdapter implements PubSubPort {
  private readonly emitter = new EventEmitter();

  async publish(channel: string, message: string): Promise<void> {
    this.emitter.emit(channel, message);
  }

  subscribe(channel: string, handler: PubSubHandler): () => void {
    this.emitter.on(channel, handler);
    return () => {
      this.emitter.off(channel, handler);
    };
  }
}
