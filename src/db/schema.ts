import { relations } from 'drizzle-orm';
import {
  boolean,
  integer,
  index,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uuid: uuid('uuid').defaultRandom().notNull().unique(),
  uid: text('uid').notNull().unique(),
  username: text('username').unique(),
  email: text('email').default('').notNull(),
  displayName: text('display_name').notNull(),
  firstName: text('first_name'),
  lastName: text('last_name'),
  phone: text('phone'),
  passwordHash: text('password_hash'),
  avatarUrl: text('avatar_url'),
  preferredLocale: text('preferred_locale').default('fa').notNull(),
  preferredTheme: text('preferred_theme').default('system').notNull(),
  isSuperAdmin: boolean('is_super_admin').default(false).notNull(),
  platformRole: text('platform_role').default('PARTICIPANT').notNull(),
  platformPermissions: jsonb('platform_permissions').$type<string[]>().default([]).notNull(),
  status: text('status').default('active').notNull(),
  mustChangePassword: boolean('must_change_password').default(false).notNull(),
  failedLoginAttempts: integer('failed_login_attempts').default(0).notNull(),
  lockedUntil: timestamp('locked_until'),
  lastLoginAt: timestamp('last_login_at'),
  adminNotes: text('admin_notes').default('').notNull(),
  mfaSecret: text('mfa_secret'),
  mfaEnabled: boolean('mfa_enabled').default(false).notNull(),
  isGuest: boolean('is_guest').default(false).notNull(),
  guestExpiresAt: timestamp('guest_expires_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const identityProviderAccounts = pgTable('identity_provider_accounts', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  provider: text('provider').notNull(),
  providerSubject: text('provider_subject').notNull(),
  email: text('email'),
  linkedAt: timestamp('linked_at').defaultNow().notNull(),
});

export const plans = pgTable('plans', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  nameFa: text('name_fa').notNull(),
  nameEn: text('name_en').notNull(),
  targetFa: text('target_fa').notNull(),
  targetEn: text('target_en').notNull(),
  descriptionFa: text('description_fa').default('').notNull(),
  descriptionEn: text('description_en').default('').notNull(),
  monthlyToman: integer('monthly_toman').notNull(),
  annualToman: integer('annual_toman').notNull(),
  currency: text('currency').default('TOMAN').notNull(),
  introMonthlyToman: integer('intro_monthly_toman'),
  promoMonthlyToman: integer('promo_monthly_toman'),
  trialDays: integer('trial_days').default(0).notNull(),
  maxParticipants: integer('max_participants').notNull(),
  maxDurationMinutes: integer('max_duration_minutes').notNull(),
  maxConcurrentEvents: integer('max_concurrent_events').default(1).notNull(),
  maxRooms: integer('max_rooms').default(1).notNull(),
  maxMembers: integer('max_members').notNull(),
  recordingAllowed: boolean('recording_allowed').default(false).notNull(),
  storageQuotaMb: integer('storage_quota_mb').default(500).notNull(),
  aiMonthlyCredits: integer('ai_monthly_credits').default(0).notNull(),
  breakoutAllowed: boolean('breakout_allowed').default(false).notNull(),
  whiteboardProAllowed: boolean('whiteboard_pro_allowed').default(false).notNull(),
  apiAllowed: boolean('api_allowed').default(false).notNull(),
  webhooksAllowed: boolean('webhooks_allowed').default(false).notNull(),
  featureFlags: jsonb('feature_flags').$type<Record<string, boolean>>().default({}).notNull(),
  addons: jsonb('addons').$type<string[]>().default([]).notNull(),
  version: integer('version').default(1).notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  isArchived: boolean('is_archived').default(false).notNull(),
});

export const organizations = pgTable('organizations', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  description: text('description').default('').notNull(),
  workspaceType: text('workspace_type').default('personal').notNull(),
  logoUrl: text('logo_url'),
  currencyDisplay: text('currency_display').default('toman').notNull(),
  emergencyDisabled: boolean('emergency_disabled').default(false).notNull(),
  status: text('status').default('active').notNull(),
  customLimits: jsonb('custom_limits')
    .$type<{
      maxMembers?: number;
      maxParticipants?: number;
      storageQuotaMb?: number;
      suspendSessionCreation?: boolean;
      disabledServices?: string[];
    }>()
    .default({})
    .notNull(),
  adminNotes: text('admin_notes').default('').notNull(),
  ownerUserId: integer('owner_user_id')
    .references(() => users.id)
    .notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const roles = pgTable('roles', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id').references(() => organizations.id, {
    onDelete: 'cascade',
  }),
  key: text('key').notNull(),
  nameFa: text('name_fa').notNull(),
  nameEn: text('name_en').notNull(),
  isSystem: boolean('is_system').default(false).notNull(),
  capabilities: jsonb('capabilities').$type<string[]>().default([]).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const organizationMemberships = pgTable('organization_memberships', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
  invitedEmail: text('invited_email').notNull(),
  displayName: text('display_name'),
  phone: text('phone'),
  roleId: uuid('role_id')
    .references(() => roles.id)
    .notNull(),
  tags: jsonb('tags').$type<string[]>().default([]).notNull(),
  status: text('status').default('active').notNull(),
  expiresAt: timestamp('expires_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const sessions = pgTable('sessions', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  hostUserId: integer('host_user_id')
    .references(() => users.id)
    .notNull(),
  title: text('title').notNull(),
  description: text('description').default('').notNull(),
  template: text('template').default('class').notNull(),
  joinPolicy: text('join_policy').default('open_link').notNull(),
  passwordHash: text('password_hash'),
  maxParticipants: integer('max_participants').default(500).notNull(),
  guestEnabled: boolean('guest_enabled').default(true).notNull(),
  publicRegistrationEnabled: boolean('public_registration_enabled').default(false).notNull(),
  scheduledFor: timestamp('scheduled_for'),
  waitingRoomEnabled: boolean('waiting_room_enabled').default(false).notNull(),
  watermarkEnabled: boolean('watermark_enabled').default(false).notNull(),
  privateChatEnabled: boolean('private_chat_enabled').default(false).notNull(),
  enabledTools: jsonb('enabled_tools')
    .$type<Record<string, boolean>>()
    .default({
      whiteboard: true,
      screenShare: true,
      files: true,
      chat: true,
      qa: true,
      polls: true,
      quiz: true,
      breakouts: true,
      reactions: true,
    })
    .notNull(),
  status: text('status').default('active').notNull(),
  activeDocumentAssetId: text('active_document_asset_id'),
  activeDocumentPage: integer('active_document_page').default(0).notNull(),
  activeDocumentView: jsonb('active_document_view').$type<{
    assetId: string | null;
    pageIndex: number;
    zoom: number;
    fitMode: 'fit-page' | 'fit-width' | 'custom';
    viewportX: number;
    viewportY: number;
    updatedAt?: string;
  } | null>().default(null),
  aiConsentEnabled: boolean('ai_consent_enabled').default(false).notNull(),
  aiConsentAt: timestamp('ai_consent_at'),
  startedAt: timestamp('started_at').defaultNow().notNull(),
  endedAt: timestamp('ended_at'),
});

export const sessionParticipants = pgTable('session_participants', {
  id: uuid('id').defaultRandom().primaryKey(),
  sessionId: uuid('session_id')
    .references(() => sessions.id, { onDelete: 'cascade' })
    .notNull(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id').references(() => users.id),
  guestId: text('guest_id'),
  displayName: text('display_name').notNull(),
  role: text('role').default('participant').notNull(),
  roomCapabilities: jsonb('room_capabilities').$type<string[]>().default([]).notNull(),
  status: text('status').default('joined').notNull(),
  handRaised: boolean('hand_raised').default(false).notNull(),
  handRaisedAt: timestamp('hand_raised_at'),
  micMutedByHost: boolean('mic_muted_by_host').default(false).notNull(),
  camDisabledByHost: boolean('cam_disabled_by_host').default(false).notNull(),
  canDrawWhiteboard: boolean('can_draw_whiteboard').default(false).notNull(),
  breakoutRoomId: uuid('breakout_room_id'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const invitations = pgTable('invitations', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  sessionId: uuid('session_id')
    .references(() => sessions.id, { onDelete: 'cascade' })
    .notNull(),
  token: text('token').notNull().unique(),
  recipientName: text('recipient_name'),
  recipientEmail: text('recipient_email'),
  recipientPhone: text('recipient_phone'),
  channel: text('channel').default('link').notNull(),
  deliveryStatus: text('delivery_status').default('sent').notNull(),
  revoked: boolean('revoked').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const attendanceSegments = pgTable('attendance_segments', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  sessionId: uuid('session_id')
    .references(() => sessions.id, { onDelete: 'cascade' })
    .notNull(),
  participantKey: text('participant_key').notNull(),
  displayName: text('display_name').notNull(),
  role: text('role').notNull(),
  isGuest: boolean('is_guest').default(false).notNull(),
  breakoutRoomId: uuid('breakout_room_id'),
  joinedAt: timestamp('joined_at').defaultNow().notNull(),
  leftAt: timestamp('left_at'),
  leaveReason: text('leave_reason'),
});

export const attendanceCorrections = pgTable('attendance_corrections', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  sessionId: uuid('session_id')
    .references(() => sessions.id, { onDelete: 'cascade' })
    .notNull(),
  participantKey: text('participant_key').notNull(),
  deltaSeconds: integer('delta_seconds').notNull(),
  reason: text('reason').notNull(),
  correctedByUserId: integer('corrected_by_user_id')
    .references(() => users.id)
    .notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const breakoutRooms = pgTable('breakout_rooms', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  sessionId: uuid('session_id')
    .references(() => sessions.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  status: text('status').default('open').notNull(),
  helpRequested: boolean('help_requested').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const chatMessages = pgTable('chat_messages', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  sessionId: uuid('session_id')
    .references(() => sessions.id, { onDelete: 'cascade' })
    .notNull(),
  senderKey: text('sender_key').notNull(),
  senderName: text('sender_name').notNull(),
  senderRole: text('sender_role').notNull(),
  recipientKey: text('recipient_key'),
  body: text('body').notNull(),
  deleted: boolean('deleted').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const qaQuestions = pgTable('qa_questions', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  sessionId: uuid('session_id')
    .references(() => sessions.id, { onDelete: 'cascade' })
    .notNull(),
  authorKey: text('author_key').notNull(),
  authorName: text('author_name').notNull(),
  isAnonymous: boolean('is_anonymous').default(false).notNull(),
  questionText: text('question_text').notNull(),
  status: text('status').default('pending').notNull(),
  answerText: text('answer_text'),
  upvotes: integer('upvotes').default(0).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const polls = pgTable('polls', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  sessionId: uuid('session_id')
    .references(() => sessions.id, { onDelete: 'cascade' })
    .notNull(),
  question: text('question').notNull(),
  options: jsonb('options').$type<string[]>().notNull(),
  allowMultiple: boolean('allow_multiple').default(false).notNull(),
  isQuiz: boolean('is_quiz').default(false).notNull(),
  correctOptionIndex: integer('correct_option_index'),
  timerSeconds: integer('timer_seconds'),
  status: text('status').default('open').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const pollResponses = pgTable('poll_responses', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  sessionId: uuid('session_id')
    .references(() => sessions.id, { onDelete: 'cascade' })
    .notNull(),
  pollId: uuid('poll_id')
    .references(() => polls.id, { onDelete: 'cascade' })
    .notNull(),
  respondentKey: text('respondent_key').notNull(),
  respondentName: text('respondent_name').notNull(),
  selectedIndexes: jsonb('selected_indexes').$type<number[]>().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const whiteboardOperations = pgTable('whiteboard_operations', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  sessionId: uuid('session_id')
    .references(() => sessions.id, { onDelete: 'cascade' })
    .notNull(),
  documentAssetId: text('document_asset_id'),
  pageIndex: integer('page_index').default(0).notNull(),
  seq: integer('seq').notNull(),
  objectId: text('object_id').notNull(),
  opType: text('op_type').notNull(),
  authorKey: text('author_key').notNull(),
  payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => ({
  sessionDocumentPageSeqIdx: index('whiteboard_ops_doc_page_seq_idx').on(
    table.sessionId,
    table.documentAssetId,
    table.pageIndex,
    table.seq,
  ),
}));

export const uploadedAssets = pgTable('uploaded_assets', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  sessionId: uuid('session_id').references(() => sessions.id, { onDelete: 'set null' }),
  uploaderUserId: integer('uploader_user_id')
    .references(() => users.id)
    .notNull(),
  filename: text('filename').notNull(),
  mimeType: text('mime_type').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  storageKey: text('storage_key').notNull(),
  visibility: text('visibility').default('private').notNull(),
  allowDownload: boolean('allow_download').default(false).notNull(),
  scanStatus: text('scan_status').default('clean').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const recordings = pgTable('recordings', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  sessionId: uuid('session_id')
    .references(() => sessions.id, { onDelete: 'cascade' })
    .notNull(),
  startedByUserId: integer('started_by_user_id')
    .references(() => users.id)
    .notNull(),
  captureMode: text('capture_mode').default('stage_audio_video').notNull(),
  status: text('status').default('recording').notNull(),
  storageKey: text('storage_key'),
  mimeType: text('mime_type').default('video/mp4').notNull(),
  durationSeconds: integer('duration_seconds').default(0).notNull(),
  sizeBytes: integer('size_bytes').default(0).notNull(),
  failureReason: text('failure_reason'),
  retentionUntil: timestamp('retention_until'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const aiArtifacts = pgTable('ai_artifacts', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  sessionId: uuid('session_id')
    .references(() => sessions.id, { onDelete: 'cascade' })
    .notNull(),
  artifactType: text('artifact_type').notNull(),
  provider: text('provider').default('google_genai').notNull(),
  modelId: text('model_id').notNull(),
  status: text('status').default('ready').notNull(),
  contentJson: jsonb('content_json').$type<Record<string, unknown>>().notNull(),
  errorMessage: text('error_message'),
  createdByUserId: integer('created_by_user_id').references(() => users.id),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const subscriptions = pgTable('subscriptions', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  planId: integer('plan_id')
    .references(() => plans.id)
    .notNull(),
  billingPeriod: text('billing_period').default('monthly').notNull(),
  status: text('status').default('active').notNull(),
  priceSnapshotToman: integer('price_snapshot_toman').default(0).notNull(),
  planVersion: integer('plan_version').default(1).notNull(),
  discountToman: integer('discount_toman').default(0).notNull(),
  promoLabel: text('promo_label'),
  overrideLimits: jsonb('override_limits').$type<Record<string, unknown>>().default({}).notNull(),
  trialEndsAt: timestamp('trial_ends_at'),
  currentPeriodEnd: timestamp('current_period_end'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const payments = pgTable('payments', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  subscriptionId: uuid('subscription_id').references(() => subscriptions.id),
  planId: integer('plan_id')
    .references(() => plans.id)
    .notNull(),
  billingPeriod: text('billing_period').default('monthly').notNull(),
  amountToman: integer('amount_toman').notNull(),
  discountToman: integer('discount_toman').default(0).notNull(),
  couponCode: text('coupon_code'),
  invoiceNumber: text('invoice_number'),
  provider: text('provider').default('sandbox').notNull(),
  gatewayConfigId: text('gateway_config_id'),
  status: text('status').default('pending').notNull(),
  referenceCode: text('reference_code').notNull().unique(),
  refundedToman: integer('refunded_toman').default(0).notNull(),
  refundReason: text('refund_reason'),
  refundedAt: timestamp('refunded_at'),
  metadata: jsonb('metadata').$type<Record<string, unknown>>().default({}).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const apiKeys = pgTable('api_keys', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  keyPrefix: text('key_prefix').notNull(),
  keyHash: text('key_hash').notNull(),
  scopes: jsonb('scopes').$type<string[]>().default([]).notNull(),
  revokedAt: timestamp('revoked_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const webhookEndpoints = pgTable('webhook_endpoints', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  url: text('url').notNull(),
  secretHash: text('secret_hash').notNull(),
  events: jsonb('events').$type<string[]>().default([]).notNull(),
  active: boolean('active').default(true).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const webhookDeliveries = pgTable('webhook_deliveries', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  webhookId: uuid('webhook_id')
    .references(() => webhookEndpoints.id, { onDelete: 'cascade' })
    .notNull(),
  eventType: text('event_type').notNull(),
  payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
  statusCode: integer('status_code').default(200).notNull(),
  attempts: integer('attempts').default(1).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const auditEvents = pgTable('audit_events', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id').references(() => organizations.id, {
    onDelete: 'cascade',
  }),
  sessionId: uuid('session_id').references(() => sessions.id, { onDelete: 'set null' }),
  actorUserId: integer('actor_user_id').references(() => users.id),
  actorEmail: text('actor_email'),
  action: text('action').notNull(),
  targetType: text('target_type').notNull(),
  targetId: text('target_id'),
  metadata: jsonb('metadata').$type<Record<string, unknown>>().default({}).notNull(),
  correlationId: text('correlation_id').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const helpFeedback = pgTable('help_feedback', {
  id: serial('id').primaryKey(),
  articleId: text('article_id').notNull(),
  helpful: boolean('helpful').notNull(),
  locale: text('locale').default('fa').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const contactInquiries = pgTable('contact_inquiries', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull(),
  organization: text('organization').default('').notNull(),
  message: text('message').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const webinarTickets = pgTable('webinar_tickets', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  sessionId: uuid('session_id')
    .references(() => sessions.id, { onDelete: 'cascade' })
    .notNull(),
  titleFa: text('title_fa').notNull(),
  titleEn: text('title_en').default('').notNull(),
  descriptionFa: text('description_fa').default('').notNull(),
  descriptionEn: text('description_en').default('').notNull(),
  priceToman: integer('price_toman').default(0).notNull(),
  capacity: integer('capacity'),
  soldCount: integer('sold_count').default(0).notNull(),
  salesStartAt: timestamp('sales_start_at'),
  salesEndAt: timestamp('sales_end_at'),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const webinarCoupons = pgTable('webinar_coupons', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  sessionId: uuid('session_id')
    .references(() => sessions.id, { onDelete: 'cascade' })
    .notNull(),
  code: text('code').notNull(),
  discountType: text('discount_type').default('percent').notNull(),
  discountValue: integer('discount_value').notNull(),
  maxUses: integer('max_uses').default(100).notNull(),
  usedCount: integer('used_count').default(0).notNull(),
  active: boolean('active').default(true).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const webinarRegistrations = pgTable('webinar_registrations', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  sessionId: uuid('session_id')
    .references(() => sessions.id, { onDelete: 'cascade' })
    .notNull(),
  ticketId: uuid('ticket_id')
    .references(() => webinarTickets.id, { onDelete: 'cascade' })
    .notNull(),
  couponCode: text('coupon_code'),
  fullName: text('full_name').notNull(),
  email: text('email').default('').notNull(),
  phone: text('phone').default('').notNull(),
  organizationName: text('organization_name').default('').notNull(),
  quantity: integer('quantity').default(1).notNull(),
  unitPriceToman: integer('unit_price_toman').default(0).notNull(),
  discountToman: integer('discount_toman').default(0).notNull(),
  totalPaidToman: integer('total_paid_toman').default(0).notNull(),
  paymentStatus: text('payment_status').default('pending').notNull(),
  paymentRef: text('payment_ref').notNull().unique(),
  ticketCode: text('ticket_code').notNull().unique(),
  checkinStatus: text('checkin_status').default('registered').notNull(),
  registeredAt: timestamp('registered_at').defaultNow().notNull(),
  paidAt: timestamp('paid_at'),
});

export const userSessions = pgTable('user_sessions', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  isGuest: boolean('is_guest').default(false).notNull(),
  rememberMe: boolean('remember_me').default(false).notNull(),
  userAgent: text('user_agent').default('').notNull(),
  ipAddress: text('ip_address').default('').notNull(),
  expiresAt: timestamp('expires_at').notNull(),
  lastActiveAt: timestamp('last_active_at').defaultNow().notNull(),
  revokedAt: timestamp('revoked_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const passwordResetTokens = pgTable('password_reset_tokens', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: timestamp('expires_at').notNull(),
  usedAt: timestamp('used_at'),
  createdByAdminId: integer('created_by_admin_id').references(() => users.id),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const platformSettings = pgTable('platform_settings', {
  id: integer('id').primaryKey(),
  identity: jsonb('identity')
    .$type<{
      productName: string;
      descriptionFa: string;
      descriptionEn: string;
      supportEmail: string;
      supportPhone: string;
      defaultTheme: 'light' | 'dark' | 'system';
      defaultLocale: 'fa' | 'en';
    }>()
    .notNull(),
  registration: jsonb('registration')
    .$type<{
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
    }>()
    .notNull(),
  limits: jsonb('limits')
    .$type<{
      maxParticipantsPerEvent: number;
      defaultEventMaxParticipants: number;
      maxOrgsPerUser: number;
      defaultStorageQuotaMb: number;
      maxConcurrentSessions: number;
      apiRateLimitPerMin: number;
    }>()
    .notNull(),
  featureFlags: jsonb('feature_flags')
    .$type<{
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
    }>()
    .notNull(),
  paymentGateways: jsonb('payment_gateways')
    .$type<{
      activeProvider: 'sandbox' | 'zarinpal' | 'idpay' | 'custom_iran_psp';
      currency: 'TOMAN' | 'IRR';
      refundsSupported: boolean;
      merchantLabel: string;
    }>()
    .notNull(),
  bootstrapCompleted: boolean('bootstrap_completed').default(false).notNull(),
  updatedByUserId: integer('updated_by_user_id').references(() => users.id),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const planPriceVersions = pgTable('plan_price_versions', {
  id: uuid('id').defaultRandom().primaryKey(),
  planId: integer('plan_id')
    .references(() => plans.id, { onDelete: 'cascade' })
    .notNull(),
  version: integer('version').notNull(),
  monthlyToman: integer('monthly_toman').notNull(),
  annualToman: integer('annual_toman').notNull(),
  currency: text('currency').default('TOMAN').notNull(),
  changedByUserId: integer('changed_by_user_id').references(() => users.id),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const subscriptionHistory = pgTable('subscription_history', {
  id: uuid('id').defaultRandom().primaryKey(),
  subscriptionId: uuid('subscription_id').references(() => subscriptions.id, { onDelete: 'set null' }),
  organizationId: uuid('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  action: text('action').notNull(),
  fromPlanId: integer('from_plan_id').references(() => plans.id),
  toPlanId: integer('to_plan_id').references(() => plans.id),
  actorUserId: integer('actor_user_id').references(() => users.id),
  notes: text('notes').default('').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const platformCoupons = pgTable('platform_coupons', {
  id: uuid('id').defaultRandom().primaryKey(),
  code: text('code').notNull().unique(),
  discountType: text('discount_type').default('percent').notNull(),
  discountValue: integer('discount_value').notNull(),
  startsAt: timestamp('starts_at'),
  expiresAt: timestamp('expires_at'),
  maxUses: integer('max_uses').default(100).notNull(),
  perUserLimit: integer('per_user_limit').default(1).notNull(),
  perOrgLimit: integer('per_org_limit').default(1).notNull(),
  usedCount: integer('used_count').default(0).notNull(),
  allowedPlanSlugs: jsonb('allowed_plan_slugs').$type<string[]>().default([]).notNull(),
  active: boolean('active').default(true).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const platformCouponRedemptions = pgTable('platform_coupon_redemptions', {
  id: uuid('id').defaultRandom().primaryKey(),
  couponId: uuid('coupon_id')
    .references(() => platformCoupons.id, { onDelete: 'cascade' })
    .notNull(),
  organizationId: uuid('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  paymentId: uuid('payment_id').references(() => payments.id, { onDelete: 'set null' }),
  discountToman: integer('discount_toman').default(0).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const securityEvents = pgTable('security_events', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  username: text('username'),
  eventType: text('event_type').notNull(),
  severity: text('severity').default('info').notNull(),
  ipAddress: text('ip_address').default('').notNull(),
  userAgent: text('user_agent').default('').notNull(),
  details: jsonb('details').$type<Record<string, unknown>>().default({}).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const announcements = pgTable('announcements', {
  id: uuid('id').defaultRandom().primaryKey(),
  titleFa: text('title_fa').notNull(),
  titleEn: text('title_en').default('').notNull(),
  bodyFa: text('body_fa').notNull(),
  bodyEn: text('body_en').default('').notNull(),
  audience: text('audience').default('all').notNull(),
  targetOrgIds: jsonb('target_org_ids').$type<string[]>().default([]).notNull(),
  targetPlanSlugs: jsonb('target_plan_slugs').$type<string[]>().default([]).notNull(),
  status: text('status').default('draft').notNull(),
  scheduledAt: timestamp('scheduled_at'),
  expiresAt: timestamp('expires_at'),
  createdByUserId: integer('created_by_user_id').references(() => users.id),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const supportRecords = pgTable('support_records', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  organizationId: uuid('organization_id').references(() => organizations.id, { onDelete: 'set null' }),
  category: text('category').default('technical').notNull(),
  priority: text('priority').default('normal').notNull(),
  status: text('status').default('open').notNull(),
  subject: text('subject').notNull(),
  description: text('description').default('').notNull(),
  assignedAdminId: integer('assigned_admin_id').references(() => users.id),
  resolutionNotes: text('resolution_notes').default('').notNull(),
  internalNotes: text('internal_notes').default('').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many }) => ({
  memberships: many(organizationMemberships),
  ownedOrganizations: many(organizations),
  sessions: many(userSessions),
}));

export const organizationsRelations = relations(organizations, ({ many }) => ({
  memberships: many(organizationMemberships),
  roles: many(roles),
  sessions: many(sessions),
  subscriptions: many(subscriptions),
}));
