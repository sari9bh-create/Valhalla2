export interface SectionConfig {
  id: string;
  name: string;
  title: string;
  color: number;
  enabled: boolean;
  thumbnail: string;
  image: string;
}

export interface ChannelConfig {
  id: string;
  name: string;
  webhook: string;
  sectionId: string;
  taskId: string;
  enabled: boolean;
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
  offsetFromGollionStart: number;
  emptyAlertIntervalMinutes: number;
  emptyAlertChannelId: string;
  pool: string[];
  winners: WinnerRecord[];
  lastDrawCycle: number | null;
  emptyCycleStartedAt: string | null;
  lastEmptyAlertAt: string | null;
  thumbnail: string;
  image: string;
  winTemplate: string;
}

export interface GollionMessage {
  id: string;
  taskName: string;
  enabled: boolean;
  offset: number;
  channel: string;
  thumbnail: string;
  image: string;
  text: string;
}

export interface WeeklyMessage {
  id: string;
  taskName: string;
  enabled: boolean;
  days: number[];
  times: string[];
  channel: string;
  thumbnail: string;
  image: string;
  text: string;
}

export interface AppConfig {
  auth: {
    username: string;
    isDefaultCredentials?: boolean;
  };
  gollionStart: string;
  webhooks: Record<string, string>;
  sections: Record<string, SectionConfig>;
  channels: ChannelConfig[];
  allianceHeart: AllianceHeartConfig;
  gollionMessages: GollionMessage[];
  weeklyMessages: WeeklyMessage[];
  sentLog?: Record<string, string>;
}

export interface CronLogEntry {
  type: string;
  id?: string;
  taskName: string;
  sectionId?: string;
  offset?: number;
  ok: boolean;
  error: string | null;
}

export interface CronResponse {
  ok: boolean;
  storageMode: string;
  checkedAt: string;
  sentCount: number;
  errorCount: number;
  logs: CronLogEntry[];
  riyadh?: {
    dayOfWeek: number;
    hhmm: string;
    dateStr: string;
  };
  gollionInfo?: {
    started: boolean;
    cycleIndex: number;
    cycleMinute: number;
    nextCycleInMinutes: number;
  };
  config?: AppConfig;
  error?: string;
}
