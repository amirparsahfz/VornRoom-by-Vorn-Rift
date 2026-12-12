import type { Capability, PlatformPermission, PlatformRole, SessionTemplate } from './capabilities.ts';

export type JoinPolicy = 'open_link' | 'invite_only' | 'password' | 'authenticated' | 'host_approval';

export type UserAccountStatus = 'active' | 'suspended' | 'locked' | 'deactivated' | 'deleted';

export interface UserProfile {
  id: number;
  uuid: string;
  uid: string;
  username: string | null;
  email: string;
  displayName: string;
  firstName?: string | null;
  lastName?: string | null;
  phone?: string | null;
  avatarUrl: string | null;
  preferredLocale: 'fa' | 'en';
  preferredTheme: 'light' | 'dark' | 'system';
  isSuperAdmin: boolean;
  platformRole: PlatformRole;
  platformPermissions: PlatformPermission[];
  status: UserAccountStatus;
  mustChangePassword?: boolean;
  mfaEnabled?: boolean;
  isGuest?: boolean;
  guestExpiresAt?: string | null;
  lastLoginAt?: string | null;
  createdAt?: string;
}

export interface UserSessionRecord {
  id: string;
  userId: number;
  isGuest: boolean;
  rememberMe: boolean;
  userAgent: string;
  ipAddress: string;
  expiresAt: string;
  lastActiveAt: string;
  revokedAt: string | null;
  createdAt: string;
  isCurrent?: boolean;
}

export interface PlatformFeatureFlags {
  registration: boolean;
  guestMode: boolean;
  aiFeatures: boolean;
  recording: boolean;
  breakoutRooms: boolean;
  advancedAnalytics: boolean;
  apiAccess: boolean;
  webhooks: boolean;
  organizations: boolean;
  promotions: boolean;
}

export interface PlatformSettingsRecord {
  identity: {
    productName: string;
    descriptionFa: string;
    descriptionEn: string;
    supportEmail: string;
    supportPhone: string;
    defaultTheme: 'light' | 'dark' | 'system';
    defaultLocale: 'fa' | 'en';
  };
  registration: {
    allowRegistration: boolean;
    allowGuestMode: boolean;
    allowOptionalGoogleOAuth: boolean;
    minUsernameLength: number;
    minPasswordLength: number;
    requireStrongPassword: boolean;
    sessionTtlHours: number;
    rememberMeDays: number;
    maxFailedLogins: number;
    lockoutMinutes: number;
  };
  limits: {
    maxParticipantsPerEvent: number;
    defaultEventMaxParticipants: number;
    maxOrgsPerUser: number;
    defaultStorageQuotaMb: number;
    maxConcurrentSessions: number;
    apiRateLimitPerMin: number;
  };
  featureFlags: PlatformFeatureFlags;
  paymentGateways: {
    activeProvider: 'sandbox' | 'zarinpal' | 'idpay' | 'custom_iran_psp';
    currency: 'TOMAN' | 'IRR';
    refundsSupported: boolean;
    merchantLabel: string;
  };
  bootstrapCompleted: boolean;
}

export interface AnnouncementItem {
  id: string;
  titleFa: string;
  titleEn: string;
  bodyFa: string;
  bodyEn: string;
  audience: 'all' | 'organizations' | 'plans';
  targetOrgIds: string[];
  targetPlanSlugs: string[];
  status: 'draft' | 'scheduled' | 'published' | 'archived';
  scheduledAt: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export interface OrganizationSummary {
  id: string;
  name: string;
  slug: string;
  description?: string;
  workspaceType: 'personal' | 'institute';
  logoUrl: string | null;
  currencyDisplay: string;
  emergencyDisabled: boolean;
  status?: 'active' | 'suspended' | 'archived';
  roleKey: string;
  roleNameFa: string;
  roleNameEn: string;
  capabilities: Capability[];
  planSlug: string;
  planNameFa: string;
  planNameEn: string;
}

export interface PlanRecord {
  id: number;
  slug: string;
  nameFa: string;
  nameEn: string;
  targetFa: string;
  targetEn: string;
  descriptionFa?: string;
  descriptionEn?: string;
  monthlyToman: number;
  annualToman: number;
  currency?: string;
  introMonthlyToman?: number | null;
  promoMonthlyToman?: number | null;
  trialDays?: number;
  maxParticipants: number;
  maxDurationMinutes: number;
  maxConcurrentEvents?: number;
  maxRooms?: number;
  maxMembers: number;
  recordingAllowed: boolean;
  storageQuotaMb: number;
  aiMonthlyCredits: number;
  breakoutAllowed: boolean;
  whiteboardProAllowed: boolean;
  apiAllowed?: boolean;
  webhooksAllowed?: boolean;
  featureFlags?: Record<string, boolean>;
  addons?: string[];
  version?: number;
  isActive?: boolean;
  isArchived?: boolean;
}

export interface SessionRecord {
  id: string;
  organizationId: string;
  title: string;
  description: string;
  template: SessionTemplate;
  joinPolicy: JoinPolicy;
  maxParticipants: number;
  guestEnabled: boolean;
  publicRegistrationEnabled: boolean;
  waitingRoomEnabled: boolean;
  watermarkEnabled: boolean;
  privateChatEnabled: boolean;
  enabledTools: Record<string, boolean>;
  status: 'active' | 'closed';
  aiConsentEnabled: boolean;
  activeDocumentAssetId?: string | null;
  activeDocumentPage?: number;
  activeDocumentView?: PresenterDocumentView | null;
  startedAt: string;
  endedAt: string | null;
  scheduledFor?: string | null;
  participantCount?: number;
  registrationCount?: number;
}

export type PdfFitMode = 'fit-page' | 'fit-width' | 'custom';
export type DocumentViewMode = 'follow' | 'independent';

export interface PresenterDocumentView {
  assetId: string | null;
  pageIndex: number;
  zoom: number;
  fitMode: PdfFitMode;
  viewportX: number;
  viewportY: number;
  updatedAt?: string;
}

export interface WebinarTicketTier {
  id: string;
  organizationId: string;
  sessionId: string;
  titleFa: string;
  titleEn: string;
  descriptionFa: string;
  descriptionEn: string;
  priceToman: number;
  capacity: number | null;
  soldCount: number;
  salesStartAt: string | null;
  salesEndAt: string | null;
  isActive: boolean;
  remainingSeats?: number | null;
}

export interface WebinarCouponRecord {
  id: string;
  organizationId: string;
  sessionId: string;
  code: string;
  discountType: 'percent' | 'fixed_toman';
  discountValue: number;
  maxUses: number;
  usedCount: number;
  active: boolean;
}

export interface WebinarRegistrationRecord {
  id: string;
  organizationId: string;
  sessionId: string;
  ticketId: string;
  ticketTitleFa?: string;
  ticketTitleEn?: string;
  couponCode: string | null;
  fullName: string;
  email: string;
  phone: string;
  organizationName: string;
  quantity: number;
  unitPriceToman: number;
  discountToman: number;
  totalPaidToman: number;
  paymentStatus: 'free' | 'pending' | 'paid' | 'failed' | 'refunded' | 'cancelled';
  paymentRef: string;
  ticketCode: string;
  checkinStatus: 'registered' | 'checked_in';
  registeredAt: string;
  paidAt: string | null;
}

export interface PublicWebinarItem {
  id: string;
  title: string;
  description: string;
  template: SessionTemplate;
  joinPolicy: JoinPolicy;
  maxParticipants: number;
  status: 'active' | 'closed';
  startedAt: string;
  scheduledFor: string | null;
  orgName: string;
  orgLogoUrl: string | null;
  tickets: WebinarTicketTier[];
  registeredCount: number;
}

export const DISCONNECT_GRACE_MS = 15_000;

export interface RoomParticipant {
  id: string;
  participantKey: string;
  roomSessionId?: string;
  connGen?: number;
  displayName: string;
  role: 'host' | 'moderator' | 'participant' | 'guest';
  status: 'waiting' | 'joined' | 'left' | 'removed' | 'banned';
  connectionStatus?: 'connected' | 'reconnecting' | 'offline';
  handRaised: boolean;
  micMutedByHost: boolean;
  camDisabledByHost: boolean;
  canDrawWhiteboard: boolean;
  breakoutRoomId: string | null;
  isOnline?: boolean;
  audioEnabled?: boolean;
  videoEnabled?: boolean;
  screenSharing?: boolean;
}

export interface WhiteboardOp {
  id?: string;
  documentAssetId?: string | null;
  pageIndex: number;
  seq: number;
  objectId: string;
  opType: 'add' | 'update' | 'delete' | 'clear_page' | 'set_grid' | 'set_backdrop';
  authorKey: string;
  payload: Record<string, unknown>;
}

export interface WhiteboardLaserState {
  documentAssetId?: string | null;
  authorKey: string;
  displayName: string;
  pageIndex: number;
  x: number;
  y: number;
  active: boolean;
}

export interface WhiteboardDraftState {
  documentAssetId?: string | null;
  authorKey: string;
  pageIndex: number;
  objectId: string;
  shape: Record<string, unknown> | null;
}

export interface ChatMsg {
  id: string;
  senderKey: string;
  senderName: string;
  senderRole: string;
  recipientKey: string | null;
  body: string;
  deleted: boolean;
  createdAt: string;
}

export interface QaItem {
  id: string;
  authorKey: string;
  authorName: string;
  isAnonymous: boolean;
  questionText: string;
  status: 'pending' | 'approved' | 'answered' | 'dismissed';
  answerText: string | null;
  upvotes: number;
  createdAt: string;
}

export interface PollItem {
  id: string;
  question: string;
  options: string[];
  allowMultiple: boolean;
  isQuiz: boolean;
  correctOptionIndex: number | null;
  timerSeconds: number | null;
  status: 'open' | 'closed';
  counts: number[];
  totalResponses: number;
  mySelection?: number[];
}

export interface BreakoutRoomItem {
  id: string;
  name: string;
  status: 'open' | 'closed';
  helpRequested: boolean;
}

export interface AttendanceRow {
  participantKey: string;
  displayName: string;
  role: string;
  isGuest: boolean;
  firstJoinedAt: string;
  lastLeftAt: string | null;
  rawDurationSeconds: number;
  correctionSeconds: number;
  finalDurationSeconds: number;
  reconnectCount: number;
  segments: {
    id: string;
    joinedAt: string;
    leftAt: string | null;
    leaveReason: string | null;
    breakoutRoomId: string | null;
  }[];
  corrections: {
    id: string;
    deltaSeconds: number;
    reason: string;
    createdAt: string;
  }[];
}
