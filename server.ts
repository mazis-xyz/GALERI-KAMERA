import crypto from 'crypto';
import express, { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { z } from 'zod';
import {
  db,
  getAppSetting,
  hashSecret,
  hashSecretAsync,
  initDatabase,
  recordActivityLog,
  setAppSetting,
  UPLOADS_DIR,
  verifySecret,
  verifySecretAsync,
} from './server/db.ts';
import {
  buildServerDriveOAuthUrl,
  clearAdminDriveSession,
  ensureAlbumDriveFolderOnServer,
  exchangeServerDriveOAuthCode,
  getWorkspaceDriveStatus,
  hydrateStorageKeyFromDrive,
  initPersistentServerDriveOnBoot,
  isServerDriveActive,
  scheduleDriveManifestPush,
  setDriveEncryptionSecret,
  setDriveItemTrashedOnServer,
  setDriveWorkspaceChangedListener,
  syncTwoWayWithGoogleDrive,
  updateAlbumInAdminDriveOnServer,
  updatePhotoInAdminDriveOnServer,
  uploadPhotoToAdminDriveOnServer,
  verifyAndInitDriveSession,
} from './server/serverDrive.ts';

const envFilePath = path.resolve(process.cwd(), '.env');
const envLocalPath = path.resolve(process.cwd(), '.env.local');
for (const candidate of [envFilePath, envLocalPath]) {
  if (fs.existsSync(candidate)) {
    try {
      (process as NodeJS.Process & { loadEnvFile?: (path?: string) => void }).loadEnvFile?.(candidate);
    } catch {
      // Ignore malformed or unreadable .env files
    }
  }
}

initDatabase();

let appletFirebaseProjectId = '';
try {
  const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(cfgPath)) {
    const parsedCfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { projectId?: string };
    appletFirebaseProjectId = (parsedCfg.projectId || '').trim();
  }
} catch {
  // Ignore invalid or missing firebase-applet-config.json
}

const PORT = Number(process.env.PORT) || 3000;
const ENV_ADMIN_PIN = (process.env.ADMIN_PIN || '').trim();
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
setDriveEncryptionSecret(SESSION_SECRET);
const ADMIN_SETUP_TOKEN = (process.env.ADMIN_SETUP_TOKEN || '').trim() || crypto.randomBytes(16).toString('hex');
const FIREBASE_PROJECT_ID =
  (process.env.VITE_FIREBASE_PROJECT_ID || '').trim() || appletFirebaseProjectId || 'galeri-kamera';

if (process.env.NODE_ENV === 'production' && !process.env.SESSION_SECRET) {
  console.warn(
    '[GALERI KAMERA] Peringatan: SESSION_SECRET belum diatur di environment produksi. Sesi login akan tereset jika server dimulai ulang.'
  );
}

const USER_COOKIE_NAME = 'galerikamera_user';
const ADMIN_COOKIE_NAME = 'galerikamera_admin';

const VALID_IMAGE_MIME_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

const VALID_VIDEO_MIME_EXT: Record<string, string> = {
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
};

const VALID_MEDIA_MIME_EXT: Record<string, string> = {
  ...VALID_IMAGE_MIME_EXT,
  ...VALID_VIDEO_MIME_EXT,
};

const SAFE_KEY_REGEX = /^[a-zA-Z0-9._-]+$/;
function isSafeStorageKey(key: string): boolean {
  if (!key || key === '.' || key === '..' || key.includes('..') || !SAFE_KEY_REGEX.test(key)) {
    return false;
  }
  const resolved = path.resolve(UPLOADS_DIR, key);
  return resolved.startsWith(path.resolve(UPLOADS_DIR) + path.sep);
}

// Sliding-window rate limiter with automatic eviction to avoid memory leaks
const authAttempts = new Map<string, number[]>();
const RATE_WINDOW_MS = 5 * 60 * 1000;
const RATE_MAX_ATTEMPTS = 8;
const MAX_RATE_KEYS = 5000;

function pruneRateLimitStore(now: number): void {
  if (authAttempts.size <= MAX_RATE_KEYS) return;
  for (const [k, list] of authAttempts.entries()) {
    const valid = list.filter((ts) => now - ts < RATE_WINDOW_MS);
    if (valid.length === 0) {
      authAttempts.delete(k);
    } else {
      authAttempts.set(k, valid);
    }
  }
}

function checkPinRateLimit(
  ip: string,
  maxAttempts = RATE_MAX_ATTEMPTS,
  windowMs = RATE_WINDOW_MS
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  pruneRateLimitStore(now);
  const recent = (authAttempts.get(ip) || []).filter((ts) => now - ts < windowMs);
  if (recent.length === 0) {
    authAttempts.delete(ip);
  } else {
    authAttempts.set(ip, recent);
  }
  if (recent.length >= maxAttempts) {
    const oldest = recent[0];
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000)) };
  }
  return { allowed: true, retryAfterSec: 0 };
}

function recordPinFailure(ip: string, windowMs = RATE_WINDOW_MS): void {
  const now = Date.now();
  pruneRateLimitStore(now);
  const recent = (authAttempts.get(ip) || []).filter((ts) => now - ts < windowMs);
  recent.push(now);
  authAttempts.set(ip, recent);
}

function clearPinFailures(ip: string): void {
  authAttempts.delete(ip);
}

function hasConfiguredAdminPin(): boolean {
  return Boolean(ENV_ADMIN_PIN || getAppSetting('admin_pin_hash'));
}

async function verifyAdminPin(inputPin: string): Promise<boolean> {
  if (ENV_ADMIN_PIN) {
    const a = crypto.createHash('sha256').update(inputPin).digest();
    const b = crypto.createHash('sha256').update(ENV_ADMIN_PIN).digest();
    return crypto.timingSafeEqual(a, b);
  }
  const storedHash = getAppSetting('admin_pin_hash');
  if (!storedHash) return false;
  return verifySecretAsync(inputPin, storedHash);
}

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  const result: Record<string, string> = {};
  if (!header) return result;
  for (const part of header.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

function isSecureCookieContext(req: Request): boolean {
  return Boolean(req.secure || req.headers['x-forwarded-proto'] === 'https');
}

function useCrossSiteCookies(): boolean {
  return Boolean((process.env.ALLOWED_ORIGINS || '').trim());
}

function setAuthCookie(req: Request, res: Response, name: string, value: string, maxAgeMs: number): void {
  const maxAgeSec = Math.max(0, Math.floor(maxAgeMs / 1000));
  const secure = isSecureCookieContext(req);
  const parts = [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'HttpOnly', `Max-Age=${maxAgeSec}`];
  if (secure && useCrossSiteCookies()) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else if (secure) {
    parts.push('Secure', 'SameSite=Lax');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

function clearAuthCookie(req: Request, res: Response, name: string): void {
  const secure = isSecureCookieContext(req);
  const parts = [`${name}=`, 'Path=/', 'HttpOnly', 'Max-Age=0'];
  if (secure && useCrossSiteCookies()) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else if (secure) {
    parts.push('Secure', 'SameSite=Lax');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

// Verify Firebase Google ID token cryptographically using Google's public x509 certs
let cachedCerts: { certs: Record<string, string>; expiresAt: number } | null = null;
async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  if (cachedCerts && Date.now() < cachedCerts.expiresAt) {
    return cachedCerts.certs;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com',
    { signal: AbortSignal.timeout(10_000) }
  );
  if (!resp.ok) {
    throw new Error('Gagal mengambil sertifikat verifikasi Google.');
  }
  const certs = (await resp.json()) as Record<string, string>;
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const maxAgeMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 3600 * 1000;
  cachedCerts = { certs, expiresAt: Date.now() + maxAgeMs };
  return certs;
}

function sanitizeHttpUrl(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

async function verifyFirebaseIdToken(
  idToken: string
): Promise<{ email: string; emailVerified: boolean; uid: string; name: string | null; picture: string | null } | null> {
  const parts = idToken.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  try {
    const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as {
      alg?: string;
      kid?: string;
    };
    if (header.alg !== 'RS256' || !header.kid) return null;

    const certs = await getFirebasePublicCerts();
    const cert = certs[header.kid];
    if (!cert) return null;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const sigBuf = Buffer.from(sigB64, 'base64url');
    if (!verifier.verify(cert, sigBuf)) return null;

    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      aud?: string;
      iss?: string;
      exp?: number;
      iat?: number;
      auth_time?: number;
      sub?: string;
      email?: string;
      email_verified?: boolean;
      name?: string;
      picture?: string;
      firebase?: { sign_in_provider?: string };
    };

    const nowSec = Math.floor(Date.now() / 1000);
    if (payload.aud !== FIREBASE_PROJECT_ID) return null;
    if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) return null;
    if (!payload.exp || payload.exp <= nowSec) return null;
    if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) return null;
    if (typeof payload.auth_time === 'number' && payload.auth_time > nowSec + 300) return null;
    if (payload.firebase?.sign_in_provider && payload.firebase.sign_in_provider !== 'google.com') return null;
    if (!payload.sub || !payload.email) return null;

    return {
      email: payload.email.toLowerCase(),
      emailVerified: Boolean(payload.email_verified),
      uid: payload.sub,
      name: typeof payload.name === 'string' && payload.name.trim() ? payload.name.trim().slice(0, 80) : null,
      picture: sanitizeHttpUrl(payload.picture),
    };
  } catch {
    return null;
  }
}

// Token helpers (HMAC-SHA256 stateless signed tokens, never stored in browser localStorage)
function signPayload(payload: object): string {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySignedToken<T>(token: string): T | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as T & { exp?: number };
    if (typeof parsed.exp === 'number' && Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function getAdminTokenFromRequest(req: Request): string {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const cookies = parseCookies(req);
  return cookies[ADMIN_COOKIE_NAME] || '';
}

function getUserTokenFromRequest(req: Request): string {
  const raw = req.headers['x-user-token'];
  if (typeof raw === 'string' && raw.trim()) {
    return raw.trim();
  }
  const cookies = parseCookies(req);
  return cookies[USER_COOKIE_NAME] || '';
}

function getAdminTokenVersion(): number {
  const raw = Number(getAppSetting('admin_token_version') || '1');
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 1;
}

function bumpAdminTokenVersion(): number {
  const next = getAdminTokenVersion() + 1;
  setAppSetting('admin_token_version', String(next));
  return next;
}

function isGalleryPrivacyGateEnabled(): boolean {
  return getAppSetting('require_auth_to_view') === '1';
}

function normalizeUserRole(raw: string | null | undefined): 'viewer' | 'contributor' | 'member' | 'admin' {
  if (raw === 'admin' || raw === 'contributor' || raw === 'viewer' || raw === 'member') {
    return raw;
  }
  return 'member';
}

function normalizeShareAssignedRole(raw: string | null | undefined): 'viewer' | 'contributor' | 'admin' {
  if (raw === 'admin' || raw === 'viewer' || raw === 'contributor') {
    return raw;
  }
  return 'contributor';
}

const ROLE_RANK: Record<'viewer' | 'member' | 'contributor' | 'admin', number> = {
  viewer: 1,
  member: 2,
  contributor: 3,
  admin: 4,
};

function getAuthenticatedUser(req: Request): { id: string; role: 'viewer' | 'contributor' | 'member' | 'admin' } | null {
  const token = getUserTokenFromRequest(req);
  if (!token) return null;
  const payload = verifySignedToken<{ userId?: string; tv?: number }>(token);
  if (!payload?.userId || typeof payload.tv !== 'number') return null;
  const row = db.prepare('SELECT id, role, token_version FROM users WHERE id = ?').get(payload.userId) as
    | { id: string; role: string; token_version?: number }
    | undefined;
  if (!row) return null;
  const expectedVersion = row.token_version ?? 1;
  if (payload.tv !== expectedVersion) {
    return null;
  }
  return { id: row.id, role: normalizeUserRole(row.role) };
}

function getAuthenticatedUserId(req: Request): string | null {
  return getAuthenticatedUser(req)?.id ?? null;
}

function requireAuthenticatedUser(req: Request, res: Response, next: NextFunction): void {
  const user = getAuthenticatedUser(req);
  if (!user) {
    res.status(401).json({ error: 'Silakan masuk ke akun Anda terlebih dahulu.' });
    return;
  }
  (req as Request & { userId?: string }).userId = user.id;
  next();
}

function isAdminRequest(req: Request): boolean {
  const token = getAdminTokenFromRequest(req);
  if (!token) return false;
  const payload = verifySignedToken<{ role?: string; atv?: number; userId?: string; tv?: number; exp?: number }>(token);
  if (payload?.role !== 'admin') return false;
  if (typeof payload.atv !== 'number' || payload.atv !== getAdminTokenVersion()) {
    return false;
  }
  if (payload.userId) {
    const row = db.prepare('SELECT role, token_version FROM users WHERE id = ?').get(payload.userId) as
      | { role: string; token_version?: number }
      | undefined;
    if (!row || normalizeUserRole(row.role) !== 'admin') {
      return false;
    }
    if (typeof payload.tv === 'number' && payload.tv !== (row.token_version ?? 1)) {
      return false;
    }
  }
  return true;
}

function mintAdminToken(user?: { id: string; token_version?: number } | null): string {
  return signPayload({
    role: 'admin',
    atv: getAdminTokenVersion(),
    ...(user ? { userId: user.id, tv: user.token_version ?? 1 } : {}),
    exp: Date.now() + 12 * 60 * 60 * 1000,
  });
}

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!isAdminRequest(req)) {
    res.status(401).json({ error: 'Akses admin diperlukan. Silakan masuk terlebih dahulu.' });
    return;
  }
  next();
}

function getRequestActor(req: Request): {
  actorId: string | null;
  actorName: string;
  actorRole: string;
} {
  const user = getAuthenticatedUser(req);
  if (user) {
    const row = db.prepare('SELECT name, role FROM users WHERE id = ?').get(user.id) as
      | { name: string; role: string }
      | undefined;
    return {
      actorId: user.id,
      actorName: row?.name || 'Pengguna',
      actorRole: isAdminRequest(req) ? 'admin' : normalizeUserRole(row?.role),
    };
  }
  if (isAdminRequest(req)) {
    return { actorId: 'admin', actorName: 'Admin', actorRole: 'admin' };
  }
  return { actorId: null, actorName: 'Sistem', actorRole: 'system' };
}

function canContributeRequest(req: Request): boolean {
  if (isAdminRequest(req)) return true;
  const user = getAuthenticatedUser(req);
  if (!user) return false;
  const allowMemberUploads = getAppSetting('allow_member_uploads') !== '0';
  return user.role === 'admin' || user.role === 'contributor' || (user.role === 'member' && allowMemberUploads);
}

function requireContributorOrAdmin(req: Request, res: Response, next: NextFunction): void {
  if (canContributeRequest(req)) {
    next();
    return;
  }
  const user = getAuthenticatedUser(req);
  if (!user) {
    res.status(401).json({
      error: 'Silakan daftar atau masuk terlebih dahulu untuk mengunggah media atau membuat album.',
    });
    return;
  }
  res.status(403).json({
    error: 'Akun Anda berstatus Penonton (hanya lihat). Anda tidak memiliki izin mengunggah atau membuat album.',
  });
}

function getUnlockedAlbumIds(req: Request): Set<string> {
  const unlocked = new Set<string>();
  const raw = req.headers['x-album-tokens'];
  if (typeof raw !== 'string' || !raw.trim()) return unlocked;
  for (const tok of raw.split(',')) {
    const payload = verifySignedToken<{ albumId?: string }>(tok.trim());
    if (payload?.albumId) {
      unlocked.add(payload.albumId);
    }
  }
  return unlocked;
}

function resolveValidShareLinkByToken(shareToken?: string): {
  id: string;
  token: string;
  album_id: string | null;
  assigned_role: 'viewer' | 'contributor' | 'admin';
} | null {
  const clean = typeof shareToken === 'string' ? shareToken.trim() : '';
  if (!clean || clean.length < 16 || clean.length > 96) return null;
  const row = db
    .prepare('SELECT id, token, album_id, assigned_role, expires_at, used_at FROM share_links WHERE token = ?')
    .get(clean) as
    | {
        id: string;
        token: string;
        album_id: string | null;
        assigned_role?: string;
        expires_at: string | null;
        used_at?: string | null;
      }
    | undefined;
  if (!row) return null;
  if (row.expires_at && Date.now() > Date.parse(row.expires_at)) return null;
  const assignedRole = normalizeShareAssignedRole(row.assigned_role);
  if (assignedRole === 'admin' && row.used_at) return null;
  return {
    id: row.id,
    token: row.token,
    album_id: row.album_id,
    assigned_role: assignedRole,
  };
}

function consumeShareLinkIfSingleUse(shareInvite: { id: string; assigned_role: string } | null): void {
  if (!shareInvite || shareInvite.assigned_role !== 'admin') return;
  db.prepare('UPDATE share_links SET used_at = ? WHERE id = ? AND used_at IS NULL').run(
    new Date().toISOString(),
    shareInvite.id
  );
}

function resolveUpgradedRole(
  currentRole: 'viewer' | 'contributor' | 'member' | 'admin',
  inviteRole: 'viewer' | 'contributor' | 'admin'
): 'viewer' | 'contributor' | 'member' | 'admin' {
  return ROLE_RANK[inviteRole] > ROLE_RANK[currentRole] ? inviteRole : currentRole;
}

interface UserRow {
  id: string;
  name: string;
  email: string;
  password_hash: string | null;
  role: string;
  provider: string;
  avatar_url: string | null;
  token_version?: number;
  created_at: string;
}

function serializeUser(row: UserRow) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: normalizeUserRole(row.role),
    provider: row.provider === 'google' ? ('google' as const) : ('password' as const),
    hasPassword: Boolean(row.password_hash),
    avatarUrl: row.avatar_url ?? null,
    createdAt: row.created_at,
  };
}

interface AlbumRow {
  id: string;
  name: string;
  description: string;
  parent_id: string | null;
  is_private: number;
  access_code_hash: string | null;
  cover_photo_id?: string | null;
  created_by?: string | null;
  created_by_name?: string | null;
  drive_folder_id?: string | null;
  deleted_at?: string | null;
  created_at: string;
}

interface PhotoRow {
  id: string;
  album_id: string | null;
  album_name?: string | null;
  title: string;
  caption: string;
  storage_type: string;
  storage_key: string;
  thumb_key?: string | null;
  media_type?: string;
  mime_type?: string;
  file_size?: number;
  width: number;
  height: number;
  is_favorite: number;
  drive_file_id?: string | null;
  drive_web_url?: string | null;
  exif_json?: string | null;
  uploaded_by?: string | null;
  uploaded_by_name?: string | null;
  deleted_at?: string | null;
  taken_at: string;
  created_at: string;
}

function hasAlbumReadAccess(albumId: string | null, isAdmin: boolean, unlockedIds: Set<string>): boolean {
  if (!albumId) return true;
  let currentId: string | null = albumId;
  const visited = new Set<string>();
  while (currentId && !visited.has(currentId)) {
    visited.add(currentId);
    const row = db
      .prepare('SELECT id, parent_id, is_private, deleted_at FROM albums WHERE id = ?')
      .get(currentId) as
      | { id: string; parent_id: string | null; is_private: number; deleted_at: string | null }
      | undefined;
    if (!row || row.deleted_at) return false;
    if (!isAdmin && row.is_private === 1 && !unlockedIds.has(row.id)) {
      return false;
    }
    currentId = row.parent_id;
  }
  return true;
}

function getDescendantAlbumIds(rootAlbumId: string, includeLocked: boolean, unlockedIds: Set<string>): string[] {
  const result: string[] = [];
  const queue: string[] = [rootAlbumId];
  const seen = new Set<string>();

  while (queue.length > 0) {
    const id = queue.shift()!;
    if (seen.has(id)) continue;
    seen.add(id);
    const row = db
      .prepare('SELECT id, is_private FROM albums WHERE id = ? AND deleted_at IS NULL')
      .get(id) as { id: string; is_private: number } | undefined;
    if (!row) continue;
    if (!includeLocked && row.is_private === 1 && !unlockedIds.has(row.id)) {
      continue;
    }
    result.push(row.id);
    const children = db
      .prepare('SELECT id FROM albums WHERE parent_id = ? AND deleted_at IS NULL')
      .all(row.id) as { id: string }[];
    for (const c of children) {
      queue.push(c.id);
    }
  }
  return result;
}

function getInaccessibleAlbumIds(isAdmin: boolean, unlockedIds: Set<string>): string[] {
  if (isAdmin) return [];
  const rows = db
    .prepare('SELECT id, parent_id, is_private FROM albums WHERE deleted_at IS NULL')
    .all() as Array<{ id: string; parent_id: string | null; is_private: number }>;
  const map = new Map<string, { id: string; parent_id: string | null; is_private: number }>();
  for (const r of rows) map.set(r.id, r);

  const inaccessible: string[] = [];
  for (const r of rows) {
    let curr: string | null = r.id;
    const seen = new Set<string>();
    let blocked = false;
    while (curr && !seen.has(curr)) {
      seen.add(curr);
      const node = map.get(curr);
      if (!node) {
        blocked = true;
        break;
      }
      if (node.is_private === 1 && !unlockedIds.has(node.id)) {
        blocked = true;
        break;
      }
      curr = node.parent_id;
    }
    if (blocked) inaccessible.push(r.id);
  }
  return inaccessible;
}

function buildSignedObjectUrl(storageKey: string, download = false): string {
  const exp = Date.now() + 6 * 60 * 60 * 1000; // 6 hours
  const dlFlag = download ? '1' : '0';
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`${storageKey}:${exp}:${dlFlag}`)
    .digest('base64url');
  return `/api/storage/object?key=${encodeURIComponent(storageKey)}&exp=${exp}&dl=${dlFlag}&sig=${sig}`;
}

function serializePhoto(
  row: PhotoRow,
  favoritePhotoIds?: Set<string>,
  viewer?: { isAdmin?: boolean; userId?: string | null; canDownload?: boolean; canEdit?: boolean }
) {
  let parsedExif: Record<string, unknown> | null = null;
  if (row.exif_json) {
    try {
      parsedExif = JSON.parse(row.exif_json) as Record<string, unknown>;
    } catch {
      parsedExif = null;
    }
  }

  const mediaType = row.media_type === 'video' ? 'video' : 'image';
  const mimeType = row.mime_type || (mediaType === 'video' ? 'video/mp4' : 'image/jpeg');
  const fileSize = Number(row.file_size) || 0;
  const isFavorite = favoritePhotoIds ? favoritePhotoIds.has(row.id) : row.is_favorite === 1;
  const uploadedBy = row.uploaded_by ?? null;
  const allowDownload = Boolean(viewer?.isAdmin || viewer?.canDownload);
  const allowEdit = Boolean(viewer?.isAdmin || viewer?.canEdit);
  const canManage = Boolean(
    viewer?.isAdmin || (allowEdit && viewer?.userId && uploadedBy && uploadedBy === viewer.userId)
  );

  if (row.storage_type === 'sample') {
    const safeKey = path.basename(row.storage_key);
    const sampleUrl = `/samples/${encodeURIComponent(safeKey)}`;
    return {
      id: row.id,
      albumId: row.album_id,
      albumName: row.album_name ?? null,
      title: row.title,
      caption: row.caption,
      url: sampleUrl,
      thumbUrl: sampleUrl,
      downloadUrl: allowDownload ? sampleUrl : '',
      mediaType,
      mimeType,
      fileSize,
      width: row.width,
      height: row.height,
      isFavorite,
      uploadedBy,
      uploadedByName: row.uploaded_by_name ?? null,
      canManage,
      driveFileId: row.drive_file_id ?? null,
      driveWebUrl: allowDownload ? (row.drive_web_url ?? null) : null,
      exif: parsedExif,
      deletedAt: row.deleted_at ?? null,
      takenAt: row.taken_at,
      createdAt: row.created_at,
    };
  }

  const fullUrl = buildSignedObjectUrl(row.storage_key, false);
  const thumbUrl = row.thumb_key ? buildSignedObjectUrl(row.thumb_key, false) : fullUrl;
  return {
    id: row.id,
    albumId: row.album_id,
    albumName: row.album_name ?? null,
    title: row.title,
    caption: row.caption,
    url: fullUrl,
    thumbUrl,
    downloadUrl: allowDownload ? buildSignedObjectUrl(row.storage_key, true) : '',
    mediaType,
    mimeType,
    fileSize,
    width: row.width,
    height: row.height,
    isFavorite,
    uploadedBy,
    uploadedByName: row.uploaded_by_name ?? (uploadedBy === 'admin' ? 'Admin' : null),
    canManage,
    driveFileId: row.drive_file_id ?? null,
    driveWebUrl: allowDownload ? (row.drive_web_url ?? null) : null,
    exif: parsedExif,
    deletedAt: row.deleted_at ?? null,
    takenAt: row.taken_at,
    createdAt: row.created_at,
  };
}

function isAlbumOrAncestorPrivate(albumId: string | null): boolean {
  if (!albumId) return false;
  let currentId: string | null = albumId;
  const visited = new Set<string>();
  while (currentId && !visited.has(currentId)) {
    visited.add(currentId);
    const row = db
      .prepare('SELECT id, parent_id, is_private FROM albums WHERE id = ?')
      .get(currentId) as { id: string; parent_id: string | null; is_private: number } | undefined;
    if (!row) break;
    if (row.is_private === 1) return true;
    currentId = row.parent_id;
  }
  return false;
}

function buildAlbumCountMaps(): { photoCounts: Map<string, number>; childCounts: Map<string, number> } {
  const photoCounts = new Map<string, number>();
  const childCounts = new Map<string, number>();
  const pRows = db
    .prepare('SELECT album_id, COUNT(*) as count FROM photos WHERE deleted_at IS NULL AND album_id IS NOT NULL GROUP BY album_id')
    .all() as Array<{ album_id: string; count: number }>;
  for (const r of pRows) photoCounts.set(r.album_id, r.count);
  const cRows = db
    .prepare('SELECT parent_id, COUNT(*) as count FROM albums WHERE deleted_at IS NULL AND parent_id IS NOT NULL GROUP BY parent_id')
    .all() as Array<{ parent_id: string; count: number }>;
  for (const r of cRows) childCounts.set(r.parent_id, r.count);
  return { photoCounts, childCounts };
}

function serializeAlbum(
  row: AlbumRow,
  isAdmin: boolean,
  unlockedIds: Set<string>,
  counts?: { photoCounts: Map<string, number>; childCounts: Map<string, number> }
) {
  const isUnlocked = row.deleted_at
    ? isAdmin
    : hasAlbumReadAccess(row.id, isAdmin, unlockedIds);
  const photoCount = counts
    ? (counts.photoCounts.get(row.id) ?? 0)
    : (
        db
          .prepare('SELECT COUNT(*) as count FROM photos WHERE album_id = ? AND deleted_at IS NULL')
          .get(row.id) as { count: number }
      ).count;
  const childCount = counts
    ? (counts.childCounts.get(row.id) ?? 0)
    : (
        db
          .prepare('SELECT COUNT(*) as count FROM albums WHERE parent_id = ? AND deleted_at IS NULL')
          .get(row.id) as { count: number }
      ).count;

  let coverUrl: string | null = null;
  if (isUnlocked) {
    let coverPhoto: PhotoRow | undefined;
    if (row.cover_photo_id) {
      coverPhoto = db
        .prepare('SELECT * FROM photos WHERE id = ? AND deleted_at IS NULL')
        .get(row.cover_photo_id) as PhotoRow | undefined;
    }
    if (!coverPhoto) {
      coverPhoto = db
        .prepare(
          'SELECT * FROM photos WHERE album_id = ? AND deleted_at IS NULL ORDER BY taken_at DESC, created_at DESC LIMIT 1'
        )
        .get(row.id) as PhotoRow | undefined;
    }
    if (coverPhoto) {
      coverUrl = serializePhoto(coverPhoto).thumbUrl;
    }
  }

  return {
    id: row.id,
    name: row.name,
    description: row.description,
    parentId: row.parent_id,
    isPrivate: row.is_private === 1,
    isUnlocked,
    coverPhotoId: isUnlocked ? (row.cover_photo_id ?? null) : null,
    coverUrl,
    photoCount,
    childCount,
    createdBy: row.created_by ?? null,
    createdByName: row.created_by_name ?? (row.created_by === 'admin' ? 'Admin' : null),
    driveFolderId: isUnlocked ? (row.drive_folder_id ?? null) : null,
    deletedAt: row.deleted_at ?? null,
    createdAt: row.created_at,
  };
}

function unlinkStorageFile(key: string | null | undefined): void {
  if (!key) return;
  const target = path.join(UPLOADS_DIR, path.basename(key));
  if (fs.existsSync(target)) {
    try {
      fs.unlinkSync(target);
    } catch {
      // ignore cleanup errors
    }
  }
}

function matchesMediaMagicBytes(buffer: Buffer, mimeType: string): boolean {
  if (buffer.length < 12) return false;
  switch (mimeType) {
    case 'image/jpeg':
    case 'image/jpg':
      return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    case 'image/png':
      return (
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47 &&
        buffer[4] === 0x0d &&
        buffer[5] === 0x0a &&
        buffer[6] === 0x1a &&
        buffer[7] === 0x0a
      );
    case 'image/gif': {
      const head = buffer.subarray(0, 6).toString('ascii');
      return head === 'GIF87a' || head === 'GIF89a';
    }
    case 'image/webp':
      return (
        buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buffer.subarray(8, 12).toString('ascii') === 'WEBP'
      );
    case 'video/mp4':
    case 'video/quicktime':
      return buffer.subarray(4, 8).toString('ascii') === 'ftyp';
    case 'video/webm':
      return buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3;
    default:
      return false;
  }
}

function cleanupOrphanUploads(): void {
  try {
    if (!fs.existsSync(UPLOADS_DIR)) return;
    const activeRows = db
      .prepare("SELECT storage_key, thumb_key FROM photos WHERE storage_type = 'upload'")
      .all() as Array<{ storage_key: string; thumb_key: string | null }>;
    const referenced = new Set<string>();
    for (const row of activeRows) {
      if (row.storage_key) referenced.add(path.basename(row.storage_key));
      if (row.thumb_key) referenced.add(path.basename(row.thumb_key));
    }

    const oneHourAgo = Date.now() - 60 * 60 * 1000;
    const files = fs.readdirSync(UPLOADS_DIR);
    for (const file of files) {
      if (referenced.has(file)) continue;
      const fullPath = path.join(UPLOADS_DIR, file);
      try {
        const stat = fs.statSync(fullPath);
        if (stat.isFile() && stat.mtimeMs < oneHourAgo) {
          fs.unlinkSync(fullPath);
        }
      } catch {
        // ignore individual file errors
      }
    }
  } catch {
    // ignore cleanup failure
  }
}

// Validation schemas
const userRegisterSchema = z.object({
  name: z.string().trim().min(2, 'Nama minimal 2 karakter').max(80),
  email: z.string().trim().email('Format email tidak valid').max(160),
  password: z.string().min(6, 'Kata sandi minimal 6 karakter').max(72),
  shareToken: z.string().trim().max(96).optional(),
});

const userLoginSchema = z.object({
  email: z.string().trim().email('Format email tidak valid').max(160),
  password: z.string().min(1, 'Kata sandi wajib diisi').max(72),
  shareToken: z.string().trim().max(96).optional(),
});

const safeHttpUrlSchema = z
  .string()
  .trim()
  .url()
  .max(500)
  .refine((val) => {
    try {
      const proto = new URL(val).protocol;
      return proto === 'https:' || proto === 'http:';
    } catch {
      return false;
    }
  }, 'URL harus menggunakan protokol http atau https');

const userGoogleAuthSchema = z.object({
  idToken: z.string().min(20),
  displayName: z.string().trim().max(80).optional(),
  photoURL: safeHttpUrlSchema.nullable().optional(),
  shareToken: z.string().trim().max(96).optional(),
});

const updateUserRoleSchema = z.object({
  role: z.enum(['viewer', 'contributor', 'member', 'admin']),
});

const driveSessionSchema = z.object({
  accessToken: z.string().trim().min(10).max(4096),
});

const updateProfileSchema = z.object({
  name: z.string().trim().min(2, 'Nama minimal 2 karakter').max(80),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().max(72).optional().default(''),
  newPassword: z.string().min(6, 'Kata sandi baru minimal 6 karakter').max(72),
});

const forgotPasswordSchema = z.object({
  email: z.string().trim().email('Format email tidak valid').max(160),
});

const resetPasswordSchema = z.object({
  email: z.string().trim().email('Format email tidak valid').max(160),
  code: z.string().trim().min(6, 'Kode pemulihan tidak valid').max(32),
  newPassword: z.string().min(6, 'Kata sandi baru minimal 6 karakter').max(72),
});

const adminLoginSchema = z.object({
  pin: z.string().trim().min(4, 'PIN minimal 4 karakter').max(32),
});

const changePinSchema = z.object({
  currentPin: z.string().trim().min(4).max(32),
  newPin: z.string().trim().min(4, 'PIN baru minimal 4 karakter').max(32),
});

const googleAdminLoginSchema = z.object({
  idToken: z.string().min(20),
});

const googleAdminBindingSchema = z.object({
  email: z.string().trim().email('Format email tidak valid').max(160).nullable(),
});

const memberUploadSettingSchema = z.object({
  allowMemberUploads: z.boolean(),
});

const privacyGateSettingSchema = z.object({
  requireAuthToView: z.boolean(),
});

const createAlbumSchema = z.object({
  name: z.string().trim().min(1, 'Nama album wajib diisi').max(80),
  description: z.string().trim().max(240).optional().default(''),
  parentId: z.string().trim().nullable().optional().default(null),
  isPrivate: z.boolean().optional().default(false),
  accessCode: z.string().trim().max(32).optional().default(''),
});

const updateAlbumSchema = z.object({
  name: z.string().trim().min(1, 'Nama album wajib diisi').max(80).optional(),
  description: z.string().trim().max(240).optional(),
  parentId: z.string().trim().nullable().optional(),
  coverPhotoId: z.string().trim().nullable().optional(),
  isPrivate: z.boolean().optional(),
  accessCode: z.string().trim().max(32).optional(),
});

const unlockAlbumSchema = z.object({
  accessCode: z.string().trim().min(1).max(32),
});

const uploadBase64Schema = z.object({
  fileName: z.string().trim().min(1).max(120),
  mimeType: z.string().trim(),
  dataBase64: z.string().min(16),
});

const exifSchema = z
  .object({
    make: z.string().max(80).optional(),
    model: z.string().max(80).optional(),
    dateTimeOriginal: z.string().max(64).optional(),
    fNumber: z.number().min(0).max(128).optional(),
    exposureTime: z.string().max(32).optional(),
    iso: z.number().int().min(0).max(1000000).optional(),
    focalLength: z.number().min(0).max(2000).optional(),
  })
  .nullable()
  .optional();

const createPhotoSchema = z.object({
  albumId: z.string().trim().nullable().optional().default(null),
  title: z.string().trim().min(1).max(120),
  caption: z.string().trim().max(400).optional().default(''),
  storageKey: z.string().trim().regex(SAFE_KEY_REGEX),
  thumbKey: z.string().trim().regex(SAFE_KEY_REGEX).nullable().optional().default(null),
  mediaType: z.enum(['image', 'video']).optional().default('image'),
  mimeType: z.string().trim().max(80).optional().default('image/jpeg'),
  fileSize: z.number().int().min(0).max(60 * 1024 * 1024).optional().default(0),
  width: z.number().int().min(1).max(12000).optional().default(1200),
  height: z.number().int().min(1).max(12000).optional().default(900),
  takenAt: z.string().trim().optional(),
  exif: exifSchema,
});

const updatePhotoSchema = z.object({
  title: z.string().trim().min(1, 'Judul foto wajib diisi').max(120).optional(),
  caption: z.string().trim().max(400).optional(),
  takenAt: z.string().trim().optional(),
  albumId: z.string().trim().nullable().optional(),
});

const batchMoveSchema = z.object({
  photoIds: z.array(z.string().trim().min(1)).min(1).max(100),
  targetAlbumId: z.string().trim().nullable(),
});

const batchDeleteSchema = z.object({
  photoIds: z.array(z.string().trim().min(1)).min(1).max(100),
});

const trashActionSchema = z.object({
  albumIds: z.array(z.string().trim().min(1)).max(200).optional().default([]),
  photoIds: z.array(z.string().trim().min(1)).max(500).optional().default([]),
  emptyAll: z.boolean().optional().default(false),
});

const createShareLinkSchema = z.object({
  albumId: z.string().trim().nullable().optional().default(null),
  mode: z.enum(['gallery', 'flipbook']).default('gallery'),
  assignedRole: z.enum(['viewer', 'contributor', 'admin']).optional().default('contributor'),
  title: z.string().trim().min(1).max(100),
  expiresIn: z.enum(['24h', '7d', '30d', 'never']).default('7d'),
});

const driveAlbumLinkSchema = z.object({
  driveFolderId: z.string().trim().min(1).max(180).nullable(),
});

const drivePhotoLinkSchema = z.object({
  driveFileId: z.string().trim().min(1).max(180).nullable(),
  driveWebUrl: safeHttpUrlSchema.max(400).nullable().optional().default(null),
});

function computeExpiryIso(expiresIn: '24h' | '7d' | '30d' | 'never'): string | null {
  if (expiresIn === 'never') return null;
  const msMap = {
    '24h': 24 * 60 * 60 * 1000,
    '7d': 7 * 24 * 60 * 60 * 1000,
    '30d': 30 * 24 * 60 * 60 * 1000,
  };
  return new Date(Date.now() + msMap[expiresIn]).toISOString();
}

async function startServer() {
  const app = express();

  const trustProxyRaw = (process.env.TRUST_PROXY || '').trim().toLowerCase();
  if (trustProxyRaw === 'true' || trustProxyRaw === '1') {
    app.set('trust proxy', 1);
  } else if (trustProxyRaw && /^\d+$/.test(trustProxyRaw)) {
    app.set('trust proxy', Number(trustProxyRaw));
  }
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    if (req.path === '/api/storage/upload' || req.path === '/api/storage/upload-binary') {
      next();
      return;
    }
    express.json({ limit: '1mb' })(req, res, next);
  });

  // Basic security headers (compatible with iframe hosting)
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Content-Security-Policy', "base-uri 'self'; object-src 'none'");
    if (isSecureCookieContext(req)) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  // Optional CORS for split frontend/backend deployments (e.g. Vercel -> Cloud Run/VPS via ALLOWED_ORIGINS)
  const allowedOrigins = new Set(
    String(process.env.ALLOWED_ORIGINS || '')
      .split(',')
      .map((s) => s.trim().replace(/\/+$/, ''))
      .filter(Boolean)
  );
  app.use('/api', (req, res, next) => {
    const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.replace(/\/+$/, '') : '';
    if (originHeader && allowedOrigins.has(originHeader)) {
      res.setHeader('Access-Control-Allow-Origin', originHeader);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-User-Token, X-Album-Tokens, X-Requested-With, X-File-Name'
      );
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    }
    next();
  });

  // CSRF check for cookie-authenticated mutating API requests
  app.use('/api', (req, res, next) => {
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      next();
      return;
    }
    const cookies = parseCookies(req);
    const hasSessionCookie = Boolean(cookies[USER_COOKIE_NAME] || cookies[ADMIN_COOKIE_NAME]);
    const hasExplicitTokenHeader = Boolean(req.headers.authorization || req.headers['x-user-token']);
    if (!hasSessionCookie || hasExplicitTokenHeader) {
      next();
      return;
    }

    if (req.headers['x-requested-with'] === 'GALERI KAMERA') {
      next();
      return;
    }

    const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.replace(/\/+$/, '') : '';
    if (originHeader && allowedOrigins.has(originHeader)) {
      next();
      return;
    }
    const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    if (originHeader && expectedHost) {
      try {
        if (new URL(originHeader).host === expectedHost) {
          next();
          return;
        }
      } catch {
        // invalid origin header
      }
    }

    res.status(403).json({ error: 'Permintaan lintas-situs ditolak.' });
  });

  // --- HEALTH CHECK ---
  app.get('/api/health', (_req, res) => {
    try {
      db.prepare('SELECT 1').get();
      res.json({
        status: 'ok',
        uptimeSec: Math.round(process.uptime()),
        timestamp: new Date().toISOString(),
      });
    } catch {
      res.status(503).json({ status: 'error' });
    }
  });

  const getSanitizedDriveStatus = (req: Request) => {
    const full = getWorkspaceDriveStatus();
    const isAdmin = isAdminRequest(req);
    const userId = getAuthenticatedUserId(req);
    if (isAdmin) return full;
    if (userId) {
      return {
        ...full,
        adminEmail: null,
        rootFolderId: null,
        persistentError: null,
      };
    }
    return {
      connected: full.connected,
      adminEmail: null,
      rootFolderId: null,
      updatedAt: null,
      lastTwoWaySyncAt: null,
      lastSyncSummary: null,
      persistentAuth: false,
      persistentError: null,
      oauthReady: false,
      manifestFileId: null,
      manifestSyncedAt: null,
      totalSyncedAlbums: 0,
      totalSyncedPhotos: 0,
      totalWorkspaceUsers: 0,
      pendingAlbums: 0,
      pendingPhotos: 0,
    };
  };

  // --- AUTH & SESSION ---
  app.get('/api/auth/session', (req, res) => {
    const userId = getAuthenticatedUserId(req);
    const userRow = userId
      ? (db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined)
      : undefined;

    res.json({
      user: userRow ? serializeUser(userRow) : null,
      isAdmin: isAdminRequest(req),
      allowMemberUploads: getAppSetting('allow_member_uploads') === '1',
      requireAuthToView: isGalleryPrivacyGateEnabled(),
      needsAdminSetup: !hasConfiguredAdminPin(),
      driveStatus: getSanitizedDriveStatus(req),
    });
  });

  // --- REAL-TIME WORKSPACE SSE STREAM ---
  const sseClients = new Set<Response>();
  const MAX_SSE_CLIENTS = 200;
  let lastManualUserDriveSyncAt = 0;

  const broadcastWorkspaceEvent = (type: string, extra?: Record<string, unknown>) => {
    if (
      type.startsWith('album:') ||
      type.startsWith('photo:') ||
      type === 'gallery:changed' ||
      type === 'settings:changed'
    ) {
      scheduleDriveManifestPush();
    }
    if (sseClients.size === 0) return;
    const payload = JSON.stringify({
      type,
      ts: Date.now(),
      ...(extra || {}),
    });
    const frame = `event: workspace\ndata: ${payload}\n\n`;
    for (const client of sseClients) {
      try {
        client.write(frame);
      } catch {
        sseClients.delete(client);
      }
    }
  };

  setDriveWorkspaceChangedListener((reason) => {
    broadcastWorkspaceEvent(reason);
  });

  app.get('/api/events', (req, res) => {
    const isAdmin = isAdminRequest(req);
    const userId = getAuthenticatedUserId(req);
    if (isGalleryPrivacyGateEnabled() && !isAdmin && !userId) {
      res.status(401).json({ error: 'Autentikasi diperlukan untuk stream workspace.' });
      return;
    }
    if (sseClients.size >= MAX_SSE_CLIENTS) {
      res.status(503).json({ error: 'Koneksi stream workspace penuh. Coba lagi sebentar.' });
      return;
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, ts: Date.now() })}\n\n`);
    sseClients.add(res);

    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
        sseClients.delete(res);
      }
    }, 25_000);

    req.on('close', () => {
      clearInterval(keepAlive);
      sseClients.delete(res);
    });
  });

  // --- WORKSPACE GOOGLE DRIVE VAULT & TWO-WAY SYNC ---
  app.get('/api/drive/status', (req, res) => {
    res.json({ driveStatus: getSanitizedDriveStatus(req) });
  });

  // One-click persistent Server OAuth2 flow (stores encrypted refresh_token so Drive stays connected 24/7 for all users)
  const buildDriveOAuthRedirectUri = (req: Request): string => {
    const proto = isSecureCookieContext(req) ? 'https' : req.protocol || 'http';
    const host = req.get('host') || `localhost:${PORT}`;
    return `${proto}://${host}/api/drive/oauth/callback`;
  };

  app.get('/api/drive/oauth/start', requireAdmin, (req, res) => {
    try {
      const redirectUri = buildDriveOAuthRedirectUri(req);
      const state = signPayload({
        purpose: 'drive_oauth',
        nonce: crypto.randomBytes(12).toString('hex'),
        exp: Date.now() + 10 * 60 * 1000,
      });
      const authUrl = buildServerDriveOAuthUrl(redirectUri, state);
      res.json({ authUrl, redirectUri });
    } catch (err) {
      res.status(400).json({
        error:
          err instanceof Error
            ? err.message
            : 'Gagal memulai koneksi OAuth Google Drive server.',
      });
    }
  });

  app.get('/api/drive/oauth/callback', async (req, res) => {
    const errParam = typeof req.query.error === 'string' ? req.query.error : '';
    if (errParam) {
      res.redirect(`/?drive_oauth=error&msg=${encodeURIComponent(errParam)}`);
      return;
    }
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const verifiedState = verifySignedToken<{ purpose?: string }>(state);
    if (!code || verifiedState?.purpose !== 'drive_oauth') {
      res.redirect(`/?drive_oauth=error&msg=${encodeURIComponent('State OAuth tidak valid atau kedaluwarsa.')}`);
      return;
    }
    try {
      const redirectUri = buildDriveOAuthRedirectUri(req);
      const status = await exchangeServerDriveOAuthCode(code, redirectUri);
      recordActivityLog({
        actorId: 'admin',
        actorName: 'Admin',
        actorRole: 'admin',
        action: 'drive_connected',
        entityType: 'drive',
        entityName: status.adminEmail || 'Google Drive Pusat',
        details: `Database Google Drive permanen terhubung (${status.adminEmail || 'Workspace'})`,
        source: 'web',
      });
      broadcastWorkspaceEvent('drive:connected');
      res.redirect('/?drive_oauth=connected');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menyelesaikan OAuth Google Drive.';
      res.redirect(`/?drive_oauth=error&msg=${encodeURIComponent(msg)}`);
    }
  });

  app.post('/api/drive/session', requireAdmin, async (req, res) => {
    const parsed = driveSessionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Token Google Drive tidak valid.' });
      return;
    }
    try {
      const actor = getRequestActor(req);
      const initialStatus = await verifyAndInitDriveSession(parsed.data.accessToken);
      const syncResult = await syncTwoWayWithGoogleDrive({
        ...actor,
        source: 'web',
        forceLog: true,
      }).catch(() => ({
        foldersPulled: 0,
        photosPulled: 0,
        foldersPushed: 0,
        photosPushed: 0,
        itemsTrashed: 0,
        updatedItems: 0,
        errors: 0,
      }));
      recordActivityLog({
        ...actor,
        action: 'drive_connected',
        entityType: 'drive',
        entityName: initialStatus.adminEmail || 'Google Drive Workspace',
        details: `Bridge Google Drive aktif (${initialStatus.adminEmail || 'Admin'})`,
        source: 'web',
      });
      broadcastWorkspaceEvent('drive:connected');
      res.json({
        driveStatus: getWorkspaceDriveStatus(),
        initialStatus,
        syncResult: {
          ...syncResult,
          foldersSynced: syncResult.foldersPushed + syncResult.foldersPulled,
          photosSynced: syncResult.photosPushed + syncResult.photosPulled,
        },
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal menghubungkan Google Drive Workspace.',
      });
    }
  });

  app.delete('/api/drive/session', requireAdmin, (req, res) => {
    const actor = getRequestActor(req);
    clearAdminDriveSession();
    recordActivityLog({
      ...actor,
      action: 'drive_disconnected',
      entityType: 'drive',
      entityName: 'Google Drive Workspace',
      details: 'Bridge Google Drive server diputuskan oleh Admin',
      source: 'web',
    });
    broadcastWorkspaceEvent('drive:disconnected');
    res.json({ driveStatus: getWorkspaceDriveStatus() });
  });

  app.post('/api/drive/sync', async (req, res) => {
    const isAdmin = isAdminRequest(req);
    const user = getAuthenticatedUser(req);
    if (!isAdmin && !user) {
      res.status(401).json({ error: 'Silakan masuk terlebih dahulu untuk menyinkronkan workspace.' });
      return;
    }
    if (!isAdmin && user?.role === 'viewer') {
      res.status(403).json({ error: 'Hanya Admin atau Kontributor yang dapat memicu sinkronisasi Drive.' });
      return;
    }
    if (!isServerDriveActive()) {
      res.status(400).json({ error: 'Google Drive aplikasi belum diaktifkan oleh Admin.' });
      return;
    }
    const now = Date.now();
    if (!isAdmin && now - lastManualUserDriveSyncAt < 8_000) {
      res.json({
        driveStatus: getSanitizedDriveStatus(req),
        syncResult: {
          foldersPulled: 0,
          photosPulled: 0,
          foldersPushed: 0,
          photosPushed: 0,
          itemsTrashed: 0,
          updatedItems: 0,
          errors: 0,
          throttled: true,
        },
      });
      return;
    }
    if (!isAdmin) {
      lastManualUserDriveSyncAt = now;
    }
    try {
      const actor = getRequestActor(req);
      const syncResult = await syncTwoWayWithGoogleDrive({
        ...actor,
        source: 'web',
        forceLog: true,
      });
      broadcastWorkspaceEvent('drive:synced');
      res.json({
        driveStatus: getSanitizedDriveStatus(req),
        syncResult,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Sinkronisasi Google Drive gagal.',
      });
    }
  });

  app.post('/api/drive/sync-pending', requireAdmin, async (req, res) => {
    if (!isServerDriveActive()) {
      res.status(400).json({ error: 'Google Drive Admin belum aktif di server.' });
      return;
    }
    try {
      const actor = getRequestActor(req);
      const syncResult = await syncTwoWayWithGoogleDrive({
        ...actor,
        source: 'web',
        forceLog: true,
      });
      broadcastWorkspaceEvent('drive:synced');
      res.json({
        driveStatus: getWorkspaceDriveStatus(),
        syncResult: {
          ...syncResult,
          foldersSynced: syncResult.foldersPushed + syncResult.foldersPulled,
          photosSynced: syncResult.photosPushed + syncResult.photosPulled,
        },
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Sinkronisasi pending Google Drive gagal.',
      });
    }
  });

  app.post('/api/auth/logout', (req, res) => {
    const scope = typeof req.body?.scope === 'string' ? req.body.scope : 'all';
    if (scope === 'user' || scope === 'all') {
      clearAuthCookie(req, res, USER_COOKIE_NAME);
    }
    if (scope === 'admin' || scope === 'all') {
      clearAuthCookie(req, res, ADMIN_COOKIE_NAME);
    }
    res.json({ loggedOut: true });
  });

  app.post('/api/auth/admin/setup', async (req, res) => {
    const activeUser = getAuthenticatedUser(req);
    if (activeUser && activeUser.role !== 'admin') {
      res.status(403).json({
        error: 'Akun kolaboratif tidak memiliki kewenangan untuk mengaktifkan Mode Admin.',
      });
      return;
    }
    const ip = req.ip || 'local';
    const rate = checkPinRateLimit(`setup:${ip}`, 5);
    if (!rate.allowed) {
      res.status(429).json({
        error: `Terlalu banyak percobaan setup Admin. Coba lagi dalam ${rate.retryAfterSec} detik.`,
      });
      return;
    }
    if (hasConfiguredAdminPin()) {
      res.status(409).json({ error: 'PIN Admin sudah dikonfigurasi. Silakan masuk dengan PIN tersebut.' });
      return;
    }
    const remoteAddr = req.socket?.remoteAddress || '';
    const isLoopback = remoteAddr === '127.0.0.1' || remoteAddr === '::1' || remoteAddr === '::ffff:127.0.0.1';
    const requireSetupToken = Boolean(process.env.ADMIN_SETUP_TOKEN) || (process.env.NODE_ENV === 'production' && !isLoopback);
    if (requireSetupToken) {
      const providedToken = String(req.headers['x-admin-setup-token'] || req.body?.setupToken || '').trim();
      const a = crypto.createHash('sha256').update(providedToken).digest();
      const b = crypto.createHash('sha256').update(ADMIN_SETUP_TOKEN).digest();
      if (!providedToken || !crypto.timingSafeEqual(a, b)) {
        recordPinFailure(`setup:${ip}`);
        res.status(403).json({
          error: 'Token bootstrap Admin tidak valid. Lihat log server atau setel ADMIN_PIN di environment.',
        });
        return;
      }
    }
    const parsed = adminLoginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'PIN Admin minimal 4 karakter.' });
      return;
    }
    clearPinFailures(`setup:${ip}`);
    setAppSetting('admin_pin_hash', await hashSecretAsync(parsed.data.pin));
    const token = mintAdminToken(null);
    setAuthCookie(req, res, ADMIN_COOKIE_NAME, token, 12 * 60 * 60 * 1000);
    res.status(201).json({ token, role: 'admin', configured: true });
  });

  app.post('/api/auth/admin', async (req, res) => {
    const activeUser = getAuthenticatedUser(req);
    if (activeUser && activeUser.role !== 'admin') {
      res.status(403).json({
        error: 'Akun kolaboratif tidak memiliki kewenangan untuk beralih ke Mode Admin.',
      });
      return;
    }
    const ip = req.ip || 'local';
    const rate = checkPinRateLimit(ip);
    if (!rate.allowed) {
      res.status(429).json({
        error: `Terlalu banyak percobaan PIN salah. Coba lagi dalam ${rate.retryAfterSec} detik.`,
      });
      return;
    }

    if (!hasConfiguredAdminPin()) {
      res.status(409).json({
        error: 'PIN Admin belum diatur. Buat PIN Admin terlebih dahulu.',
        needsAdminSetup: true,
      });
      return;
    }

    const parsed = adminLoginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'PIN tidak valid.' });
      return;
    }
    if (!(await verifyAdminPin(parsed.data.pin))) {
      recordPinFailure(ip);
      res.status(401).json({ error: 'PIN Admin salah.' });
      return;
    }
    clearPinFailures(ip);
    const token = mintAdminToken(null);
    setAuthCookie(req, res, ADMIN_COOKIE_NAME, token, 12 * 60 * 60 * 1000);
    res.json({ token, role: 'admin' });
  });

  app.post('/api/auth/admin/change-pin', requireAdmin, async (req, res) => {
    const ip = req.ip || 'local';
    const rate = checkPinRateLimit(`change-pin:${ip}`);
    if (!rate.allowed) {
      res.status(429).json({
        error: `Terlalu banyak percobaan ubah PIN. Coba lagi dalam ${rate.retryAfterSec} detik.`,
      });
      return;
    }
    if (ENV_ADMIN_PIN) {
      res.status(400).json({
        error: 'PIN Admin dikelola lewat variabel lingkungan server (ADMIN_PIN). Ubah melalui pengaturan server.',
      });
      return;
    }
    const parsed = changePinSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Format PIN tidak valid.' });
      return;
    }
    if (!(await verifyAdminPin(parsed.data.currentPin))) {
      recordPinFailure(`change-pin:${ip}`);
      res.status(401).json({ error: 'PIN saat ini tidak cocok.' });
      return;
    }
    clearPinFailures(`change-pin:${ip}`);
    setAppSetting('admin_pin_hash', await hashSecretAsync(parsed.data.newPin));
    bumpAdminTokenVersion();
    const token = mintAdminToken(null);
    setAuthCookie(req, res, ADMIN_COOKIE_NAME, token, 12 * 60 * 60 * 1000);
    res.json({ updated: true, token });
  });

  app.get('/api/auth/admin/settings', requireAdmin, (_req, res) => {
    const sampleCountRow = db
      .prepare("SELECT COUNT(*) as count FROM photos WHERE storage_type = 'sample'")
      .get() as { count: number };

    const resetRows = db
      .prepare(
        `SELECT r.id, r.user_id, r.code_hash, r.created_at, r.expires_at, u.name as user_name, u.email as user_email
         FROM password_resets r
         JOIN users u ON u.id = r.user_id
         WHERE r.used_at IS NULL AND r.expires_at > ?
         ORDER BY r.created_at DESC
         LIMIT 20`
      )
      .all(new Date().toISOString()) as Array<{
      id: string;
      user_id: string;
      code_hash: string;
      created_at: string;
      expires_at: string;
      user_name: string;
      user_email: string;
    }>;

    res.json({
      hasCustomPin: Boolean(getAppSetting('admin_pin_hash')),
      managedByEnv: Boolean(ENV_ADMIN_PIN),
      adminGoogleEmail: getAppSetting('admin_google_email'),
      allowMemberUploads: getAppSetting('allow_member_uploads') === '1',
      requireAuthToView: isGalleryPrivacyGateEnabled(),
      sampleCount: sampleCountRow.count,
      resetRequests: resetRows.map((r) => ({
        id: r.id,
        userId: r.user_id,
        userName: r.user_name,
        userEmail: r.user_email,
        createdAt: r.created_at,
        expiresAt: r.expires_at,
        hasIssuedCode: Boolean(r.code_hash),
      })),
    });
  });

  app.post('/api/auth/admin/member-uploads', requireAdmin, (req, res) => {
    const parsed = memberUploadSettingSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Nilai pengaturan tidak valid.' });
      return;
    }
    setAppSetting('allow_member_uploads', parsed.data.allowMemberUploads ? '1' : '0');
    const actor = getRequestActor(req);
    recordActivityLog({
      ...actor,
      action: 'settings_updated',
      entityType: 'settings',
      entityName: 'Hak Akses Member',
      details: parsed.data.allowMemberUploads
        ? 'Member diizinkan mengunggah foto & membuat album'
        : 'Unggahan member dibatasi hanya untuk Admin/Kontributor',
    });
    broadcastWorkspaceEvent('settings:changed');
    res.json({ allowMemberUploads: parsed.data.allowMemberUploads });
  });

  app.post('/api/auth/admin/privacy-gate', requireAdmin, (req, res) => {
    const parsed = privacyGateSettingSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Nilai pengaturan privasi tidak valid.' });
      return;
    }
    setAppSetting('require_auth_to_view', parsed.data.requireAuthToView ? '1' : '0');
    const actor = getRequestActor(req);
    recordActivityLog({
      ...actor,
      action: 'settings_updated',
      entityType: 'settings',
      entityName: 'Kunci Privasi Galeri',
      details: parsed.data.requireAuthToView
        ? 'Galeri dikunci sebelum masuk'
        : 'Galeri dibuka untuk pratinjau',
    });
    broadcastWorkspaceEvent('settings:changed');
    res.json({ requireAuthToView: parsed.data.requireAuthToView });
  });

  app.post('/api/admin/clear-samples', requireAdmin, (req, res) => {
    const tx = db.transaction(() => {
      const samplePhotos = db
        .prepare("SELECT id FROM photos WHERE storage_type = 'sample'")
        .all() as Array<{ id: string }>;
      const deletedPhotos = db.prepare("DELETE FROM photos WHERE storage_type = 'sample'").run().changes;

      let deletedAlbums = 0;
      const sampleAlbumIds = ['alb-senja-bali', 'alb-momen-hangat', 'alb-perjalanan', 'alb-catatan-privat'];
      for (const albId of sampleAlbumIds) {
        const photoInside = db.prepare('SELECT COUNT(*) as count FROM photos WHERE album_id = ?').get(albId) as {
          count: number;
        };
        const childInside = db.prepare('SELECT COUNT(*) as count FROM albums WHERE parent_id = ?').get(albId) as {
          count: number;
        };
        if (photoInside.count === 0 && childInside.count === 0) {
          deletedAlbums += db.prepare('DELETE FROM albums WHERE id = ?').run(albId).changes;
        }
      }

      setAppSetting('samples_cleared', '1');
      return { deletedPhotos, deletedAlbums, clearedPhotoIds: samplePhotos.length };
    });

    const result = tx();
    const actor = getRequestActor(req);
    recordActivityLog({
      ...actor,
      action: 'samples_cleared',
      entityType: 'system',
      entityName: 'Data Sampel',
      details: `${result.deletedPhotos} foto & ${result.deletedAlbums} album contoh dibersihkan`,
    });
    broadcastWorkspaceEvent('gallery:changed');
    res.json(result);
  });

  app.get('/api/activity-logs', (req, res) => {
    const isAdmin = isAdminRequest(req);
    const userId = getAuthenticatedUserId(req);
    if (!isAdmin && !userId) {
      res.status(401).json({ error: 'Silakan masuk terlebih dahulu untuk melihat log aktivitas.' });
      return;
    }

    const category = typeof req.query.category === 'string' ? req.query.category : 'all';
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 150);
    const offset = Math.max(Number(req.query.offset) || 0, 0);

    const conditions: string[] = [];
    const params: unknown[] = [];
    if (category === 'media') {
      conditions.push("entity_type = 'photo'");
    } else if (category === 'album') {
      conditions.push("entity_type = 'album'");
    } else if (category === 'drive') {
      conditions.push("(entity_type = 'drive' OR source = 'drive')");
    } else if (category === 'auth') {
      conditions.push("entity_type IN ('user', 'share', 'settings')");
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const totalRow = db
      .prepare(`SELECT COUNT(*) as total FROM activity_logs ${whereClause}`)
      .get(...params) as { total: number };

    const rows = db
      .prepare(
        `SELECT id, actor_id, actor_name, actor_role, action, entity_type, entity_id, entity_name, details, source, created_at
         FROM activity_logs
         ${whereClause}
         ORDER BY created_at DESC
         LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset) as Array<{
      id: string;
      actor_id: string | null;
      actor_name: string;
      actor_role: string;
      action: string;
      entity_type: string;
      entity_id: string | null;
      entity_name: string | null;
      details: string;
      source: string;
      created_at: string;
    }>;

    const blockedAlbumSet = new Set(getInaccessibleAlbumIds(isAdmin, getUnlockedAlbumIds(req)));

    // Build photo -> albumId lookup for non-admin users so private photo titles/details are redacted
    const privatePhotoIds = new Set<string>();
    if (!isAdmin && blockedAlbumSet.size > 0) {
      const photoEntityIds = rows
        .filter((r) => r.entity_type === 'photo' && r.entity_id)
        .map((r) => r.entity_id as string);
      if (photoEntityIds.length > 0) {
        const ph = photoEntityIds.map(() => '?').join(',');
        const pRows = db
          .prepare(`SELECT id, album_id FROM photos WHERE id IN (${ph})`)
          .all(...photoEntityIds) as Array<{ id: string; album_id: string | null }>;
        for (const p of pRows) {
          if (p.album_id && blockedAlbumSet.has(p.album_id)) {
            privatePhotoIds.add(p.id);
          }
        }
      }
    }

    const redactEmails = (text: string): string =>
      text.replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[email tersembunyi]');

    const logs = rows
      .filter((r) => isAdmin || !['user', 'settings'].includes(r.entity_type))
      .map((r) => {
        let entityName = r.entity_name;
        let details = r.details;
        if (!isAdmin) {
          if (r.entity_type === 'album' && r.entity_id && blockedAlbumSet.has(r.entity_id)) {
            entityName = 'Album Privat';
            details = 'Aktivitas pada album privat';
          } else if (r.entity_type === 'photo' && r.entity_id && privatePhotoIds.has(r.entity_id)) {
            entityName = 'Media Privat';
            details = 'Aktivitas pada album privat';
          } else {
            if (entityName) entityName = redactEmails(entityName);
            details = redactEmails(details);
          }
        }
        return {
          id: r.id,
          actorId: r.actor_id,
          actorName: r.actor_name,
          actorRole: r.actor_role,
          action: r.action,
          entityType: r.entity_type,
          entityId: r.entity_id,
          entityName,
          details,
          source: r.source === 'drive' ? ('drive' as const) : r.source === 'system' ? ('system' as const) : ('web' as const),
          createdAt: r.created_at,
        };
      });

    res.json({
      logs,
      total: totalRow.total,
      hasMore: offset + logs.length < totalRow.total,
    });
  });

  app.get('/api/admin/users', requireAdmin, (_req, res) => {
    const rows = db
      .prepare('SELECT id, name, email, role, provider, created_at FROM users ORDER BY created_at DESC LIMIT 200')
      .all() as Array<{
      id: string;
      name: string;
      email: string;
      role: string;
      provider: string;
      created_at: string;
    }>;

    res.json({
      users: rows.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        role: normalizeUserRole(u.role),
        provider: u.provider === 'google' ? ('google' as const) : ('password' as const),
        createdAt: u.created_at,
      })),
    });
  });

  app.patch('/api/admin/users/:id/role', requireAdmin, (req, res) => {
    const parsed = updateUserRoleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Peran pengguna tidak valid.' });
      return;
    }
    const prevRow = db.prepare('SELECT id, role FROM users WHERE id = ?').get(req.params.id) as
      | { id: string; role: string }
      | undefined;
    if (!prevRow) {
      res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
      return;
    }
    db.prepare('UPDATE users SET role = ?, token_version = COALESCE(token_version, 1) + 1 WHERE id = ?').run(
      parsed.data.role,
      req.params.id
    );
    if (normalizeUserRole(prevRow.role) === 'admin' && parsed.data.role !== 'admin') {
      bumpAdminTokenVersion();
    }
    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id) as UserRow;
    const actor = getRequestActor(req);
    recordActivityLog({
      ...actor,
      action: 'user_role_updated',
      entityType: 'user',
      entityId: row.id,
      entityName: row.name,
      details: `Peran ${row.email} diubah menjadi ${parsed.data.role}`,
    });
    broadcastWorkspaceEvent('users:changed');
    res.json({ user: serializeUser(row) });
  });

  app.post('/api/admin/users/:id/reset-code', requireAdmin, (req, res) => {
    const userRow = db.prepare('SELECT id, email, provider FROM users WHERE id = ?').get(req.params.id) as
      | { id: string; email: string; provider: string }
      | undefined;
    if (!userRow) {
      res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
      return;
    }
    const rawCode = crypto.randomBytes(4).toString('hex').toUpperCase();
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    const now = new Date().toISOString();

    db.prepare('DELETE FROM password_resets WHERE user_id = ? AND used_at IS NULL').run(userRow.id);
    db.prepare(
      `INSERT INTO password_resets (id, user_id, code_hash, requested_by_user, expires_at, created_at)
       VALUES (?, ?, ?, 0, ?, ?)`
    ).run(`rst-${crypto.randomUUID().slice(0, 10)}`, userRow.id, hashSecret(rawCode), expiresAt, now);

    res.json({ code: rawCode, expiresAt, userEmail: userRow.email });
  });

  app.post('/api/auth/admin/google-binding', requireAdmin, (req, res) => {
    const parsed = googleAdminBindingSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Email tidak valid.' });
      return;
    }
    const prevBound = getAppSetting('admin_google_email');
    const normalized = parsed.data.email ? parsed.data.email.toLowerCase() : null;
    setAppSetting('admin_google_email', normalized);
    setAppSetting('admin_google_email_cleared', normalized ? '0' : '1');
    if (prevBound && prevBound.toLowerCase() !== normalized) {
      bumpAdminTokenVersion();
    }
    if (normalized) {
      db.prepare("UPDATE users SET role = 'admin' WHERE LOWER(email) = ?").run(normalized);
    }
    const actor = getRequestActor(req);
    recordActivityLog({
      ...actor,
      action: 'settings_updated',
      entityType: 'settings',
      entityName: 'Akun Google Admin',
      details: normalized ? `Menautkan ${normalized} sebagai Admin` : 'Menghapus tautan email Google Admin',
    });
    res.json({ adminGoogleEmail: normalized });
  });

  app.post('/api/auth/admin/google-login', async (req, res) => {
    const activeUser = getAuthenticatedUser(req);
    if (activeUser && activeUser.role !== 'admin') {
      res.status(403).json({
        error: 'Akun kolaboratif tidak memiliki kewenangan untuk beralih ke Mode Admin.',
      });
      return;
    }
    const parsed = googleAdminLoginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Token Google tidak valid.' });
      return;
    }
    const boundEmail = getAppSetting('admin_google_email');
    if (!boundEmail) {
      res.status(403).json({
        error: 'Belum ada akun Google yang ditautkan sebagai Admin. Masuk dengan PIN terlebih dahulu untuk menautkan akun.',
      });
      return;
    }
    const verified = await verifyFirebaseIdToken(parsed.data.idToken);
    if (!verified || !verified.emailVerified) {
      res.status(401).json({ error: 'Verifikasi akun Google gagal.' });
      return;
    }
    if (verified.email !== boundEmail.toLowerCase()) {
      res.status(403).json({
        error: `Akun ${verified.email} bukan pemilik Admin terdaftar.`,
      });
      return;
    }
    const linkedUser = db.prepare('SELECT id, token_version FROM users WHERE LOWER(email) = ?').get(verified.email) as
      | { id: string; token_version?: number }
      | undefined;
    const token = mintAdminToken(linkedUser ?? null);
    setAuthCookie(req, res, ADMIN_COOKIE_NAME, token, 12 * 60 * 60 * 1000);
    res.json({ token, role: 'admin', email: verified.email });
  });

  // --- USER ACCOUNTS (REGISTER / LOGIN / GOOGLE / PROFILE / PASSWORD RECOVERY) ---
  app.post('/api/auth/register', async (req, res) => {
    const ip = req.ip || 'local';
    const rate = checkPinRateLimit(`reg:${ip}`);
    if (!rate.allowed) {
      res.status(429).json({
        error: `Terlalu banyak percobaan pendaftaran. Coba lagi dalam ${rate.retryAfterSec} detik.`,
      });
      return;
    }

    const parsed = userRegisterSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Data pendaftaran tidak valid.' });
      return;
    }

    const email = parsed.data.email.toLowerCase();
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email) as { id: string } | undefined;
    if (existing) {
      recordPinFailure(`reg:${ip}`);
      res.status(409).json({ error: 'Email ini sudah terdaftar. Silakan masuk dengan akun Anda.' });
      return;
    }

    const shareInvite = resolveValidShareLinkByToken(parsed.data.shareToken);
    const assignedRole = shareInvite ? shareInvite.assigned_role : 'contributor';

    const id = `usr-${crypto.randomUUID().slice(0, 12)}`;
    const now = new Date().toISOString();
    const passwordHash = await hashSecretAsync(parsed.data.password);

    db.prepare(
      `INSERT INTO users (id, name, email, password_hash, role, provider, avatar_url, created_at)
       VALUES (?, ?, ?, ?, ?, 'password', NULL, ?)`
    ).run(id, parsed.data.name, email, passwordHash, assignedRole, now);
    consumeShareLinkIfSingleUse(shareInvite);

    clearPinFailures(`reg:${ip}`);
    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow;
    const normalizedRole = normalizeUserRole(row.role);
    const token = signPayload({
      userId: row.id,
      userRole: normalizedRole,
      tv: row.token_version ?? 1,
      exp: Date.now() + 24 * 60 * 60 * 1000,
    });
    setAuthCookie(req, res, USER_COOKIE_NAME, token, 24 * 60 * 60 * 1000);

    const adminToken = normalizedRole === 'admin' ? mintAdminToken(row) : undefined;
    if (adminToken) {
      setAuthCookie(req, res, ADMIN_COOKIE_NAME, adminToken, 12 * 60 * 60 * 1000);
    }

    const driveStatus = getSanitizedDriveStatus(req);
    recordActivityLog({
      actorId: row.id,
      actorName: row.name,
      actorRole: normalizedRole,
      action: 'user_registered',
      entityType: 'user',
      entityId: row.id,
      entityName: row.name,
      details: `${row.email} mendaftar sebagai ${normalizedRole}${driveStatus.connected ? ' (terhubung ke Drive Aplikasi)' : ''}`,
    });
    broadcastWorkspaceEvent('users:changed');

    res.status(201).json({ token, user: serializeUser(row), adminToken, driveStatus });
  });

  app.post('/api/auth/login', async (req, res) => {
    const ip = req.ip || 'local';
    const rate = checkPinRateLimit(`login:${ip}`);
    if (!rate.allowed) {
      res.status(429).json({
        error: `Terlalu banyak percobaan masuk gagal. Coba lagi dalam ${rate.retryAfterSec} detik.`,
      });
      return;
    }

    const parsed = userLoginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Email atau kata sandi tidak valid.' });
      return;
    }

    const email = parsed.data.email.toLowerCase();
    let row = db.prepare('SELECT * FROM users WHERE email = ?').get(email) as UserRow | undefined;
    if (!row || !row.password_hash) {
      recordPinFailure(`login:${ip}`);
      res.status(401).json({ error: 'Email atau kata sandi salah.' });
      return;
    }

    if (!(await verifySecretAsync(parsed.data.password, row.password_hash))) {
      recordPinFailure(`login:${ip}`);
      res.status(401).json({ error: 'Email atau kata sandi salah.' });
      return;
    }

    clearPinFailures(`login:${ip}`);
    const shareInvite = resolveValidShareLinkByToken(parsed.data.shareToken);
    if (shareInvite) {
      const currentRole = normalizeUserRole(row.role);
      const upgradedRole = resolveUpgradedRole(currentRole, shareInvite.assigned_role);
      if (upgradedRole !== currentRole) {
        db.prepare('UPDATE users SET role = ? WHERE id = ?').run(upgradedRole, row.id);
        row = db.prepare('SELECT * FROM users WHERE id = ?').get(row.id) as UserRow;
      }
      consumeShareLinkIfSingleUse(shareInvite);
    }

    const userRole = normalizeUserRole(row.role);
    const token = signPayload({
      userId: row.id,
      userRole,
      tv: row.token_version ?? 1,
      exp: Date.now() + 24 * 60 * 60 * 1000,
    });
    setAuthCookie(req, res, USER_COOKIE_NAME, token, 24 * 60 * 60 * 1000);

    const adminToken = userRole === 'admin' ? mintAdminToken(row) : undefined;
    if (adminToken) {
      setAuthCookie(req, res, ADMIN_COOKIE_NAME, adminToken, 12 * 60 * 60 * 1000);
    }

    recordActivityLog({
      actorId: row.id,
      actorName: row.name,
      actorRole: userRole,
      action: 'user_login',
      entityType: 'user',
      entityId: row.id,
      entityName: row.name,
      details: `${row.email} masuk ke workspace`,
    });

    res.json({ token, user: serializeUser(row), adminToken, driveStatus: getSanitizedDriveStatus(req) });
  });

  app.post('/api/auth/google', async (req, res) => {
    const parsed = userGoogleAuthSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Token Google tidak valid.' });
      return;
    }

    const verified = await verifyFirebaseIdToken(parsed.data.idToken);
    if (!verified || !verified.emailVerified) {
      res.status(401).json({ error: 'Verifikasi akun Google gagal.' });
      return;
    }

    const email = verified.email.toLowerCase();
    const boundAdminEmail = getAppSetting('admin_google_email');
    const isBoundAdmin = Boolean(boundAdminEmail && boundAdminEmail.toLowerCase() === email);
    const shareInvite = resolveValidShareLinkByToken(parsed.data.shareToken);
    const fallbackName = verified.name || parsed.data.displayName?.trim() || email.split('@')[0] || 'Pengguna';
    const avatarUrl = verified.picture || sanitizeHttpUrl(parsed.data.photoURL) || null;

    let row = db.prepare('SELECT * FROM users WHERE email = ?').get(email) as UserRow | undefined;
    let isNewUser = false;
    if (!row) {
      isNewUser = true;
      const id = `usr-${crypto.randomUUID().slice(0, 12)}`;
      const now = new Date().toISOString();
      const role = isBoundAdmin ? 'admin' : shareInvite ? shareInvite.assigned_role : 'contributor';
      db.prepare(
        `INSERT INTO users (id, name, email, password_hash, role, provider, avatar_url, created_at)
         VALUES (?, ?, ?, NULL, ?, 'google', ?, ?)`
      ).run(id, fallbackName, email, role, avatarUrl, now);
      consumeShareLinkIfSingleUse(shareInvite);
      row = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow;
    } else {
      const currentRole = normalizeUserRole(row.role);
      const nextRole = isBoundAdmin
        ? 'admin'
        : shareInvite
          ? resolveUpgradedRole(currentRole, shareInvite.assigned_role)
          : currentRole;
      db.prepare(
        `UPDATE users
         SET name = COALESCE(NULLIF(?, ''), name),
             avatar_url = COALESCE(?, avatar_url),
             role = ?
         WHERE id = ?`
      ).run(fallbackName, avatarUrl, nextRole, row.id);
      consumeShareLinkIfSingleUse(shareInvite);
      row = db.prepare('SELECT * FROM users WHERE id = ?').get(row.id) as UserRow;
    }

    const normalizedRole = normalizeUserRole(row.role);
    const token = signPayload({
      userId: row.id,
      userRole: normalizedRole,
      tv: row.token_version ?? 1,
      exp: Date.now() + 24 * 60 * 60 * 1000,
    });
    setAuthCookie(req, res, USER_COOKIE_NAME, token, 24 * 60 * 60 * 1000);

    const adminToken = normalizedRole === 'admin' ? mintAdminToken(row) : undefined;
    if (adminToken) {
      setAuthCookie(req, res, ADMIN_COOKIE_NAME, adminToken, 12 * 60 * 60 * 1000);
    }

    const driveStatus = getSanitizedDriveStatus(req);
    recordActivityLog({
      actorId: row.id,
      actorName: row.name,
      actorRole: normalizedRole,
      action: isNewUser ? 'user_registered' : 'user_login',
      entityType: 'user',
      entityId: row.id,
      entityName: row.name,
      details: `${row.email} ${isNewUser ? 'bergabung via Google' : 'masuk via Google'} (${normalizedRole})`,
    });
    if (isNewUser) {
      broadcastWorkspaceEvent('users:changed');
    }

    res.json({ token, user: serializeUser(row), adminToken, driveStatus });
  });

  app.get('/api/auth/me', (req, res) => {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Sesi pengguna tidak valid atau kedaluwarsa.' });
      return;
    }
    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined;
    if (!row) {
      res.status(401).json({ error: 'Akun pengguna tidak ditemukan.' });
      return;
    }
    res.json({ user: serializeUser(row) });
  });

  app.patch('/api/auth/profile', requireAuthenticatedUser, (req, res) => {
    const parsed = updateProfileSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Nama profil tidak valid.' });
      return;
    }
    const userId = (req as Request & { userId?: string }).userId!;
    db.prepare('UPDATE users SET name = ? WHERE id = ?').run(parsed.data.name, userId);
    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow;
    res.json({ user: serializeUser(updated) });
  });

  app.post('/api/auth/change-password', requireAuthenticatedUser, async (req, res) => {
    const ip = req.ip || 'local';
    const rate = checkPinRateLimit(`chpwd:${ip}`);
    if (!rate.allowed) {
      res.status(429).json({
        error: `Terlalu banyak percobaan ubah sandi. Coba lagi dalam ${rate.retryAfterSec} detik.`,
      });
      return;
    }
    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Kata sandi baru tidak valid.' });
      return;
    }
    const userId = (req as Request & { userId?: string }).userId!;
    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined;
    if (!row) {
      res.status(404).json({ error: 'Akun pengguna tidak ditemukan.' });
      return;
    }
    if (row.password_hash) {
      if (!parsed.data.currentPassword || !(await verifySecretAsync(parsed.data.currentPassword, row.password_hash))) {
        recordPinFailure(`chpwd:${ip}`);
        res.status(401).json({ error: 'Kata sandi saat ini tidak cocok.' });
        return;
      }
    }
    clearPinFailures(`chpwd:${ip}`);
    const nextHash = await hashSecretAsync(parsed.data.newPassword);
    db.prepare('UPDATE users SET password_hash = ?, token_version = COALESCE(token_version, 1) + 1 WHERE id = ?').run(
      nextHash,
      row.id
    );
    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(row.id) as UserRow;
    const rotatedToken = signPayload({
      userId: updated.id,
      userRole: normalizeUserRole(updated.role),
      tv: updated.token_version ?? 1,
      exp: Date.now() + 24 * 60 * 60 * 1000,
    });
    setAuthCookie(req, res, USER_COOKIE_NAME, rotatedToken, 24 * 60 * 60 * 1000);
    res.json({ updated: true, token: rotatedToken, user: serializeUser(updated) });
  });

  app.post('/api/auth/forgot-password', (req, res) => {
    const ip = req.ip || 'local';
    const rate = checkPinRateLimit(`forgot:${ip}`);
    if (!rate.allowed) {
      res.status(429).json({
        error: `Terlalu banyak permintaan pemulihan. Coba lagi dalam ${rate.retryAfterSec} detik.`,
      });
      return;
    }

    const parsed = forgotPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Format email tidak valid.' });
      return;
    }

    recordPinFailure(`forgot:${ip}`);
    const email = parsed.data.email.toLowerCase();
    const userRow = db.prepare('SELECT id, provider, password_hash FROM users WHERE email = ?').get(email) as
      | { id: string; provider: string; password_hash: string | null }
      | undefined;

    if (userRow && (userRow.provider === 'password' || Boolean(userRow.password_hash))) {
      const now = new Date().toISOString();
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      db.prepare("DELETE FROM password_resets WHERE user_id = ? AND used_at IS NULL AND code_hash = ''").run(
        userRow.id
      );
      db.prepare(
        `INSERT INTO password_resets (id, user_id, code_hash, requested_by_user, expires_at, created_at)
         VALUES (?, ?, '', 1, ?, ?)`
      ).run(`req-${crypto.randomUUID().slice(0, 10)}`, userRow.id, expiresAt, now);
    }

    res.json({
      submitted: true,
      deliveryMode: 'admin-code',
      message:
        'Permintaan pemulihan dicatat. Jika akun menggunakan email & kata sandi, minta kode pemulihan 15 menit dari Admin galeri.',
    });
  });

  app.post('/api/auth/reset-password', (req, res) => {
    const ip = req.ip || 'local';
    const rate = checkPinRateLimit(`reset:${ip}`);
    if (!rate.allowed) {
      res.status(429).json({
        error: `Terlalu banyak percobaan reset sandi. Coba lagi dalam ${rate.retryAfterSec} detik.`,
      });
      return;
    }

    const parsed = resetPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Data reset sandi tidak valid.' });
      return;
    }

    const email = parsed.data.email.toLowerCase();
    const userRow = db.prepare('SELECT id FROM users WHERE email = ?').get(email) as { id: string } | undefined;
    if (!userRow) {
      recordPinFailure(`reset:${ip}`);
      res.status(400).json({ error: 'Kode pemulihan atau email tidak valid / kedaluwarsa.' });
      return;
    }

    const now = new Date().toISOString();
    const resetRows = db
      .prepare(
        `SELECT id, code_hash FROM password_resets
         WHERE user_id = ? AND used_at IS NULL AND code_hash <> '' AND expires_at > ?
         ORDER BY created_at DESC`
      )
      .all(userRow.id, now) as Array<{ id: string; code_hash: string }>;

    const matched = resetRows.find((r) => verifySecret(parsed.data.code.trim().toUpperCase(), r.code_hash));
    if (!matched) {
      recordPinFailure(`reset:${ip}`);
      res.status(400).json({ error: 'Kode pemulihan tidak cocok atau sudah kedaluwarsa.' });
      return;
    }

    clearPinFailures(`reset:${ip}`);
    const tx = db.transaction(() => {
      db.prepare('UPDATE users SET password_hash = ?, token_version = COALESCE(token_version, 1) + 1 WHERE id = ?').run(
        hashSecret(parsed.data.newPassword),
        userRow.id
      );
      db.prepare('UPDATE password_resets SET used_at = ? WHERE id = ?').run(now, matched.id);
    });
    tx();

    res.json({ reset: true });
  });

  // --- ALBUMS ---
  app.get('/api/albums', (req, res) => {
    const isAdmin = isAdminRequest(req);
    const userId = getAuthenticatedUserId(req);
    if (isGalleryPrivacyGateEnabled() && !isAdmin && !userId) {
      res.status(401).json({ error: 'Galeri bersifat privat. Silakan masuk terlebih dahulu.' });
      return;
    }
    const unlockedIds = getUnlockedAlbumIds(req);
    const parentIdParam = typeof req.query.parentId === 'string' ? req.query.parentId : null;
    const allParam = req.query.all === '1';

    let rows: AlbumRow[];
    if (allParam) {
      rows = db
        .prepare(
          `SELECT a.*, u.name as created_by_name
           FROM albums a
           LEFT JOIN users u ON u.id = a.created_by
           WHERE a.deleted_at IS NULL
           ORDER BY a.name COLLATE NOCASE ASC`
        )
        .all() as AlbumRow[];
    } else if (parentIdParam) {
      if (!hasAlbumReadAccess(parentIdParam, isAdmin, unlockedIds)) {
        res.status(403).json({ error: 'Album ini terkunci. Masukkan kode akses terlebih dahulu.' });
        return;
      }
      rows = db
        .prepare(
          `SELECT a.*, u.name as created_by_name
           FROM albums a
           LEFT JOIN users u ON u.id = a.created_by
           WHERE a.parent_id = ? AND a.deleted_at IS NULL
           ORDER BY a.created_at DESC`
        )
        .all(parentIdParam) as AlbumRow[];
    } else {
      rows = db
        .prepare(
          `SELECT a.*, u.name as created_by_name
           FROM albums a
           LEFT JOIN users u ON u.id = a.created_by
           WHERE a.parent_id IS NULL AND a.deleted_at IS NULL
           ORDER BY a.created_at DESC`
        )
        .all() as AlbumRow[];
    }

    const counts = buildAlbumCountMaps();
    res.json({
      albums: rows.map((r) => serializeAlbum(r, isAdmin, unlockedIds, counts)),
    });
  });

  app.get('/api/albums/:id/breadcrumbs', (req, res) => {
    const isAdmin = isAdminRequest(req);
    const userId = getAuthenticatedUserId(req);
    if (isGalleryPrivacyGateEnabled() && !isAdmin && !userId) {
      res.status(401).json({ error: 'Galeri bersifat privat. Silakan masuk terlebih dahulu.' });
      return;
    }
    const unlockedIds = getUnlockedAlbumIds(req);
    const albumId = req.params.id;
    if (!hasAlbumReadAccess(albumId, isAdmin, unlockedIds)) {
      res.status(403).json({ error: 'Album ini terkunci. Masukkan kode akses terlebih dahulu.' });
      return;
    }
    const chain: Array<{ id: string | null; name: string }> = [];
    let currentId: string | null = albumId;
    const visited = new Set<string>();
    while (currentId && !visited.has(currentId)) {
      visited.add(currentId);
      const row = db
        .prepare('SELECT id, name, parent_id FROM albums WHERE id = ? AND deleted_at IS NULL')
        .get(currentId) as { id: string; name: string; parent_id: string | null } | undefined;
      if (!row) break;
      chain.unshift({ id: row.id, name: row.name });
      currentId = row.parent_id;
    }
    res.json({ breadcrumbs: [{ id: null, name: 'Semua Album' }, ...chain] });
  });

  app.post('/api/albums', requireContributorOrAdmin, async (req, res) => {
    const parsed = createAlbumSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Data album tidak valid.' });
      return;
    }
    const { name, description, parentId, isPrivate, accessCode } = parsed.data;
    const isAdmin = isAdminRequest(req);
    const unlockedIds = getUnlockedAlbumIds(req);
    if (isPrivate && !isAdmin) {
      res.status(403).json({ error: 'Hanya Admin yang dapat membuat album privat terkunci.' });
      return;
    }
    if (parentId) {
      const parentExists = db
        .prepare('SELECT id FROM albums WHERE id = ? AND deleted_at IS NULL')
        .get(parentId);
      if (!parentExists) {
        res.status(404).json({ error: 'Album induk tidak ditemukan.' });
        return;
      }
      if (!hasAlbumReadAccess(parentId, isAdmin, unlockedIds)) {
        res.status(403).json({ error: 'Tidak memiliki izin membuat sub-album di dalam album privat terkunci.' });
        return;
      }
    }
    if (isPrivate && accessCode.length < 3) {
      res.status(400).json({ error: 'Kode akses album privat minimal 3 karakter.' });
      return;
    }
    const id = `alb-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    const codeHash = isPrivate ? await hashSecretAsync(accessCode) : null;
    const createdBy = getAuthenticatedUserId(req) || (isAdmin ? 'admin' : null);

    db.prepare(
      'INSERT INTO albums (id, name, description, parent_id, is_private, access_code_hash, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(id, name, description, parentId, isPrivate ? 1 : 0, codeHash, createdBy, now);

    let driveSynced = false;
    if (isServerDriveActive()) {
      try {
        const folderId = await ensureAlbumDriveFolderOnServer(id);
        driveSynced = Boolean(folderId);
      } catch {
        driveSynced = false;
      }
    }

    const row = db
      .prepare('SELECT a.*, u.name as created_by_name FROM albums a LEFT JOIN users u ON u.id = a.created_by WHERE a.id = ?')
      .get(id) as AlbumRow;
    const actor = getRequestActor(req);
    recordActivityLog({
      ...actor,
      action: 'album_created',
      entityType: 'album',
      entityId: id,
      entityName: name,
      details: driveSynced ? 'Album dibuat dan disinkronkan ke Google Drive' : 'Album baru dibuat di workspace',
    });
    broadcastWorkspaceEvent('album:created');
    res.status(201).json({ album: serializeAlbum(row, isAdmin, new Set()), driveSynced });
  });

  app.patch('/api/albums/:id', requireAdmin, async (req, res) => {
    const parsed = updateAlbumSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Pembaruan album tidak valid.' });
      return;
    }
    const existing = db
      .prepare('SELECT * FROM albums WHERE id = ? AND deleted_at IS NULL')
      .get(req.params.id) as AlbumRow | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Album tidak ditemukan.' });
      return;
    }

    const nextName = parsed.data.name ?? existing.name;
    const nextDescription = parsed.data.description ?? existing.description;
    const nextParentId =
      parsed.data.parentId !== undefined ? parsed.data.parentId : existing.parent_id;

    if (nextParentId === existing.id) {
      res.status(400).json({ error: 'Album tidak bisa menjadi induk bagi dirinya sendiri.' });
      return;
    }
    if (nextParentId) {
      const descendants = getDescendantAlbumIds(existing.id, true, new Set());
      if (descendants.includes(nextParentId)) {
        res.status(400).json({ error: 'Tidak dapat memindahkan album ke dalam sub-albumnya sendiri.' });
        return;
      }
      const parentExists = db
        .prepare('SELECT id FROM albums WHERE id = ? AND deleted_at IS NULL')
        .get(nextParentId);
      if (!parentExists) {
        res.status(404).json({ error: 'Album induk tujuan tidak ditemukan.' });
        return;
      }
    }

    let nextIsPrivate = existing.is_private;
    let nextCodeHash = existing.access_code_hash;
    if (parsed.data.isPrivate !== undefined) {
      nextIsPrivate = parsed.data.isPrivate ? 1 : 0;
      if (nextIsPrivate === 0) {
        nextCodeHash = null;
      } else {
        const newCode = parsed.data.accessCode?.trim() || '';
        if (newCode.length > 0) {
          if (newCode.length < 3) {
            res.status(400).json({ error: 'Kode akses album privat minimal 3 karakter.' });
            return;
          }
          nextCodeHash = hashSecret(newCode);
        } else if (!existing.access_code_hash) {
          res.status(400).json({ error: 'Kode akses wajib diisi untuk mengunci album.' });
          return;
        }
      }
    } else if (parsed.data.accessCode && parsed.data.accessCode.trim().length > 0) {
      if (parsed.data.accessCode.trim().length < 3) {
        res.status(400).json({ error: 'Kode akses album privat minimal 3 karakter.' });
        return;
      }
      nextCodeHash = hashSecret(parsed.data.accessCode.trim());
    }

    let nextCoverPhotoId =
      parsed.data.coverPhotoId !== undefined ? parsed.data.coverPhotoId : (existing.cover_photo_id ?? null);
    if (nextCoverPhotoId) {
      const photoExists = db
        .prepare('SELECT id FROM photos WHERE id = ? AND deleted_at IS NULL')
        .get(nextCoverPhotoId);
      if (!photoExists) {
        nextCoverPhotoId = null;
      }
    }

    db.prepare(
      `UPDATE albums
       SET name = ?, description = ?, parent_id = ?, is_private = ?, access_code_hash = ?, cover_photo_id = ?
       WHERE id = ?`
    ).run(
      nextName,
      nextDescription,
      nextParentId,
      nextIsPrivate,
      nextCodeHash,
      nextCoverPhotoId,
      existing.id
    );

    if (isServerDriveActive()) {
      await updateAlbumInAdminDriveOnServer(existing.id).catch(() => {});
    }

    const updated = db
      .prepare('SELECT a.*, u.name as created_by_name FROM albums a LEFT JOIN users u ON u.id = a.created_by WHERE a.id = ?')
      .get(existing.id) as AlbumRow;
    const actor = getRequestActor(req);
    recordActivityLog({
      ...actor,
      action: 'album_updated',
      entityType: 'album',
      entityId: existing.id,
      entityName: nextName,
      details: 'Metadata atau lokasi album diperbarui',
    });
    broadcastWorkspaceEvent('album:updated');
    res.json({ album: serializeAlbum(updated, true, new Set()) });
  });

  app.post('/api/albums/:id/unlock', async (req, res) => {
    const ip = req.ip || 'local';
    const rate = checkPinRateLimit(`album:${ip}`);
    if (!rate.allowed) {
      res.status(429).json({
        error: `Terlalu banyak percobaan kode akses. Coba lagi dalam ${rate.retryAfterSec} detik.`,
      });
      return;
    }

    const parsed = unlockAlbumSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Kode akses wajib diisi.' });
      return;
    }
    const album = db
      .prepare('SELECT * FROM albums WHERE id = ? AND deleted_at IS NULL')
      .get(req.params.id) as AlbumRow | undefined;
    if (!album) {
      res.status(404).json({ error: 'Album tidak ditemukan.' });
      return;
    }
    if (album.is_private === 0) {
      res.json({ unlocked: true, albumId: album.id });
      return;
    }
    if (!album.access_code_hash || !(await verifySecretAsync(parsed.data.accessCode, album.access_code_hash))) {
      recordPinFailure(`album:${ip}`);
      res.status(401).json({ error: 'Kode akses album tidak cocok.' });
      return;
    }
    clearPinFailures(`album:${ip}`);
    const albumToken = signPayload({ albumId: album.id, exp: Date.now() + 8 * 60 * 60 * 1000 });
    res.json({ unlocked: true, albumId: album.id, albumToken });
  });

  // Soft delete album (private albums cascade soft-delete to children & photos to prevent public leakage)
  app.delete('/api/albums/:id', requireAdmin, async (req, res) => {
    const album = db
      .prepare('SELECT id, name, parent_id, is_private, drive_folder_id FROM albums WHERE id = ? AND deleted_at IS NULL')
      .get(req.params.id) as
      | { id: string; name: string; parent_id: string | null; is_private: number; drive_folder_id: string | null }
      | undefined;
    if (!album) {
      res.status(404).json({ error: 'Album tidak ditemukan.' });
      return;
    }
    const now = new Date().toISOString();
    const isPrivateBranch = album.is_private === 1 || isAlbumOrAncestorPrivate(album.parent_id);
    const deleteTx = db.transaction(() => {
      if (isPrivateBranch) {
        const descendantIds = getDescendantAlbumIds(album.id, true, new Set());
        if (descendantIds.length > 0) {
          const ph = descendantIds.map(() => '?').join(',');
          db.prepare(`UPDATE albums SET deleted_at = ? WHERE id IN (${ph}) AND deleted_at IS NULL`).run(
            now,
            ...descendantIds
          );
          db.prepare(`UPDATE photos SET deleted_at = ? WHERE album_id IN (${ph}) AND deleted_at IS NULL`).run(
            now,
            ...descendantIds
          );
        }
      } else {
        db.prepare('UPDATE albums SET deleted_at = ? WHERE id = ?').run(now, album.id);
        db.prepare('UPDATE albums SET parent_id = ? WHERE parent_id = ? AND deleted_at IS NULL').run(
          album.parent_id,
          album.id
        );
        db.prepare('UPDATE photos SET album_id = NULL WHERE album_id = ? AND deleted_at IS NULL').run(album.id);
      }
    });
    deleteTx();

    if (album.drive_folder_id && isServerDriveActive()) {
      await setDriveItemTrashedOnServer(album.drive_folder_id, true).catch(() => false);
    }

    const actor = getRequestActor(req);
    recordActivityLog({
      ...actor,
      action: 'album_deleted',
      entityType: 'album',
      entityId: album.id,
      entityName: album.name,
      details: 'Album dipindahkan ke Tempat Sampah',
    });
    broadcastWorkspaceEvent('album:deleted');
    res.json({ deleted: true, softDeleted: true });
  });

  app.patch('/api/albums/:id/drive-link', requireAdmin, (req, res) => {
    const parsed = driveAlbumLinkSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'ID folder Google Drive tidak valid.' });
      return;
    }
    const info = db
      .prepare('UPDATE albums SET drive_folder_id = ? WHERE id = ?')
      .run(parsed.data.driveFolderId, req.params.id);
    if (info.changes === 0) {
      res.status(404).json({ error: 'Album tidak ditemukan.' });
      return;
    }
    const row = db
      .prepare('SELECT a.*, u.name as created_by_name FROM albums a LEFT JOIN users u ON u.id = a.created_by WHERE a.id = ?')
      .get(req.params.id) as AlbumRow;
    broadcastWorkspaceEvent('album:updated');
    res.json({ album: serializeAlbum(row, true, new Set()) });
  });

  // --- STORAGE UPLOAD (BINARY MULTIPART/RAW & BASE64) & SIGNED OBJECT READ ---
  app.post(
    '/api/storage/upload-binary',
    requireContributorOrAdmin,
    express.raw({ type: '*/*', limit: '50mb' }),
    async (req, res) => {
      const ip = req.ip || 'local';
      const uploadRate = checkPinRateLimit(`upload:${ip}`, 120, 5 * 60 * 1000);
      if (!uploadRate.allowed) {
        res.status(429).json({
          error: `Batas unggahan sementara tercapai. Coba lagi dalam ${uploadRate.retryAfterSec} detik.`,
        });
        return;
      }
      recordPinFailure(`upload:${ip}`, 5 * 60 * 1000);

      const contentTypeHeader = String(req.headers['content-type'] || '')
        .split(';')[0]
        .trim()
        .toLowerCase();
      const ext = VALID_MEDIA_MIME_EXT[contentTypeHeader];
      if (!ext) {
        res.status(400).json({
          error: 'Format berkas tidak didukung. Gunakan JPG, PNG, WebP, GIF, MP4, WebM, atau MOV.',
        });
        return;
      }

      const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const isVideo = contentTypeHeader.startsWith('video/');
      const maxSize = isVideo ? 45 * 1024 * 1024 : 15 * 1024 * 1024;
      if (buffer.length === 0 || buffer.length > maxSize) {
        res.status(400).json({
          error: isVideo ? 'Ukuran video maksimal 45 MB.' : 'Ukuran gambar maksimal 15 MB.',
        });
        return;
      }
      if (!matchesMediaMagicBytes(buffer, contentTypeHeader)) {
        res.status(400).json({
          error: 'Isi berkas tidak cocok dengan tipe media yang dinyatakan.',
        });
        return;
      }

      const storageKey = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${ext}`;
      const destPath = path.join(UPLOADS_DIR, storageKey);
      await fs.promises.writeFile(destPath, buffer);

      const uploadedBy = getAuthenticatedUserId(req) || (isAdminRequest(req) ? 'admin' : null);
      db.prepare(
        'INSERT INTO uploaded_objects (storage_key, uploaded_by, mime_type, file_size) VALUES (?, ?, ?, ?)'
      ).run(storageKey, uploadedBy, contentTypeHeader, buffer.length);

      res.status(201).json({
        storageKey,
        url: buildSignedObjectUrl(storageKey, false),
        fileSize: buffer.length,
        mimeType: contentTypeHeader,
        mediaType: isVideo ? 'video' : 'image',
      });
    }
  );

  app.post(
    '/api/storage/upload',
    requireContributorOrAdmin,
    express.json({ limit: '22mb' }),
    async (req, res) => {
      const ip = req.ip || 'local';
      const uploadRate = checkPinRateLimit(`upload:${ip}`, 120, 5 * 60 * 1000);
      if (!uploadRate.allowed) {
        res.status(429).json({
          error: `Batas unggahan sementara tercapai. Coba lagi dalam ${uploadRate.retryAfterSec} detik.`,
        });
        return;
      }
      recordPinFailure(`upload:${ip}`, 5 * 60 * 1000);

      const parsed = uploadBase64Schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Payload unggahan berkas tidak valid.' });
        return;
      }
      const { mimeType, dataBase64 } = parsed.data;
      const normalizedMime = mimeType.toLowerCase();
      const ext = VALID_MEDIA_MIME_EXT[normalizedMime];
      if (!ext) {
        res.status(400).json({ error: 'Format berkas tidak didukung.' });
        return;
      }
      const cleanBase64 = dataBase64.includes(',') ? dataBase64.split(',')[1] : dataBase64;
      const buffer = Buffer.from(cleanBase64, 'base64');
      const isVideo = normalizedMime.startsWith('video/');
      const maxSize = isVideo ? 45 * 1024 * 1024 : 15 * 1024 * 1024;
      if (buffer.length === 0 || buffer.length > maxSize) {
        res.status(400).json({ error: isVideo ? 'Ukuran video maksimal 45 MB.' : 'Ukuran gambar maksimal 15 MB.' });
        return;
      }
      if (!matchesMediaMagicBytes(buffer, normalizedMime)) {
        res.status(400).json({ error: 'Isi berkas tidak cocok dengan tipe media yang dinyatakan.' });
        return;
      }

      const storageKey = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${ext}`;
      const destPath = path.join(UPLOADS_DIR, storageKey);
      await fs.promises.writeFile(destPath, buffer);

      const uploadedBy = getAuthenticatedUserId(req) || (isAdminRequest(req) ? 'admin' : null);
      db.prepare(
        'INSERT INTO uploaded_objects (storage_key, uploaded_by, mime_type, file_size) VALUES (?, ?, ?, ?)'
      ).run(storageKey, uploadedBy, normalizedMime, buffer.length);

      res.status(201).json({
        storageKey,
        url: buildSignedObjectUrl(storageKey, false),
        fileSize: buffer.length,
        mimeType: normalizedMime,
        mediaType: isVideo ? 'video' : 'image',
      });
    }
  );

  app.get('/api/storage/object', async (req, res) => {
    const key = typeof req.query.key === 'string' ? req.query.key : '';
    const exp = Number(req.query.exp);
    const dl = req.query.dl === '1' ? '1' : '0';
    const sig = typeof req.query.sig === 'string' ? req.query.sig : '';

    if (!isSafeStorageKey(key) || !Number.isFinite(exp) || Date.now() > exp || !sig) {
      res.status(403).json({ error: 'Tautan berkas tidak valid atau telah kedaluwarsa.' });
      return;
    }

    const expectedSig = crypto
      .createHmac('sha256', SESSION_SECRET)
      .update(`${key}:${exp}:${dl}`)
      .digest('base64url');

    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      res.status(403).json({ error: 'Tanda tangan tautan tidak sah.' });
      return;
    }

    const safeFile = path.basename(key);
    const fullPath = path.resolve(UPLOADS_DIR, safeFile);
    if (!fullPath.startsWith(path.resolve(UPLOADS_DIR) + path.sep)) {
      res.status(403).json({ error: 'Jalur berkas tidak sah.' });
      return;
    }

    if (!fs.existsSync(fullPath)) {
      // Automatically hydrate missing local media from the unified Google Drive database on demand
      const hydrated = await hydrateStorageKeyFromDrive(safeFile).catch(() => false);
      if (!hydrated || !fs.existsSync(fullPath)) {
        res.status(404).json({ error: 'Berkas tidak ditemukan.' });
        return;
      }
    }

    res.setHeader('Cache-Control', 'private, no-store');
    if (dl === '1') {
      if (!canContributeRequest(req)) {
        res.status(403).json({
          error: 'Penonton hanya dapat melihat galeri dan tidak diizinkan mengunduh foto.',
        });
        return;
      }
      res.setHeader('Content-Disposition', `attachment; filename="${safeFile}"`);
    }
    res.sendFile(fullPath);
  });

  // --- PUBLIC SHOWCASE (Landing Page & Login Slideshow) ---
  app.get('/api/showcase', (_req, res) => {
    const blockedAlbumIds = getInaccessibleAlbumIds(false, new Set());
    const conditions: string[] = [
      'p.deleted_at IS NULL',
      '(p.album_id IS NULL OR a.deleted_at IS NULL)',
      "p.media_type != 'video'",
    ];
    const params: unknown[] = [];

    if (blockedAlbumIds.length > 0) {
      const placeholders = blockedAlbumIds.map(() => '?').join(',');
      conditions.push(`(p.album_id IS NULL OR p.album_id NOT IN (${placeholders}))`);
      params.push(...blockedAlbumIds);
    }

    const whereSql = conditions.join(' AND ');
    const countRow = db
      .prepare(
        `SELECT COUNT(*) as total
         FROM photos p
         LEFT JOIN albums a ON a.id = p.album_id
         WHERE ${whereSql}`
      )
      .get(...params) as { total: number };

    const albumCountRow = db
      .prepare('SELECT COUNT(*) as total FROM albums WHERE deleted_at IS NULL AND is_private = 0')
      .get() as { total: number };

    const rows = db
      .prepare(
        `SELECT p.*, a.name as album_name, u.name as uploaded_by_name
         FROM photos p
         LEFT JOIN albums a ON a.id = p.album_id
         LEFT JOIN users u ON u.id = p.uploaded_by
         WHERE ${whereSql}
         ORDER BY COALESCE(p.taken_at, p.created_at) DESC, p.created_at DESC
         LIMIT 12`
      )
      .all(...params) as PhotoRow[];

    res.json({
      photos: rows.map((row) => serializePhoto(row, undefined, { isAdmin: false, canDownload: false, canEdit: false })),
      totalPhotos: countRow.total,
      totalAlbums: albumCountRow.total,
    });
  });

  // --- PHOTOS ---
  app.get('/api/photos', (req, res) => {
    const isAdmin = isAdminRequest(req);
    const userId = getAuthenticatedUserId(req);
    if (isGalleryPrivacyGateEnabled() && !isAdmin && !userId) {
      res.status(401).json({ error: 'Galeri bersifat privat. Silakan masuk terlebih dahulu.' });
      return;
    }
    const unlockedIds = getUnlockedAlbumIds(req);
    const albumId = typeof req.query.albumId === 'string' && req.query.albumId.trim() ? req.query.albumId.trim() : null;
    const favoritesOnly = req.query.favorites === '1';
    const search = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const sort = typeof req.query.sort === 'string' ? req.query.sort : 'newest';
    const mediaType = typeof req.query.mediaType === 'string' ? req.query.mediaType : 'all';
    const syncStatus = typeof req.query.syncStatus === 'string' ? req.query.syncStatus : 'all';
    const dateFromRaw = typeof req.query.dateFrom === 'string' && req.query.dateFrom ? Date.parse(req.query.dateFrom) : NaN;
    const dateToStr = typeof req.query.dateTo === 'string' ? req.query.dateTo.trim() : '';
    const dateToRaw = dateToStr
      ? Date.parse(dateToStr.includes('T') ? dateToStr : `${dateToStr}T23:59:59.999Z`)
      : NaN;
    const limit = Math.min(Math.max(Number(req.query.limit) || 48, 1), 200);
    const offset = Math.max(Number(req.query.offset) || 0, 0);

    if (albumId && !hasAlbumReadAccess(albumId, isAdmin, unlockedIds)) {
      res.status(403).json({ error: 'Album ini terkunci.' });
      return;
    }

    let favoriteSet: Set<string> | undefined;
    if (userId) {
      const favRows = db
        .prepare('SELECT photo_id FROM user_favorites WHERE user_id = ?')
        .all(userId) as Array<{ photo_id: string }>;
      favoriteSet = new Set(favRows.map((r) => r.photo_id));
    }

    let orderClause = 'COALESCE(p.taken_at, p.created_at) DESC, p.created_at DESC';
    if (sort === 'oldest') {
      orderClause = 'COALESCE(p.taken_at, p.created_at) ASC, p.created_at ASC';
    } else if (sort === 'title_asc') {
      orderClause = 'p.title COLLATE NOCASE ASC';
    } else if (sort === 'size_desc') {
      orderClause = 'p.file_size DESC, p.created_at DESC';
    }

    const conditions: string[] = ['p.deleted_at IS NULL'];
    const params: unknown[] = [];

    const blockedAlbumIds = getInaccessibleAlbumIds(isAdmin, unlockedIds);
    if (blockedAlbumIds.length > 0) {
      const placeholders = blockedAlbumIds.map(() => '?').join(',');
      conditions.push(`(p.album_id IS NULL OR p.album_id NOT IN (${placeholders}))`);
      params.push(...blockedAlbumIds);
    }

    // Exclude photos whose parent album was soft-deleted
    conditions.push('(p.album_id IS NULL OR a.deleted_at IS NULL)');

    if (albumId) {
      conditions.push('p.album_id = ?');
      params.push(albumId);
    }

    if (favoritesOnly) {
      if (userId) {
        conditions.push('EXISTS (SELECT 1 FROM user_favorites uf WHERE uf.photo_id = p.id AND uf.user_id = ?)');
        params.push(userId);
      } else {
        conditions.push('p.is_favorite = 1');
      }
    }

    if (mediaType === 'image') {
      conditions.push("p.media_type != 'video'");
    } else if (mediaType === 'video') {
      conditions.push("p.media_type = 'video'");
    }

    if (syncStatus === 'synced') {
      conditions.push("p.drive_file_id IS NOT NULL AND p.drive_file_id <> ''");
    } else if (syncStatus === 'unsynced') {
      conditions.push("(p.drive_file_id IS NULL OR p.drive_file_id = '')");
    }

    if (!Number.isNaN(dateFromRaw)) {
      conditions.push('COALESCE(p.taken_at, p.created_at) >= ?');
      params.push(new Date(dateFromRaw).toISOString());
    }
    if (!Number.isNaN(dateToRaw)) {
      conditions.push('COALESCE(p.taken_at, p.created_at) <= ?');
      params.push(new Date(dateToRaw).toISOString());
    }

    if (search) {
      const escapedSearch = search.replace(/[\\%_]/g, '\\$&');
      const pattern = `%${escapedSearch}%`;
      conditions.push(
        "(LOWER(p.title) LIKE ? ESCAPE '\\' OR LOWER(p.caption) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(a.name, '')) LIKE ? ESCAPE '\\')"
      );
      params.push(pattern, pattern, pattern);
    }

    const whereSql = conditions.join(' AND ');
    const countRow = db
      .prepare(
        `SELECT COUNT(*) as total
         FROM photos p
         LEFT JOIN albums a ON a.id = p.album_id
         WHERE ${whereSql}`
      )
      .get(...params) as { total: number };

    const rows = db
      .prepare(
        `SELECT p.*, a.name as album_name, u.name as uploaded_by_name
         FROM photos p
         LEFT JOIN albums a ON a.id = p.album_id
         LEFT JOIN users u ON u.id = p.uploaded_by
         WHERE ${whereSql}
         ORDER BY ${orderClause}
         LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset) as PhotoRow[];

    const canAct = canContributeRequest(req);
    const viewer = { isAdmin, userId, canDownload: canAct, canEdit: canAct };
    const nextOffset = offset + rows.length;
    res.json({
      photos: rows.map((row) => serializePhoto(row, favoriteSet, viewer)),
      total: countRow.total,
      hasMore: nextOffset < countRow.total,
      nextOffset,
    });
  });

  app.post('/api/photos', requireContributorOrAdmin, async (req, res) => {
    const parsed = createPhotoSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Data foto tidak valid.' });
      return;
    }
    const {
      albumId,
      title,
      caption,
      storageKey,
      thumbKey,
      mediaType,
      mimeType,
      fileSize,
      width,
      height,
      takenAt,
      exif,
    } = parsed.data;
    const isAdmin = isAdminRequest(req);
    const userId = getAuthenticatedUserId(req);
    const unlockedIds = getUnlockedAlbumIds(req);
    if (albumId) {
      const albumExists = db
        .prepare('SELECT id FROM albums WHERE id = ? AND deleted_at IS NULL')
        .get(albumId);
      if (!albumExists) {
        res.status(404).json({ error: 'Album tujuan tidak ditemukan.' });
        return;
      }
      if (!hasAlbumReadAccess(albumId, isAdmin, unlockedIds)) {
        res.status(403).json({ error: 'Tidak memiliki izin mengunggah ke album privat terkunci.' });
        return;
      }
    }
    const cleanStorageKey = path.basename(storageKey);
    const cleanThumbKey = thumbKey ? path.basename(thumbKey) : null;
    if (!isSafeStorageKey(cleanStorageKey) || (cleanThumbKey && !isSafeStorageKey(cleanThumbKey))) {
      res.status(400).json({ error: 'Kunci berkas unggahan tidak valid.' });
      return;
    }
    const filePath = path.join(UPLOADS_DIR, cleanStorageKey);
    if (!fs.existsSync(filePath)) {
      res.status(400).json({ error: 'Berkas unggahan tidak ditemukan di penyimpanan.' });
      return;
    }

    const uploadedBy = userId || (isAdmin ? 'admin' : null);
    const alreadyClaimed = db
      .prepare('SELECT id FROM photos WHERE storage_key = ? OR thumb_key = ? LIMIT 1')
      .get(cleanStorageKey, cleanStorageKey);
    if (alreadyClaimed) {
      res.status(409).json({ error: 'Berkas unggahan ini sudah terpakai oleh media lain.' });
      return;
    }
    const objReceipt = db
      .prepare('SELECT uploaded_by, mime_type, file_size FROM uploaded_objects WHERE storage_key = ?')
      .get(cleanStorageKey) as { uploaded_by: string | null; mime_type: string; file_size: number } | undefined;
    if (!isAdmin) {
      if (!objReceipt || !objReceipt.uploaded_by || objReceipt.uploaded_by !== uploadedBy) {
        res.status(403).json({ error: 'Anda tidak memiliki izin menggunakan berkas unggahan ini.' });
        return;
      }
      if (cleanThumbKey) {
        const thumbReceipt = db
          .prepare('SELECT uploaded_by FROM uploaded_objects WHERE storage_key = ?')
          .get(cleanThumbKey) as { uploaded_by: string | null } | undefined;
        if (!thumbReceipt || !thumbReceipt.uploaded_by || thumbReceipt.uploaded_by !== uploadedBy) {
          res.status(403).json({ error: 'Anda tidak memiliki izin menggunakan thumbnail unggahan ini.' });
          return;
        }
      }
    }

    const id = `pho-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    const effectiveTakenAt = takenAt && !Number.isNaN(Date.parse(takenAt)) ? new Date(takenAt).toISOString() : now;
    const effectiveMime = objReceipt?.mime_type || mimeType;
    const effectiveMediaType = effectiveMime.startsWith('video/') ? 'video' : mediaType;
    const effectiveSize = objReceipt?.file_size || fileSize || fs.statSync(filePath).size;
    const exifJson = exif ? JSON.stringify(exif) : null;

    db.prepare(
      `INSERT INTO photos (
         id, album_id, title, caption, storage_type, storage_key, thumb_key,
         media_type, mime_type, file_size, width, height, is_favorite, exif_json, uploaded_by, taken_at, created_at
       )
       VALUES (?, ?, ?, ?, 'upload', ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`
    ).run(
      id,
      albumId,
      title,
      caption,
      cleanStorageKey,
      cleanThumbKey,
      effectiveMediaType,
      effectiveMime,
      effectiveSize,
      width,
      height,
      exifJson,
      uploadedBy,
      effectiveTakenAt,
      now
    );
    db.prepare('DELETE FROM uploaded_objects WHERE storage_key = ?').run(cleanStorageKey);
    if (cleanThumbKey) {
      db.prepare('DELETE FROM uploaded_objects WHERE storage_key = ?').run(cleanThumbKey);
    }

    let driveSynced = false;
    if (isServerDriveActive()) {
      try {
        const synced = await uploadPhotoToAdminDriveOnServer(id);
        driveSynced = Boolean(synced?.driveFileId);
      } catch {
        driveSynced = false;
      }
    }

    const row = db
      .prepare(
        `SELECT p.*, a.name as album_name, u.name as uploaded_by_name
         FROM photos p
         LEFT JOIN albums a ON a.id = p.album_id
         LEFT JOIN users u ON u.id = p.uploaded_by
         WHERE p.id = ?`
      )
      .get(id) as PhotoRow;

    const actor = getRequestActor(req);
    recordActivityLog({
      ...actor,
      action: 'photo_uploaded',
      entityType: 'photo',
      entityId: id,
      entityName: title,
      details: `${row.album_name ? `Album "${row.album_name}"` : 'Galeri Utama'}${driveSynced ? ' · tersimpan di Google Drive' : ''}`,
    });
    broadcastWorkspaceEvent('photo:created');

    res.status(201).json({
      photo: serializePhoto(row, undefined, {
        isAdmin: isAdminRequest(req),
        userId: getAuthenticatedUserId(req),
        canDownload: true,
        canEdit: true,
      }),
      driveSynced,
    });
  });

  app.patch('/api/photos/:id', async (req, res) => {
    const isAdmin = isAdminRequest(req);
    const userId = getAuthenticatedUserId(req);
    if (!isAdmin && !userId) {
      res.status(401).json({ error: 'Silakan masuk terlebih dahulu untuk mengedit foto.' });
      return;
    }
    if (!canContributeRequest(req)) {
      res.status(403).json({ error: 'Penonton hanya dapat melihat galeri dan tidak diizinkan mengedit foto.' });
      return;
    }

    const parsed = updatePhotoSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Data pembaruan foto tidak valid.' });
      return;
    }
    const existing = db
      .prepare('SELECT * FROM photos WHERE id = ? AND deleted_at IS NULL')
      .get(req.params.id) as PhotoRow | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Foto tidak ditemukan.' });
      return;
    }
    if (!isAdmin && (!existing.uploaded_by || existing.uploaded_by !== userId)) {
      res.status(403).json({ error: 'Hanya pengunggah asli atau Admin yang dapat mengubah metadata foto ini.' });
      return;
    }

    const nextAlbumId = parsed.data.albumId !== undefined ? parsed.data.albumId : existing.album_id;
    const unlockedIds = getUnlockedAlbumIds(req);
    if (nextAlbumId) {
      const albumExists = db
        .prepare('SELECT id FROM albums WHERE id = ? AND deleted_at IS NULL')
        .get(nextAlbumId);
      if (!albumExists) {
        res.status(404).json({ error: 'Album tujuan tidak ditemukan.' });
        return;
      }
      if (!hasAlbumReadAccess(nextAlbumId, isAdmin, unlockedIds)) {
        res.status(403).json({ error: 'Tidak memiliki izin memindahkan media ke album privat terkunci.' });
        return;
      }
    }

    const nextTitle = parsed.data.title ?? existing.title;
    const nextCaption = parsed.data.caption ?? existing.caption;
    const nextTakenAt =
      parsed.data.takenAt && !Number.isNaN(Date.parse(parsed.data.takenAt))
        ? new Date(parsed.data.takenAt).toISOString()
        : existing.taken_at;

    db.prepare('UPDATE photos SET title = ?, caption = ?, album_id = ?, taken_at = ? WHERE id = ?').run(
      nextTitle,
      nextCaption,
      nextAlbumId,
      nextTakenAt,
      existing.id
    );

    if (existing.drive_file_id && isServerDriveActive()) {
      await updatePhotoInAdminDriveOnServer(existing.id).catch(() => {});
    }

    const row = db
      .prepare(
        `SELECT p.*, a.name as album_name, u.name as uploaded_by_name
         FROM photos p
         LEFT JOIN albums a ON a.id = p.album_id
         LEFT JOIN users u ON u.id = p.uploaded_by
         WHERE p.id = ?`
      )
      .get(existing.id) as PhotoRow;
    const actor = getRequestActor(req);
    recordActivityLog({
      ...actor,
      action: 'photo_updated',
      entityType: 'photo',
      entityId: existing.id,
      entityName: nextTitle,
      details: row.album_name ? `Metadata diperbarui (${row.album_name})` : 'Metadata diperbarui',
    });
    broadcastWorkspaceEvent('photo:updated');
    res.json({ photo: serializePhoto(row, undefined, { isAdmin, userId, canDownload: true, canEdit: true }) });
  });

  app.patch('/api/photos/:id/favorite', (req, res) => {
    const isAdmin = isAdminRequest(req);
    const userId = getAuthenticatedUserId(req);
    if (!isAdmin && !userId) {
      res.status(401).json({ error: 'Silakan masuk ke akun Anda terlebih dahulu untuk menandai favorit.' });
      return;
    }
    const unlockedIds = getUnlockedAlbumIds(req);
    const photo = db
      .prepare('SELECT * FROM photos WHERE id = ? AND deleted_at IS NULL')
      .get(req.params.id) as PhotoRow | undefined;
    if (!photo) {
      res.status(404).json({ error: 'Foto tidak ditemukan.' });
      return;
    }
    if (!hasAlbumReadAccess(photo.album_id, isAdmin, unlockedIds)) {
      res.status(403).json({ error: 'Tidak memiliki izin akses ke album foto ini.' });
      return;
    }

    if (userId) {
      const existing = db
        .prepare('SELECT 1 FROM user_favorites WHERE user_id = ? AND photo_id = ?')
        .get(userId, photo.id);
      if (existing) {
        db.prepare('DELETE FROM user_favorites WHERE user_id = ? AND photo_id = ?').run(userId, photo.id);
        res.json({ id: photo.id, isFavorite: false });
      } else {
        db.prepare('INSERT INTO user_favorites (user_id, photo_id) VALUES (?, ?)').run(userId, photo.id);
        res.json({ id: photo.id, isFavorite: true });
      }
      return;
    }

    const nextFav = photo.is_favorite === 1 ? 0 : 1;
    db.prepare('UPDATE photos SET is_favorite = ? WHERE id = ?').run(nextFav, photo.id);
    res.json({ id: photo.id, isFavorite: nextFav === 1 });
  });

  app.patch('/api/photos/:id/drive-link', requireAdmin, (req, res) => {
    const parsed = drivePhotoLinkSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Metadata Google Drive foto tidak valid.' });
      return;
    }
    const info = db
      .prepare('UPDATE photos SET drive_file_id = ?, drive_web_url = ? WHERE id = ?')
      .run(parsed.data.driveFileId, parsed.data.driveWebUrl, req.params.id);
    if (info.changes === 0) {
      res.status(404).json({ error: 'Foto tidak ditemukan.' });
      return;
    }
    const row = db
      .prepare(
        `SELECT p.*, a.name as album_name, u.name as uploaded_by_name
         FROM photos p
         LEFT JOIN albums a ON a.id = p.album_id
         LEFT JOIN users u ON u.id = p.uploaded_by
         WHERE p.id = ?`
      )
      .get(req.params.id) as PhotoRow;
    broadcastWorkspaceEvent('photo:updated');
    res.json({ photo: serializePhoto(row, undefined, { isAdmin: true }) });
  });

  // Soft delete photo (Admin only — collaborative users & viewers cannot delete photos)
  app.delete('/api/photos/:id', requireAdmin, async (req, res) => {
    const photo = db
      .prepare('SELECT * FROM photos WHERE id = ? AND deleted_at IS NULL')
      .get(req.params.id) as PhotoRow | undefined;
    if (!photo) {
      res.status(404).json({ error: 'Foto tidak ditemukan.' });
      return;
    }
    const now = new Date().toISOString();
    db.prepare('UPDATE photos SET deleted_at = ? WHERE id = ?').run(now, photo.id);

    if (photo.drive_file_id && isServerDriveActive()) {
      await setDriveItemTrashedOnServer(photo.drive_file_id, true).catch(() => false);
    }

    const actor = getRequestActor(req);
    recordActivityLog({
      ...actor,
      action: 'photo_deleted',
      entityType: 'photo',
      entityId: photo.id,
      entityName: photo.title,
      details: 'Media dipindahkan ke Tempat Sampah',
    });
    broadcastWorkspaceEvent('photo:deleted');
    res.json({ deleted: true, softDeleted: true });
  });

  // --- BATCH PHOTO ACTIONS ---
  app.post('/api/photos/batch-move', requireAdmin, async (req, res) => {
    const parsed = batchMoveSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Permintaan pindah massal tidak valid.' });
      return;
    }
    const { photoIds, targetAlbumId } = parsed.data;
    if (targetAlbumId) {
      const albumExists = db
        .prepare('SELECT id FROM albums WHERE id = ? AND deleted_at IS NULL')
        .get(targetAlbumId);
      if (!albumExists) {
        res.status(404).json({ error: 'Album tujuan tidak ditemukan.' });
        return;
      }
    }
    const stmt = db.prepare('UPDATE photos SET album_id = ? WHERE id = ? AND deleted_at IS NULL');
    const moveTx = db.transaction((ids: string[]) => {
      let movedCount = 0;
      for (const id of ids) {
        const info = stmt.run(targetAlbumId, id);
        movedCount += info.changes;
      }
      return movedCount;
    });
    const movedCount = moveTx(photoIds);

    if (isServerDriveActive()) {
      void (async () => {
        for (const id of photoIds) {
          await updatePhotoInAdminDriveOnServer(id).catch(() => {});
        }
      })();
    }

    const targetAlbumRow = targetAlbumId
      ? (db.prepare('SELECT name FROM albums WHERE id = ?').get(targetAlbumId) as { name: string } | undefined)
      : undefined;
    const actor = getRequestActor(req);
    recordActivityLog({
      ...actor,
      action: 'photo_batch_moved',
      entityType: 'photo',
      entityName: `${movedCount} media`,
      details: `Dipindahkan ke ${targetAlbumRow?.name || 'Galeri Utama'}`,
    });
    broadcastWorkspaceEvent('photo:updated');
    res.json({ movedCount, targetAlbumId });
  });

  // Batch soft-delete photos (moves to Trash)
  app.post('/api/photos/batch-delete', requireAdmin, async (req, res) => {
    const parsed = batchDeleteSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Permintaan hapus massal tidak valid.' });
      return;
    }
    const { photoIds } = parsed.data;
    const now = new Date().toISOString();
    const idPlaceholders = photoIds.map(() => '?').join(',');
    const driveIds = (
      db
        .prepare(
          `SELECT drive_file_id FROM photos WHERE id IN (${idPlaceholders}) AND deleted_at IS NULL AND drive_file_id IS NOT NULL`
        )
        .all(...photoIds) as Array<{ drive_file_id: string }>
    ).map((r) => r.drive_file_id);

    const stmt = db.prepare('UPDATE photos SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL');

    const deleteTx = db.transaction((ids: string[]) => {
      let deletedCount = 0;
      for (const id of ids) {
        const info = stmt.run(now, id);
        deletedCount += info.changes;
      }
      return deletedCount;
    });

    const deletedCount = deleteTx(photoIds);

    if (isServerDriveActive() && driveIds.length > 0) {
      void (async () => {
        for (const driveId of driveIds) {
          await setDriveItemTrashedOnServer(driveId, true).catch(() => false);
        }
      })();
    }

    const actor = getRequestActor(req);
    recordActivityLog({
      ...actor,
      action: 'photo_batch_deleted',
      entityType: 'photo',
      entityName: `${deletedCount} media`,
      details: `${deletedCount} media dipindahkan ke Tempat Sampah`,
    });
    broadcastWorkspaceEvent('photo:deleted');
    res.json({ deletedCount, softDeleted: true });
  });

  // --- TRASH (SOFT DELETE MANAGEMENT) ---
  app.get('/api/trash', requireAdmin, (_req, res) => {
    const albumRows = db
      .prepare('SELECT * FROM albums WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC')
      .all() as AlbumRow[];
    const photoRows = db
      .prepare(
        `SELECT p.*, a.name as album_name
         FROM photos p
         LEFT JOIN albums a ON a.id = p.album_id
         WHERE p.deleted_at IS NOT NULL
         ORDER BY p.deleted_at DESC`
      )
      .all() as PhotoRow[];

    res.json({
      albums: albumRows.map((r) => serializeAlbum(r, true, new Set())),
      photos: photoRows.map((row) => serializePhoto(row)),
    });
  });

  app.post('/api/trash/restore', requireAdmin, async (req, res) => {
    const parsed = trashActionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Permintaan pemulihan tidak valid.' });
      return;
    }
    const { albumIds, photoIds } = parsed.data;
    const restoredDriveIds: string[] = [];

    const restoreTx = db.transaction(() => {
      let restoredAlbums = 0;
      let restoredPhotos = 0;
      for (const id of albumIds) {
        const row = db
          .prepare('SELECT parent_id, drive_folder_id FROM albums WHERE id = ? AND deleted_at IS NOT NULL')
          .get(id) as { parent_id: string | null; drive_folder_id?: string | null } | undefined;
        if (!row) continue;
        let nextParentId = row.parent_id;
        if (nextParentId) {
          const activeParent = db
            .prepare('SELECT id FROM albums WHERE id = ? AND deleted_at IS NULL')
            .get(nextParentId);
          if (!activeParent && !albumIds.includes(nextParentId)) {
            nextParentId = null;
          }
        }
        const info = db
          .prepare('UPDATE albums SET deleted_at = NULL, parent_id = ? WHERE id = ? AND deleted_at IS NOT NULL')
          .run(nextParentId, id);
        restoredAlbums += info.changes;
        if (info.changes > 0 && row.drive_folder_id) {
          restoredDriveIds.push(row.drive_folder_id);
        }
      }
      for (const id of photoIds) {
        const row = db
          .prepare('SELECT id, album_id, drive_file_id FROM photos WHERE id = ? AND deleted_at IS NOT NULL')
          .get(id) as { id: string; album_id: string | null; drive_file_id?: string | null } | undefined;
        if (!row) continue;
        let nextAlbumId = row.album_id;
        if (nextAlbumId) {
          const activeAlbum = db
            .prepare('SELECT id FROM albums WHERE id = ? AND deleted_at IS NULL')
            .get(nextAlbumId);
          if (!activeAlbum) {
            nextAlbumId = null;
          }
        }
        const info = db
          .prepare('UPDATE photos SET deleted_at = NULL, album_id = ? WHERE id = ?')
          .run(nextAlbumId, id);
        restoredPhotos += info.changes;
        if (info.changes > 0 && row.drive_file_id) {
          restoredDriveIds.push(row.drive_file_id);
        }
      }
      return { restoredAlbums, restoredPhotos };
    });
    const result = restoreTx();

    if (isServerDriveActive() && restoredDriveIds.length > 0) {
      void (async () => {
        for (const driveId of restoredDriveIds) {
          await setDriveItemTrashedOnServer(driveId, false).catch(() => false);
        }
      })();
    }

    const actor = getRequestActor(req);
    recordActivityLog({
      ...actor,
      action: 'trash_restored',
      entityType: 'system',
      entityName: 'Pemulihan Sampah',
      details: `${result.restoredAlbums} album & ${result.restoredPhotos} media dipulihkan`,
    });
    broadcastWorkspaceEvent('gallery:changed');
    res.json(result);
  });

  app.delete('/api/trash/purge', requireAdmin, (req, res) => {
    const parsed = trashActionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Permintaan hapus permanen tidak valid.' });
      return;
    }
    const { albumIds, photoIds, emptyAll } = parsed.data;
    const keysToDelete: string[] = [];

    const purgeTx = db.transaction(() => {
      let purgedAlbums = 0;
      let purgedPhotos = 0;

      if (emptyAll) {
        const trashedPhotos = db
          .prepare('SELECT id, storage_type, storage_key, thumb_key FROM photos WHERE deleted_at IS NOT NULL')
          .all() as Array<{ id: string; storage_type: string; storage_key: string; thumb_key: string | null }>;
        for (const p of trashedPhotos) {
          if (p.storage_type === 'upload') {
            keysToDelete.push(p.storage_key);
            if (p.thumb_key) keysToDelete.push(p.thumb_key);
          }
        }
        purgedPhotos = db.prepare('DELETE FROM photos WHERE deleted_at IS NOT NULL').run().changes;
        purgedAlbums = db.prepare('DELETE FROM albums WHERE deleted_at IS NOT NULL').run().changes;
      } else {
        for (const id of photoIds) {
          const p = db
            .prepare('SELECT id, storage_type, storage_key, thumb_key FROM photos WHERE id = ? AND deleted_at IS NOT NULL')
            .get(id) as
            | { id: string; storage_type: string; storage_key: string; thumb_key: string | null }
            | undefined;
          if (!p) continue;
          if (p.storage_type === 'upload') {
            keysToDelete.push(p.storage_key);
            if (p.thumb_key) keysToDelete.push(p.thumb_key);
          }
          purgedPhotos += db.prepare('DELETE FROM photos WHERE id = ?').run(id).changes;
        }
        for (const id of albumIds) {
          purgedAlbums += db.prepare('DELETE FROM albums WHERE id = ? AND deleted_at IS NOT NULL').run(id).changes;
        }
      }

      return { purgedAlbums, purgedPhotos };
    });

    const result = purgeTx();
    for (const key of keysToDelete) {
      const stillReferenced = db
        .prepare('SELECT 1 FROM photos WHERE storage_key = ? OR thumb_key = ? LIMIT 1')
        .get(key, key);
      if (!stillReferenced) {
        unlinkStorageFile(key);
      }
    }
    const actor = getRequestActor(req);
    recordActivityLog({
      ...actor,
      action: 'trash_purged',
      entityType: 'system',
      entityName: 'Hapus Permanen Sampah',
      details: `${result.purgedAlbums} album & ${result.purgedPhotos} media dihapus permanen`,
    });
    broadcastWorkspaceEvent('gallery:changed');
    res.json(result);
  });

  // --- BACKUP EXPORT ---
  app.get('/api/backup/export', requireAdmin, (_req, res) => {
    const albums = db
      .prepare('SELECT * FROM albums WHERE deleted_at IS NULL ORDER BY created_at ASC')
      .all() as AlbumRow[];
    const photos = db
      .prepare(
        `SELECT p.*, a.name as album_name
         FROM photos p
         LEFT JOIN albums a ON a.id = p.album_id
         WHERE p.deleted_at IS NULL
         ORDER BY p.created_at ASC`
      )
      .all() as PhotoRow[];

    res.json({
      exportedAt: new Date().toISOString(),
      app: 'GALERI KAMERA',
      albums: albums.map((a) => serializeAlbum(a, true, new Set())),
      photos: photos.map((p) => serializePhoto(p)),
    });
  });

  // --- SHARE LINKS & QR ---
  app.post('/api/share-links', (req, res) => {
    const isAdmin = isAdminRequest(req);
    const user = getAuthenticatedUser(req);
    const userId = user?.id ?? null;
    if (!isAdmin && !user) {
      res.status(401).json({ error: 'Silakan masuk ke akun Anda terlebih dahulu untuk membuat tautan berbagi.' });
      return;
    }
    const parsed = createShareLinkSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Data tautan berbagi tidak valid.' });
      return;
    }
    const unlockedIds = getUnlockedAlbumIds(req);
    const { albumId, mode, assignedRole, title, expiresIn } = parsed.data;

    const allowMemberUploads = getAppSetting('allow_member_uploads') === '1';
    const maxAllowedRole: 'viewer' | 'contributor' | 'admin' = isAdmin
      ? 'admin'
      : user?.role === 'admin'
        ? 'admin'
        : user?.role === 'contributor' || (user?.role === 'member' && allowMemberUploads)
          ? 'contributor'
          : 'viewer';

    if (ROLE_RANK[assignedRole] > ROLE_RANK[maxAllowedRole]) {
      res.status(403).json({
        error: 'Anda tidak dapat membuat tautan undangan dengan hak akses lebih tinggi dari peran akun Anda.',
      });
      return;
    }

    if (!albumId && !isAdmin && maxAllowedRole === 'viewer') {
      res.status(403).json({
        error: 'Akun Penonton hanya dapat membagikan album tertentu, bukan seluruh workspace.',
      });
      return;
    }

    const effectiveExpiresIn =
      assignedRole === 'admin' && (expiresIn === 'never' || expiresIn === '30d') ? '7d' : expiresIn;

    if (albumId) {
      const albumExists = db
        .prepare('SELECT id FROM albums WHERE id = ? AND deleted_at IS NULL')
        .get(albumId);
      if (!albumExists) {
        res.status(404).json({ error: 'Album yang akan dibagikan tidak ditemukan.' });
        return;
      }
      if (!hasAlbumReadAccess(albumId, isAdmin, unlockedIds)) {
        res.status(403).json({ error: 'Anda belum membuka akses ke album privat ini.' });
        return;
      }
    }

    const id = `shr-${crypto.randomUUID().slice(0, 8)}`;
    const token = crypto.randomBytes(24).toString('base64url');
    const expiresAt = computeExpiryIso(effectiveExpiresIn);
    const createdAt = new Date().toISOString();
    const createdBy = userId || (isAdmin ? 'admin' : null);

    db.prepare(
      'INSERT INTO share_links (id, token, album_id, mode, assigned_role, title, created_by, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(id, token, albumId, mode, assignedRole, title, createdBy, expiresAt, createdAt);

    const row = db
      .prepare('SELECT * FROM share_links WHERE id = ?')
      .get(id);
    const albumRow = albumId
      ? (db.prepare('SELECT name FROM albums WHERE id = ?').get(albumId) as { name: string } | undefined)
      : undefined;

    if (row) {
      const actor = getRequestActor(req);
      recordActivityLog({
        ...actor,
        action: 'share_created',
        entityType: 'share',
        entityId: id,
        entityName: title,
        details: `Tautan ${albumRow?.name || 'Seluruh Workspace'} (peran ${assignedRole}) dibuat`,
      });
    }

    res.status(201).json({
      shareLink: {
        id,
        token,
        albumId,
        albumName: albumRow?.name ?? null,
        mode,
        assignedRole,
        title,
        createdBy,
        expiresAt,
        createdAt,
      },
    });
  });

  app.get('/api/share-links', requireAdmin, (_req, res) => {
    const rows = db
      .prepare(
        `SELECT s.*, a.name as album_name
         FROM share_links s
         LEFT JOIN albums a ON a.id = s.album_id
         ORDER BY s.created_at DESC
         LIMIT 50`
      )
      .all() as Array<{
      id: string;
      token: string;
      album_id: string | null;
      album_name: string | null;
      mode: 'gallery' | 'flipbook';
      assigned_role?: string;
      title: string;
      created_by?: string | null;
      expires_at: string | null;
      created_at: string;
    }>;

    res.json({
      shareLinks: rows.map((r) => ({
        id: r.id,
        token: r.token,
        albumId: r.album_id,
        albumName: r.album_name,
        mode: r.mode,
        assignedRole: normalizeShareAssignedRole(r.assigned_role),
        title: r.title,
        createdBy: r.created_by ?? null,
        expiresAt: r.expires_at,
        createdAt: r.created_at,
      })),
    });
  });

  app.delete('/api/share-links/:id', requireAdmin, (req, res) => {
    const info = db.prepare('DELETE FROM share_links WHERE id = ?').run(req.params.id);
    if (info.changes === 0) {
      res.status(404).json({ error: 'Tautan berbagi tidak ditemukan.' });
      return;
    }
    res.json({ deleted: true });
  });

  // Public lightweight metadata endpoint for login/register invite banner (no media leakage)
  app.get('/api/share/:token/info', (req, res) => {
    const ip = req.ip || 'local';
    const rate = checkPinRateLimit(`share:${ip}`, 60, 5 * 60 * 1000);
    if (!rate.allowed) {
      res.status(429).json({ error: `Terlalu banyak permintaan tautan berbagi. Coba lagi dalam ${rate.retryAfterSec} detik.` });
      return;
    }
    recordPinFailure(`share:${ip}`, 5 * 60 * 1000);

    const token = req.params.token;
    if (!token || token.length < 16 || token.length > 96) {
      res.status(404).json({ error: 'Tautan berbagi tidak ditemukan.' });
      return;
    }
    const share = db
      .prepare(
        `SELECT s.token, s.album_id, s.mode, s.assigned_role, s.title, s.expires_at, s.used_at, a.name as album_name
         FROM share_links s
         LEFT JOIN albums a ON a.id = s.album_id
         WHERE s.token = ?`
      )
      .get(token) as
      | {
          token: string;
          album_id: string | null;
          mode: 'gallery' | 'flipbook';
          assigned_role?: string;
          title: string;
          expires_at: string | null;
          used_at?: string | null;
          album_name: string | null;
        }
      | undefined;

    if (!share) {
      res.status(404).json({ error: 'Tautan berbagi tidak ditemukan atau sudah dicabut.' });
      return;
    }
    if (share.expires_at && Date.now() > Date.parse(share.expires_at)) {
      res.status(410).json({ error: 'Tautan berbagi ini telah kedaluwarsa.' });
      return;
    }
    const assignedRole = normalizeShareAssignedRole(share.assigned_role);
    if (assignedRole === 'admin' && share.used_at) {
      res.status(410).json({ error: 'Tautan undangan Admin ini sudah digunakan.' });
      return;
    }

    res.json({
      invite: {
        token: share.token,
        title: share.title,
        mode: share.mode,
        albumId: share.album_id,
        albumName: share.album_name,
        assignedRole,
        expiresAt: share.expires_at,
      },
    });
  });

  app.get('/api/share/:token', (req, res) => {
    const isAdmin = isAdminRequest(req);
    const userId = getAuthenticatedUserId(req);
    if (!isAdmin && !userId) {
      res.status(401).json({
        error: 'Silakan daftar atau masuk terlebih dahulu untuk membuka tautan undangan ini.',
        requiresAuth: true,
      });
      return;
    }

    const token = req.params.token;
    if (!token || token.length < 16 || token.length > 96) {
      res.status(404).json({ error: 'Tautan berbagi tidak ditemukan.' });
      return;
    }
    const share = db
      .prepare(
        `SELECT s.*, a.name as album_name, a.is_private as album_is_private
         FROM share_links s
         LEFT JOIN albums a ON a.id = s.album_id
         WHERE s.token = ?`
      )
      .get(token) as
      | {
          id: string;
          token: string;
          album_id: string | null;
          album_name: string | null;
          album_is_private?: number | null;
          mode: 'gallery' | 'flipbook';
          assigned_role?: string;
          title: string;
          expires_at: string | null;
          used_at?: string | null;
          created_at: string;
        }
      | undefined;

    if (!share) {
      res.status(404).json({ error: 'Tautan berbagi tidak ditemukan atau sudah dicabut.' });
      return;
    }
    if (share.expires_at && Date.now() > Date.parse(share.expires_at)) {
      res.status(410).json({ error: 'Tautan berbagi ini telah kedaluwarsa.' });
      return;
    }

    let photoRows: PhotoRow[];
    let albumToken: string | undefined;
    if (share.album_id) {
      if (share.album_is_private === 1) {
        albumToken = signPayload({ albumId: share.album_id, exp: Date.now() + 8 * 60 * 60 * 1000 });
      }
      const allowedAlbumIds = getDescendantAlbumIds(share.album_id, false, new Set([share.album_id]));
      if (allowedAlbumIds.length === 0) {
        photoRows = [];
      } else {
        const placeholders = allowedAlbumIds.map(() => '?').join(',');
        photoRows = db
          .prepare(
            `SELECT p.*, a.name as album_name, u.name as uploaded_by_name
             FROM photos p
             LEFT JOIN albums a ON a.id = p.album_id
             LEFT JOIN users u ON u.id = p.uploaded_by
             WHERE p.album_id IN (${placeholders}) AND p.deleted_at IS NULL
             ORDER BY COALESCE(p.taken_at, p.created_at) DESC
             LIMIT 500`
          )
          .all(...allowedAlbumIds) as PhotoRow[];
      }
    } else {
      const blocked = getInaccessibleAlbumIds(false, new Set());
      if (blocked.length > 0) {
        const ph = blocked.map(() => '?').join(',');
        photoRows = db
          .prepare(
            `SELECT p.*, a.name as album_name, u.name as uploaded_by_name
             FROM photos p
             LEFT JOIN albums a ON a.id = p.album_id
             LEFT JOIN users u ON u.id = p.uploaded_by
             WHERE p.deleted_at IS NULL AND (p.album_id IS NULL OR (a.deleted_at IS NULL AND p.album_id NOT IN (${ph})))
             ORDER BY COALESCE(p.taken_at, p.created_at) DESC
             LIMIT 500`
          )
          .all(...blocked) as PhotoRow[];
      } else {
        photoRows = db
          .prepare(
            `SELECT p.*, a.name as album_name, u.name as uploaded_by_name
             FROM photos p
             LEFT JOIN albums a ON a.id = p.album_id
             LEFT JOIN users u ON u.id = p.uploaded_by
             WHERE p.deleted_at IS NULL AND (p.album_id IS NULL OR a.deleted_at IS NULL)
             ORDER BY COALESCE(p.taken_at, p.created_at) DESC
             LIMIT 500`
          )
          .all() as PhotoRow[];
      }
    }

    res.json({
      share: {
        token: share.token,
        title: share.title,
        mode: share.mode,
        albumId: share.album_id,
        albumName: share.album_name,
        assignedRole: normalizeShareAssignedRole(share.assigned_role),
        albumToken,
        expiresAt: share.expires_at,
        photos: photoRows.map((row) => {
          const canAct = canContributeRequest(req);
          return serializePhoto(row, undefined, { isAdmin, userId, canDownload: canAct, canEdit: canAct });
        }),
      },
    });
  });

  // Return clean JSON 404 for unknown API endpoints before SPA fallback
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
  });

  // Global Express 5 JSON error handler for API errors (body-parser SyntaxError, PayloadTooLarge, async errors)
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    const statusErr = err as { status?: number; statusCode?: number; type?: string; message?: string };
    const status = statusErr?.status || statusErr?.statusCode || 500;
    if (req.path.startsWith('/api')) {
      if (statusErr?.type === 'entity.too.large' || status === 413) {
        res.status(413).json({ error: 'Ukuran payload melebihi batas yang diizinkan server.' });
        return;
      }
      if (statusErr?.type === 'entity.parse.failed' || status === 400) {
        res.status(400).json({ error: 'Format JSON permintaan tidak valid.' });
        return;
      }
      console.error('[GALERI KAMERA API Error]', err);
      res.status(status >= 400 && status < 600 ? status : 500).json({
        error: 'Terjadi kesalahan internal pada server.',
      });
      return;
    }
    next(err);
  });

  // Public standalone Privacy Policy & Terms of Service pages (required for Google OAuth verification)
  const servePublicLegalHtml = (fileName: 'privacy.html' | 'terms.html', res: express.Response) => {
    const publicPath = path.resolve(process.cwd(), 'public', fileName);
    const distPath = path.resolve(process.cwd(), 'dist', fileName);
    const targetPath = process.env.NODE_ENV === 'production' && fs.existsSync(distPath) ? distPath : publicPath;
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.sendFile(targetPath);
  };

  app.get(['/privacy', '/privacy.html', '/kebijakan-privasi'], (_req, res) => {
    servePublicLegalHtml('privacy.html', res);
  });

  app.get(['/terms', '/terms.html', '/ketentuan-layanan'], (_req, res) => {
    servePublicLegalHtml('terms.html', res);
  });

  // Google Search Console / OAuth domain verification HTML files
  app.get(/^\/google[a-z0-9_-]+\.html$/i, (req, res, next) => {
    const fileName = path.basename(req.path);
    if (!/^google[a-z0-9_-]+\.html$/i.test(fileName)) {
      next();
      return;
    }
    const distDir = path.resolve(process.cwd(), 'dist');
    const publicDir = path.resolve(process.cwd(), 'public');
    const distPath = path.resolve(distDir, fileName);
    const publicPath = path.resolve(publicDir, fileName);
    const targetPath =
      process.env.NODE_ENV === 'production' && distPath.startsWith(distDir + path.sep) && fs.existsSync(distPath)
        ? distPath
        : publicPath.startsWith(publicDir + path.sep) && fs.existsSync(publicPath)
          ? publicPath
          : null;
    if (!targetPath) {
      next();
      return;
    }
    res.setHeader('Cache-Control', 'no-cache, must-revalidate');
    res.sendFile(targetPath);
  });

  const httpServer = http.createServer(app);

  // --- VITE / STATIC SERVING ---
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.use((_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  let orphanTimer: ReturnType<typeof setInterval> | null = null;
  let driveSyncTimer: ReturnType<typeof setInterval> | null = null;
  let activePort = PORT;
  const maxPortRetries = process.env.NODE_ENV !== 'production' && !process.env.PORT ? 10 : 0;
  let portRetries = 0;

  httpServer.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE' && portRetries < maxPortRetries) {
      portRetries += 1;
      const prevPort = activePort;
      activePort += 1;
      console.warn(
        `[GALERI KAMERA] Port ${prevPort} sedang digunakan, mencoba menjalankan di port ${activePort}...`
      );
      httpServer.listen(activePort, '0.0.0.0');
      return;
    }
    if (err.code === 'EADDRINUSE') {
      console.error(
        `[GALERI KAMERA] Port ${activePort} sudah digunakan proses lain. Tutup server sebelumnya atau jalankan dengan PORT=${activePort + 1}.`
      );
      process.exit(1);
    }
    throw err;
  });

  httpServer.listen(activePort, '0.0.0.0', () => {
    console.log(`GALERI KAMERA server running on http://localhost:${activePort}`);
    if (!hasConfiguredAdminPin() && (process.env.NODE_ENV === 'production' || process.env.ADMIN_SETUP_TOKEN)) {
      console.log(`[GALERI KAMERA] Bootstrap Admin Setup Token (sekali pakai): ${ADMIN_SETUP_TOKEN}`);
    }
    setTimeout(cleanupOrphanUploads, 15_000).unref();
    orphanTimer = setInterval(cleanupOrphanUploads, 6 * 60 * 60 * 1000);
    orphanTimer.unref();
    void initPersistentServerDriveOnBoot();
    driveSyncTimer = setInterval(() => {
      if (isServerDriveActive()) {
        void syncTwoWayWithGoogleDrive({
          actorName: 'Auto-Sync Drive',
          actorRole: 'system',
          source: 'drive',
        }).catch(() => {});
      }
    }, 45_000);
    driveSyncTimer.unref();
  });

  const gracefulShutdown = (signal: string) => {
    console.log(`[GALERI KAMERA] Menerima ${signal}, menutup server dengan aman...`);
    if (orphanTimer) clearInterval(orphanTimer);
    if (driveSyncTimer) clearInterval(driveSyncTimer);
    for (const client of sseClients) {
      try {
        client.end();
      } catch {
        // ignore
      }
    }
    sseClients.clear();
    httpServer.close(() => {
      try {
        db.close();
      } catch {
        // ignore
      }
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5_000).unref();
  };

  process.once('SIGINT', () => gracefulShutdown('SIGINT'));
  process.once('SIGTERM', () => gracefulShutdown('SIGTERM'));
}

startServer().catch((err) => {
  console.error('Failed to start GALERI KAMERA server:', err);
  process.exit(1);
});
