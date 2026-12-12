export type SidePanel = 'participants' | 'chat' | 'qa' | 'polls' | 'files' | 'breakouts' | 'ai' | null;
export type StageTab = 'video' | 'whiteboard' | 'file';

export interface RoomInfo {
  id: string;
  title: string;
  description: string;
  template: 'class' | 'webinar' | 'meeting' | 'hybrid';
  joinPolicy: string;
  maxParticipants: number;
  guestEnabled: boolean;
  publicRegistrationEnabled: boolean;
  waitingRoomEnabled: boolean;
  status: string;
  orgName: string;
  orgLogoUrl: string | null;
  orgDisabled: boolean;
  hasTickets?: boolean;
}

export interface RoomAsset {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  visibility: string;
  allowDownload: boolean;
}

export interface AiArtifactRecord {
  id: string;
  artifactType: string;
  modelId: string;
  status: string;
  contentJson: Record<string, unknown>;
  createdAt: string;
}

export interface FloatingReaction {
  id: string;
  senderName: string;
  emoji: string;
}
