export type UserRole = "admin" | "secondary_admin" | "member";
export type DashboardLang = "ar" | "en" | "ru";
export type DashboardTheme = "dark" | "light" | "feminine";

export interface UserPermissions {
  fullAccess: boolean;
  canInviteUsers: boolean;
  canManageSupervisors: boolean;
  canRunCheck: boolean;
  canManageSectionsReview: boolean;
}

export type ReviewStatus = "approved" | "reviewed" | "pending_review" | "rejected";

export interface PendingMessageEdit {
  taskName: string;
  text: string;
  sourceLang?: "ar" | "en" | "ru";
  autoTranslate?: boolean;
  needsTranslation?: boolean;
  translations?: TrilingualTranslations;
  editedBy?: string;
  editedByName?: string;
  editedAt?: string;
}

export interface ReviewAlertItem {
  id: string;
  itemType: "weekly" | "gollion" | "heart_win" | "heart_empty";
  messageId: string;
  sectionId: string;
  sectionName: string;
  taskName: string;
  editedBy: string;
  editedByName: string;
  editedAt: string;
  status: "unread" | "resolved";
  resolvedAt?: string;
  resolvedByName?: string;
}

export interface BadgeDisplayConfig {
  showRankIcon: boolean;
  showTitle: boolean;
  showColoredCard: boolean;
  showSectionIcons: boolean;
  showSectionNames: boolean;
}

export type MemberRankId =
  | "shield"
  | "shield_check"
  | "shield_plus"
  | "shield_half"
  | "crown"
  | "castle"
  | "key"
  | "flag"
  | "star"
  | "sparkles"
  | "sparkle"
  | "sun"
  | "moon"
  | "gem"
  | "diamond"
  | "award"
  | "medal"
  | "trophy"
  | "swords"
  | "sword"
  | "axe"
  | "flame"
  | "zap"
  | "crosshair"
  | "flower"
  | "rose"
  | "heart"
  | "feather"
  | "leaf"
  | "snowflake"
  | "bird"
  | "rocket";

export type SectionIconId =
  | "swords"
  | "sword"
  | "shield"
  | "shield_check"
  | "shield_plus"
  | "shield_half"
  | "crown"
  | "castle"
  | "flag"
  | "star"
  | "sparkles"
  | "sparkle"
  | "sun"
  | "moon"
  | "flame"
  | "trophy"
  | "medal"
  | "award"
  | "gem"
  | "diamond"
  | "zap"
  | "crosshair"
  | "target"
  | "axe"
  | "hammer"
  | "heart"
  | "flower"
  | "rose"
  | "feather"
  | "leaf"
  | "snowflake"
  | "bird"
  | "rocket"
  | "bell"
  | "compass"
  | "anchor";

export interface UserPublic {
  id: string;
  role: UserRole;
  name: string;
  title?: string;
  titleColor?: string;
  username: string;
  email: string;
  avatar?: string;
  nameColor?: string;
  badgeDisplay?: BadgeDisplayConfig;
  rank?: MemberRankId;
  assignedSections?: string[];
  permissions?: UserPermissions;
  enabled: boolean;
  invitedBy?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface AuditLogEntry {
  id: string;
  at: string;
  riyadhTime: string;
  actorId: string;
  actorName: string;
  actorUsername: string;
  actorRole: string;
  action: string;
  details: string;
}

export interface SiteSnapshotMeta {
  savedAt: string | null;
  savedBy: string;
}

export interface TranslationEntry {
  title: string;
  text: string;
}

export interface TrilingualTranslations {
  ar: TranslationEntry;
  en: TranslationEntry;
  ru: TranslationEntry;
}

export interface SectionConfig {
  id: string;
  name: string;
  title: string;
  icon?: SectionIconId;
  color: number;
  enabled: boolean;
  thumbnail: string;
  image: string;
  defaultThumbnail?: string;
  defaultImage?: string;
  defaultImagesConfirmed?: boolean;
  createdBy?: string;
  translationApiKey?: string;
  hasTranslationApiKey?: boolean;
  autoTranslate?: boolean;
  sourceLang?: "ar" | "en" | "ru";
  needsTranslation?: boolean;
  translations?: TrilingualTranslations;
}

export interface ChannelConfig {
  id: string;
  name: string;
  webhook: string;
  sectionId: string;
  taskId: string;
  enabled: boolean;
  createdBy?: string;
  autoTranslate?: boolean;
  sourceLang?: "ar" | "en" | "ru";
  needsTranslation?: boolean;
  translations?: TrilingualTranslations;
}

export interface WinnerRecord {
  id: string;
  name: string;
  drawnAt: string;
  cycleIndex: number | null;
  manual?: boolean;
  sentToDiscord?: boolean;
}

export interface AllianceHeartConfig {
  enabled: boolean;
  cycleDay: 1 | 2;
  drawTime: string;
  emptyAlertIntervalMinutes: number;
  emptyAlertChannelId: string;
  pool: string[];
  winners: WinnerRecord[];
  cycleWinners?: string[];
  lastDrawCycle: number | null;
  emptyCycleStartedAt: string | null;
  lastEmptyAlertAt: string | null;
  thumbnail: string;
  image: string;
  defaultThumbnail?: string;
  defaultImage?: string;
  defaultImagesConfirmed?: boolean;
  winTemplate: string;
  winAutoTranslate?: boolean;
  winReviewStatus?: ReviewStatus;
  winPendingEdit?: PendingMessageEdit | null;
  winReviewedByName?: string;
  winReviewedAt?: string;
  winReviewNote?: string;
  sourceLang?: "ar" | "en" | "ru";
  needsTranslation?: boolean;
  translations?: TrilingualTranslations;
  emptyAlertTitle?: string;
  emptyAlertTemplate?: string;
  emptyAlertAutoTranslate?: boolean;
  emptyAlertReviewStatus?: ReviewStatus;
  emptyAlertPendingEdit?: PendingMessageEdit | null;
  emptyAlertReviewedByName?: string;
  emptyAlertReviewedAt?: string;
  emptyAlertReviewNote?: string;
  emptyAlertSourceLang?: "ar" | "en" | "ru";
  emptyAlertNeedsTranslation?: boolean;
  emptyAlertTranslations?: TrilingualTranslations;
}

export interface BaseScheduledMessage {
  id: string;
  taskName: string;
  enabled: boolean;
  times: string[];
  channel: string;
  taskType?: "individual" | "standard";
  color?: number;
  thumbnail: string;
  image: string;
  defaultThumbnail?: string;
  defaultImage?: string;
  defaultImagesConfirmed?: boolean;
  text: string;
  sourceLang?: "ar" | "en" | "ru";
  translations?: TrilingualTranslations;
  needsTranslation?: boolean;
  autoTranslate?: boolean;
  reviewStatus?: ReviewStatus;
  pendingInitialReview?: boolean;
  pendingEdit?: PendingMessageEdit | null;
  reviewedBy?: string;
  reviewedByName?: string;
  reviewedAt?: string;
  reviewNote?: string;
  lastSentAt?: string | null;
  nextSendAt?: string | null;
}

export interface GollionMessage extends BaseScheduledMessage {
  cycleDay: 1 | 2;
}

export interface WeeklyMessage extends BaseScheduledMessage {
  days: number[];
}

export interface AppConfig {
  siteName?: string;
  siteTranslationApiKey?: string;
  hasGlobalTranslationKey?: boolean;
  reviewAlertChannelId?: string;
  reviewAlerts?: ReviewAlertItem[];
  reviewDispatchState?: {
    firstPendingEventAt: string | null;
    lastPendingEventAt: string | null;
    lastDiscordAlertAt: string | null;
  };
  currentUser?: UserPublic | null;
  users?: UserPublic[];
  auth: {
    username: string;
    isDefaultCredentials?: boolean;
  };
  gollionAnchorDate: string;
  webhooks: Record<string, string>;
  sections: Record<string, SectionConfig>;
  channels: ChannelConfig[];
  allianceHeart: AllianceHeartConfig;
  gollionMessages: GollionMessage[];
  weeklyMessages: WeeklyMessage[];
  sentLog?: Record<string, string>;
  auditLog?: AuditLogEntry[];
  siteSnapshotMeta?: SiteSnapshotMeta | null;
}

export interface CronLogEntry {
  type: string;
  id?: string;
  taskName: string;
  sectionId?: string;
  cycleDay?: number;
  ok: boolean;
  error: string | null;
}

export interface CronPingEntry {
  at: string;
  ok: boolean;
  status: number;
  source: "external" | "manual";
  sentCount?: number;
  errorCount?: number;
  riyadhHhmm?: string;
  error?: string | null;
}

export interface CronPingStatus {
  external: CronPingEntry | null;
  manual: CronPingEntry | null;
}

export interface CronResponse {
  ok: boolean;
  storageMode: string;
  checkedAt: string;
  sentCount: number;
  errorCount: number;
  logs: CronLogEntry[];
  cronPing?: CronPingStatus;
  riyadh?: {
    dayOfWeek: number;
    hhmm: string;
    dateStr: string;
  };
  gollionInfo?: {
    started: boolean;
    cycleIndex: number;
    cycleDay: number;
    daysUntilStart: number;
  };
  config?: AppConfig;
  error?: string;
}
