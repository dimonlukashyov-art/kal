export type AccessKeyRole = 'moderator' | 'rp_admin' | 'universal';
export type PunishmentType = 'mute' | 'warn' | 'ban' | 'unmute' | 'unwarn';
export type PunishmentSource = 'bot' | 'miniapp' | 'iris_tg';
export type AntiFraudStatus = 'pending_10m' | 'verified' | 'rejected_early_unmute' | 'na';
export type RpRequestStatus = 'pending' | 'approved' | 'rejected';

export interface HostRankInfo {
  rank: number;
  title: string;
  cost: number;
  tag: string;
}

export interface ModRankInfo {
  rank: number;
  title: string;
  neededMutes: number;
}

export interface MemberUser {
  userId: number;
  username: string | null;
  name: string;
  points: number;
  totalRp: number;
  hostRank: number;
  hostTitle: string | null;
  mutes: number;
  modRank: number;
  modTitle: string | null;
  tagTitle: string | null;
  activeWarns: number;
  isAdmin: boolean;
  isOwner: boolean;
  isMutedNow: boolean;
  activeMuteUntil: number | null;
  updatedAt: number;
}

export interface PunishmentRecord {
  id: number;
  chatId: number;
  targetId: number;
  targetLabel: string;
  moderatorId: number | null;
  moderatorLabel: string;
  type: PunishmentType;
  source: PunishmentSource;
  reason: string;
  durationSec: number | null;
  createdAt: number;
  untilTs: number | null;
  revokedAt: number | null;
  revokedBy: number | null;
  antiFraudStatus: AntiFraudStatus;
  isActive: boolean;
}

export interface RpRequestRecord {
  id: number;
  userId: number;
  userLabel: string;
  title: string;
  description: string;
  proofLink: string;
  status: RpRequestStatus;
  reviewerId: number | null;
  reviewerLabel: string;
  reviewComment: string;
  pointsAwarded: number;
  createdAt: number;
  reviewedAt: number | null;
}

export interface AccessKeyRecord {
  id: number;
  keyPrefix: string;
  role: AccessKeyRole;
  label: string;
  boundUserId: number | null;
  boundUsername: string | null;
  boundName: string | null;
  isRevoked: boolean;
  createdAt: number;
  revokedAt: number | null;
  lastUsedAt: number | null;
}

export interface AuditLogEntry {
  id: number;
  ts: number;
  actorId: number | null;
  actorLabel: string;
  actorRole: string;
  action: string;
  targetId: number | null;
  targetLabel: string;
  details: string;
}

export interface PublicConfig {
  allowedChatId: number;
  ownerUsername: string;
  autoPromote: boolean;
  minMuteSeconds: number;
  maxMuteSeconds: number;
  antiFraudHoldSeconds: number;
  botConfigured: boolean;
  botUsername: string | null;
  botPollingActive: boolean;
  l2NeedsSetup: boolean;
  l2UsingEnvPassword: boolean;
  hostRanks: HostRankInfo[];
  modRanks: ModRankInfo[];
}

export interface L1Session {
  token: string;
  level: 1;
  keyId: number;
  role: AccessKeyRole;
  userId: number;
  userLabel: string;
  keyLabel: string;
}

export interface L2Session {
  token: string;
  level: 2;
  role: 'master';
  userLabel: string;
}
