export type ViewMode = 'standard' | 'compact' | 'timeline';

export type PhotoSortOption = 'newest' | 'oldest' | 'title_asc' | 'size_desc';
export type MediaTypeFilter = 'all' | 'image' | 'video';
export type SyncStatusFilter = 'all' | 'synced' | 'unsynced';

export type UserRole = 'viewer' | 'contributor' | 'member' | 'admin';
export type ShareAssignedRole = 'viewer' | 'contributor' | 'admin';

export interface ExifMetadata {
  make?: string;
  model?: string;
  dateTimeOriginal?: string;
  fNumber?: number;
  exposureTime?: string;
  iso?: number;
  focalLength?: number;
}

export interface AlbumItem {
  id: string;
  name: string;
  description: string;
  parentId: string | null;
  isPrivate: boolean;
  isUnlocked: boolean;
  coverPhotoId?: string | null;
  coverUrl: string | null;
  photoCount: number;
  childCount: number;
  createdBy?: string | null;
  createdByName?: string | null;
  driveFolderId?: string | null;
  deletedAt?: string | null;
  createdAt: string;
}

export interface PhotoItem {
  id: string;
  albumId: string | null;
  albumName?: string | null;
  title: string;
  caption: string;
  url: string;
  thumbUrl: string;
  downloadUrl: string;
  mediaType: 'image' | 'video';
  mimeType: string;
  fileSize: number;
  width: number;
  height: number;
  isFavorite: boolean;
  uploadedBy?: string | null;
  uploadedByName?: string | null;
  canManage?: boolean;
  driveFileId?: string | null;
  driveWebUrl?: string | null;
  exif?: ExifMetadata | null;
  deletedAt?: string | null;
  takenAt: string;
  createdAt: string;
}

export interface TrashSummary {
  albums: AlbumItem[];
  photos: PhotoItem[];
}

export interface BreadcrumbItem {
  id: string | null;
  name: string;
}

export type ShareMode = 'gallery' | 'flipbook';
export type ShareExpiryOption = '24h' | '7d' | '30d' | 'never';

export interface ShareLinkItem {
  id: string;
  token: string;
  albumId: string | null;
  albumName: string | null;
  mode: ShareMode;
  assignedRole: ShareAssignedRole;
  title: string;
  createdBy?: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export interface ShareInviteInfo {
  token: string;
  title: string;
  mode: ShareMode;
  albumId: string | null;
  albumName: string | null;
  assignedRole: ShareAssignedRole;
  expiresAt: string | null;
}

export interface ResolvedShareView {
  token: string;
  title: string;
  mode: ShareMode;
  albumId: string | null;
  albumName: string | null;
  assignedRole: ShareAssignedRole;
  albumToken?: string;
  expiresAt: string | null;
  photos: PhotoItem[];
}

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  provider: 'password' | 'google';
  hasPassword?: boolean;
  avatarUrl?: string | null;
  createdAt: string;
}

export interface WorkspaceUserSummary {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  provider: 'password' | 'google';
  createdAt: string;
}

export interface DriveWorkspaceStatus {
  connected: boolean;
  adminEmail: string | null;
  rootFolderId: string | null;
  updatedAt: string | null;
  lastTwoWaySyncAt?: string | null;
  lastSyncSummary?: string | null;
  persistentAuth?: boolean;
  persistentError?: string | null;
  oauthReady?: boolean;
  manifestFileId?: string | null;
  manifestSyncedAt?: string | null;
  totalSyncedAlbums?: number;
  totalSyncedPhotos?: number;
  totalWorkspaceUsers?: number;
  pendingAlbums: number;
  pendingPhotos: number;
}

export type ActivityCategory = 'all' | 'media' | 'album' | 'drive' | 'auth';

export interface ActivityLogItem {
  id: string;
  actorId: string | null;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string | null;
  entityName: string | null;
  details: string;
  source: 'web' | 'drive' | 'system';
  createdAt: string;
}

export interface SessionStateResponse {
  user: AuthUser | null;
  isAdmin: boolean;
  allowMemberUploads: boolean;
  requireAuthToView?: boolean;
  needsAdminSetup: boolean;
  driveStatus?: DriveWorkspaceStatus;
}

export interface PasswordResetRequestItem {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  createdAt: string;
  expiresAt: string;
  hasIssuedCode: boolean;
}
