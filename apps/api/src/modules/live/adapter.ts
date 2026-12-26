import {
  AccessToken,
  RoomServiceClient,
  WebhookReceiver,
  type WebhookEvent,
} from 'livekit-server-sdk';
import { isLiveKitConfigured, type AppConfig } from '../../config/env.js';
import { tracked } from '../system/serviceStatus.js';

export interface MintTokenInput {
  roomName: string;
  identity: string;
  name: string;
  isHost: boolean;
}

export interface RoomParticipantInfo {
  identity: string;
}

export interface LiveKitPort {
  isConfigured(): boolean;
  getServerUrl(): string;
  mintToken(input: MintTokenInput): Promise<string>;
  getRoomSummary(roomName: string): Promise<{ active: boolean; participantCount: number }>;
  listParticipants(roomName: string): Promise<RoomParticipantInfo[]>;
  deleteRoom(roomName: string): Promise<void>;
  verifyWebhook(rawBody: string, authHeader: string): Promise<WebhookEvent>;
}

/** RoomServiceClient requires http(s):// while browser WebRTC clients use ws(s)://. */
export function normalizeRoomServiceUrl(livekitUrl: string): string {
  const trimmed = livekitUrl.trim();
  if (trimmed.startsWith('wss://')) return `https://${trimmed.slice('wss://'.length)}`;
  if (trimmed.startsWith('ws://')) return `http://${trimmed.slice('ws://'.length)}`;
  return trimmed;
}

export class SdkLiveKitAdapter implements LiveKitPort {
  private readonly url: string;
  private readonly apiKey: string;
  private readonly apiSecret: string;
  private readonly roomService: RoomServiceClient | null;
  private readonly webhookReceiver: WebhookReceiver | null;

  constructor(config: Pick<AppConfig, 'LIVEKIT_URL' | 'LIVEKIT_API_KEY' | 'LIVEKIT_API_SECRET'>) {
    this.url = config.LIVEKIT_URL?.trim() ?? '';
    this.apiKey = config.LIVEKIT_API_KEY?.trim() ?? '';
    this.apiSecret = config.LIVEKIT_API_SECRET?.trim() ?? '';

    if (isLiveKitConfigured(config as AppConfig)) {
      this.roomService = new RoomServiceClient(
        normalizeRoomServiceUrl(this.url),
        this.apiKey,
        this.apiSecret,
      );
      this.webhookReceiver = new WebhookReceiver(this.apiKey, this.apiSecret);
    } else {
      this.roomService = null;
      this.webhookReceiver = null;
    }
  }

  isConfigured(): boolean {
    return Boolean(this.roomService && this.webhookReceiver && this.url);
  }

  getServerUrl(): string {
    return this.url;
  }

  async mintToken(input: MintTokenInput): Promise<string> {
    if (!this.isConfigured()) {
      throw new Error('LiveKit is not configured');
    }
    const token = new AccessToken(this.apiKey, this.apiSecret, {
      identity: input.identity,
      name: input.name,
      ttl: '4h',
    });
    token.addGrant({
      room: input.roomName,
      roomJoin: true,
      roomAdmin: input.isHost,
      canPublish: true,
      canSubscribe: true,
      canPublishData: true,
      // Strictly for UI-only state such as { handRaised: boolean }; never trusted for permissions.
      canUpdateOwnMetadata: true,
    });
    return token.toJwt();
  }

  async getRoomSummary(roomName: string): Promise<{ active: boolean; participantCount: number }> {
    if (!this.roomService) return { active: false, participantCount: 0 };
    try {
      const rooms = await tracked('livekit', () => this.roomService!.listRooms([roomName]));
      const room = rooms.find((r) => r.name === roomName);
      if (!room) return { active: false, participantCount: 0 };
      return { active: true, participantCount: room.numParticipants };
    } catch {
      return { active: false, participantCount: 0 };
    }
  }

  async listParticipants(roomName: string): Promise<RoomParticipantInfo[]> {
    if (!this.roomService) return [];
    try {
      const participants = await tracked('livekit', () =>
        this.roomService!.listParticipants(roomName),
      );
      return participants.map((p) => ({ identity: p.identity }));
    } catch {
      return [];
    }
  }

  async deleteRoom(roomName: string): Promise<void> {
    if (!this.roomService) return;
    try {
      await tracked('livekit', () => this.roomService!.deleteRoom(roomName));
    } catch {
      // Room may already be closed/empty when host ends class.
    }
  }

  async verifyWebhook(rawBody: string, authHeader: string): Promise<WebhookEvent> {
    if (!this.webhookReceiver) {
      throw new Error('LiveKit is not configured');
    }
    return this.webhookReceiver.receive(rawBody, authHeader);
  }
}
