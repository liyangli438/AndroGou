export type ApiMode = 'native' | 'hybrid' | 'server';

export type SoundQuality =
  | '128'
  | '320'
  | 'flac'
  | 'high'
  | 'viper_tape'
  | 'viper_clear'
  | 'viper_atmos';

export type PlayMode = 'sequence' | 'loop' | 'single' | 'shuffle';

export type ThemeMode = 'light' | 'dark' | 'system';

export interface AccentPreset {
  id: string;
  name: string;
  color: string;
  soft: string;
}

export interface QualityOption {
  quality: SoundQuality;
  label: string;
  badge: 'SD' | 'HQ' | 'SQ' | 'HR' | 'VPT' | 'VPC' | 'VPA';
  hash: string;
  size: number;
  sizeText: string;
  exists: boolean;
  obtainable: boolean;
  freeListen: boolean;
  needVip: boolean;
  requireVipType: '' | 'concept' | 'suvip';
  disabledReason: string; // '' means selectable!
}

export interface QualityMembership {
  isLoggedIn: boolean;
  conceptVip: boolean;
  superVip: boolean;
}

export interface Track {
  id: string;
  hash: string;
  fileid?: number;
  albumId?: string;
  albumAudioId?: string;
  title: string;
  artist: string;
  album: string;
  cover: string;
  duration: number; // seconds
  isVip?: boolean;
  hasSq?: boolean;
  hasHq?: boolean;
  hasHr?: boolean;
  mvHash?: string;
  source: 'kugou' | 'local' | 'demo';
  streamUrl?: string;
  localBlobUrl?: string;
  addedAt?: number;
}

export interface Playlist {
  id: string;
  name: string;
  description: string;
  cover: string;
  creator: string;
  playCount?: number;
  trackCount?: number;
  tracks?: Track[];
  isUserCreated?: boolean;
  externalSource?: string;
  cloudListId?: number;
  globalCollectionId?: string;
  listCreateGid?: string;
  isOwnedCloud?: boolean;
  isLikedPlaylist?: boolean;
}

export interface RankingItem {
  rankId: number;
  name: string;
  updateFrequency: string;
  cover: string;
  banner?: string;
  intro?: string;
  topPreview?: string[];
}

export interface ArtistItem {
  singerId: number;
  name: string;
  avatar: string;
  songCount?: number;
  albumCount?: number;
}

export interface AlbumItem {
  albumId: string;
  name: string;
  singerName: string;
  cover: string;
  publishTime?: string;
}

export interface CommentItem {
  id: string;
  userName: string;
  userAvatar: string;
  content: string;
  likeCount: number;
  time: string;
  isHot?: boolean;
  replyContent?: string;
  replyUser?: string;
}

export interface LyricWord {
  text: string;
  startMs: number;
  durationMs: number;
}

export interface LyricLine {
  timeMs: number;
  durationMs: number;
  text: string;
  translation?: string;
  words?: LyricWord[];
}

export interface UserProfile {
  userid: string;
  nickname: string;
  avatar: string;
  token: string;
  vipType?: number;
  vipToken?: string;
  userType?: number;
  authPlatform?: 'lite' | 'standard';
  isVip: boolean;
  isSuperVip?: boolean;
  vipTypeLabel: string;
  level: number;
}
