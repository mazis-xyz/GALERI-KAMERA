import Database from 'better-sqlite3';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

export const db = new Database(path.join(DATA_DIR, 'galerikamera.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

export function hashSecret(value: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(value, salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

export function verifySecret(value: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const derived = crypto.scryptSync(value, salt, 32);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function hashSecretAsync(value: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString('hex');
    crypto.scrypt(value, salt, 32, (err, derived) => {
      if (err) return reject(err);
      resolve(`${salt}:${derived.toString('hex')}`);
    });
  });
}

export function verifySecretAsync(value: string, stored: string): Promise<boolean> {
  return new Promise((resolve) => {
    const parts = stored.split(':');
    if (parts.length !== 2) return resolve(false);
    const [salt, expectedHex] = parts;
    crypto.scrypt(value, salt, 32, (err, derived) => {
      if (err) return resolve(false);
      const expected = Buffer.from(expectedHex, 'hex');
      if (derived.length !== expected.length) return resolve(false);
      resolve(crypto.timingSafeEqual(derived, expected));
    });
  });
}

export function getAppSetting(key: string): string | null {
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  return row ? row.value : null;
}

export function setAppSetting(key: string, value: string | null): void {
  if (value === null) {
    db.prepare('DELETE FROM app_settings WHERE key = ?').run(key);
    return;
  }
  db.prepare(
    `INSERT INTO app_settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(key, value);
}

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS albums (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      parent_id TEXT NULL REFERENCES albums(id) ON DELETE CASCADE,
      is_private INTEGER NOT NULL DEFAULT 0,
      access_code_hash TEXT NULL,
      cover_photo_id TEXT NULL,
      created_by TEXT NULL,
      drive_folder_id TEXT NULL,
      deleted_at TEXT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS photos (
      id TEXT PRIMARY KEY,
      album_id TEXT NULL REFERENCES albums(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      caption TEXT NOT NULL DEFAULT '',
      storage_type TEXT NOT NULL DEFAULT 'sample',
      storage_key TEXT NOT NULL,
      thumb_key TEXT NULL,
      media_type TEXT NOT NULL DEFAULT 'image',
      mime_type TEXT NOT NULL DEFAULT 'image/jpeg',
      file_size INTEGER NOT NULL DEFAULT 0,
      width INTEGER NOT NULL DEFAULT 1200,
      height INTEGER NOT NULL DEFAULT 900,
      is_favorite INTEGER NOT NULL DEFAULT 0,
      drive_file_id TEXT NULL,
      drive_web_url TEXT NULL,
      exif_json TEXT NULL,
      deleted_at TEXT NULL,
      uploaded_by TEXT NULL,
      taken_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NULL,
      role TEXT NOT NULL DEFAULT 'member',
      provider TEXT NOT NULL DEFAULT 'password',
      avatar_url TEXT NULL,
      token_version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS share_links (
      id TEXT PRIMARY KEY,
      token TEXT NOT NULL UNIQUE,
      album_id TEXT NULL REFERENCES albums(id) ON DELETE CASCADE,
      mode TEXT NOT NULL DEFAULT 'gallery',
      assigned_role TEXT NOT NULL DEFAULT 'contributor',
      title TEXT NOT NULL,
      created_by TEXT NULL,
      expires_at TEXT NULL,
      used_at TEXT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS uploaded_objects (
      storage_key TEXT PRIMARY KEY,
      uploaded_by TEXT NULL,
      mime_type TEXT NOT NULL,
      file_size INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS user_favorites (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      photo_id TEXT NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, photo_id)
    );

    CREATE TABLE IF NOT EXISTS password_resets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      code_hash TEXT NOT NULL,
      requested_by_user INTEGER NOT NULL DEFAULT 1,
      expires_at TEXT NOT NULL,
      used_at TEXT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS activity_logs (
      id TEXT PRIMARY KEY,
      actor_id TEXT NULL,
      actor_name TEXT NOT NULL DEFAULT 'Sistem',
      actor_role TEXT NOT NULL DEFAULT 'system',
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NULL,
      entity_name TEXT NULL,
      details TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT 'web',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
    CREATE INDEX IF NOT EXISTS idx_albums_parent ON albums(parent_id);
    CREATE INDEX IF NOT EXISTS idx_albums_deleted ON albums(deleted_at);
    CREATE INDEX IF NOT EXISTS idx_albums_drive ON albums(drive_folder_id);
    CREATE INDEX IF NOT EXISTS idx_photos_album ON photos(album_id);
    CREATE INDEX IF NOT EXISTS idx_photos_taken ON photos(taken_at DESC);
    CREATE INDEX IF NOT EXISTS idx_photos_deleted ON photos(deleted_at);
    CREATE INDEX IF NOT EXISTS idx_photos_drive ON photos(drive_file_id);
    CREATE INDEX IF NOT EXISTS idx_photos_uploaded_by ON photos(uploaded_by);
    CREATE INDEX IF NOT EXISTS idx_share_token ON share_links(token);
    CREATE INDEX IF NOT EXISTS idx_user_favorites_user ON user_favorites(user_id);
    CREATE INDEX IF NOT EXISTS idx_password_resets_user ON password_resets(user_id);
    CREATE INDEX IF NOT EXISTS idx_activity_created ON activity_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_activity_entity ON activity_logs(entity_type, source);
  `);

  // Safe migrations for existing databases
  const albumCols = db.prepare("PRAGMA table_info('albums')").all() as Array<{ name: string }>;
  const addAlbumCol = (col: string, def: string) => {
    if (!albumCols.some((c) => c.name === col)) {
      db.exec(`ALTER TABLE albums ADD COLUMN ${col} ${def}`);
    }
  };
  addAlbumCol('drive_folder_id', 'TEXT NULL');
  addAlbumCol('cover_photo_id', 'TEXT NULL');
  addAlbumCol('deleted_at', 'TEXT NULL');
  addAlbumCol('created_by', 'TEXT NULL');

  const photoCols = db.prepare("PRAGMA table_info('photos')").all() as Array<{ name: string }>;
  const addPhotoCol = (col: string, def: string) => {
    if (!photoCols.some((c) => c.name === col)) {
      db.exec(`ALTER TABLE photos ADD COLUMN ${col} ${def}`);
    }
  };
  addPhotoCol('drive_file_id', 'TEXT NULL');
  addPhotoCol('drive_web_url', 'TEXT NULL');
  addPhotoCol('thumb_key', 'TEXT NULL');
  addPhotoCol('media_type', "TEXT NOT NULL DEFAULT 'image'");
  addPhotoCol('mime_type', "TEXT NOT NULL DEFAULT 'image/jpeg'");
  addPhotoCol('file_size', 'INTEGER NOT NULL DEFAULT 0');
  addPhotoCol('exif_json', 'TEXT NULL');
  addPhotoCol('deleted_at', 'TEXT NULL');
  addPhotoCol('uploaded_by', 'TEXT NULL');

  const userCols = db.prepare("PRAGMA table_info('users')").all() as Array<{ name: string }>;
  if (!userCols.some((c) => c.name === 'token_version')) {
    db.exec('ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1');
  }

  const shareCols = db.prepare("PRAGMA table_info('share_links')").all() as Array<{ name: string }>;
  if (!shareCols.some((c) => c.name === 'assigned_role')) {
    db.exec("ALTER TABLE share_links ADD COLUMN assigned_role TEXT NOT NULL DEFAULT 'contributor'");
  }
  if (!shareCols.some((c) => c.name === 'created_by')) {
    db.exec('ALTER TABLE share_links ADD COLUMN created_by TEXT NULL');
  }
  if (!shareCols.some((c) => c.name === 'used_at')) {
    db.exec('ALTER TABLE share_links ADD COLUMN used_at TEXT NULL');
  }

  // Bootstrap initial owner Google email strictly when configured via ADMIN_GOOGLE_EMAIL env
  const envOwnerEmail = (process.env.ADMIN_GOOGLE_EMAIL || '').trim().toLowerCase();
  const existingBound = getAppSetting('admin_google_email');
  if (envOwnerEmail && envOwnerEmail !== existingBound) {
    setAppSetting('admin_google_email', envOwnerEmail);
    db.prepare("UPDATE users SET role = 'admin' WHERE LOWER(email) = ? AND role != 'admin'").run(
      envOwnerEmail
    );
  }

  // Default multi-user member uploads to enabled on fresh workspace setup (Admin can toggle anytime)
  if (getAppSetting('allow_member_uploads') === null) {
    setAppSetting('allow_member_uploads', '1');
  }

  // Remove legacy sample passcode hint from description if still present
  db.prepare(
    `UPDATE albums
     SET description = 'Album terkunci dengan kode akses pribadi.'
     WHERE id = 'alb-catatan-privat' AND description LIKE '%2026%'`
  ).run();

  const samplesCleared = getAppSetting('samples_cleared') === '1';
  const albumCountRow = db.prepare('SELECT COUNT(*) as count FROM albums').get() as { count: number };
  if (albumCountRow.count === 0 && !samplesCleared) {
    seedInitialGallery();
  }
}

export interface ActivityLogInput {
  actorId?: string | null;
  actorName?: string | null;
  actorRole?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  entityName?: string | null;
  details?: string;
  source?: 'web' | 'drive' | 'system';
}

export function recordActivityLog(input: ActivityLogInput): {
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
} {
  const id = `act-${crypto.randomUUID().slice(0, 12)}`;
  const createdAt = new Date().toISOString();
  const actorId = input.actorId ?? null;
  const actorName = (input.actorName || '').trim() || 'Sistem';
  const actorRole = (input.actorRole || '').trim() || 'system';
  const entityId = input.entityId ?? null;
  const entityName = input.entityName ?? null;
  const details = (input.details || '').trim();
  const source = input.source ?? 'web';

  db.prepare(
    `INSERT INTO activity_logs (
       id, actor_id, actor_name, actor_role, action, entity_type, entity_id, entity_name, details, source, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, actorId, actorName, actorRole, input.action, input.entityType, entityId, entityName, details, source, createdAt);

  return {
    id,
    actorId,
    actorName,
    actorRole,
    action: input.action,
    entityType: input.entityType,
    entityId,
    entityName,
    details,
    source,
    createdAt,
  };
}

function seedInitialGallery(): void {
  const insertAlbum = db.prepare(`
    INSERT INTO albums (id, name, description, parent_id, is_private, access_code_hash, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const insertPhoto = db.prepare(`
    INSERT INTO photos (id, album_id, title, caption, storage_type, storage_key, media_type, mime_type, file_size, width, height, is_favorite, taken_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'image', 'image/jpeg', 0, ?, ?, ?, ?, ?)
  `);

  const seed = db.transaction(() => {
    insertAlbum.run(
      'alb-momen-hangat',
      'Momen Hangat',
      'Kumpulan potret bunga, kopi pagi, dan piknik sore penuh cahaya keemasan.',
      null,
      0,
      null,
      '2026-10-02T09:00:00.000Z'
    );
    insertAlbum.run(
      'alb-perjalanan',
      'Jejak Perjalanan',
      'Pantai senja, kabut pegunungan, dan lentera malam yang tak terlupakan.',
      null,
      0,
      null,
      '2026-10-14T11:30:00.000Z'
    );
    insertAlbum.run(
      'alb-senja-bali',
      'Senja di Pesisir',
      'Sub-album khusus langit sore dan ombak tenang di tepi tebing.',
      'alb-perjalanan',
      0,
      null,
      '2026-11-05T16:45:00.000Z'
    );
    insertAlbum.run(
      'alb-catatan-privat',
      'Diari Pribadi',
      'Album terkunci dengan kode akses pribadi.',
      null,
      1,
      hashSecret(process.env.SAMPLE_PRIVATE_ALBUM_PIN?.trim() || crypto.randomBytes(12).toString('hex')),
      '2026-12-01T08:00:00.000Z'
    );

    insertPhoto.run(
      'pho-golden-bloom',
      'alb-momen-hangat',
      'Peony di Jendela Pagi',
      'Cahaya matahari pagi menyentuh kelopak peony lembut dan vas keramik.',
      'sample',
      'golden-bloom.jpg',
      1200,
      1600,
      1,
      '2026-12-02T07:45:00.000Z',
      '2026-12-02T07:50:00.000Z'
    );
    insertPhoto.run(
      'pho-garden-picnic',
      'alb-momen-hangat',
      'Piknik Padang Bunga',
      'Sore yang damai bersama keranjang rotan, stroberi segar, dan pita sutra.',
      'sample',
      'garden-picnic.jpg',
      1200,
      1600,
      1,
      '2026-12-01T16:20:00.000Z',
      '2026-12-01T16:30:00.000Z'
    );
    insertPhoto.run(
      'pho-coastal-sunset',
      'alb-senja-bali',
      'Langit Aprikot di Tebing',
      'Ombak biru lembut bertemu cahaya senja keemasan di ufuk barat.',
      'sample',
      'coastal-sunset.jpg',
      1600,
      1200,
      1,
      '2026-11-19T17:55:00.000Z',
      '2026-11-19T18:05:00.000Z'
    );
    insertPhoto.run(
      'pho-coffee-morning',
      'alb-momen-hangat',
      'Latte & Jurnal Pagi',
      'Ritual pagi tenang dengan es kopi susu, croissant hangat, dan bunga kamomil.',
      'sample',
      'coffee-morning.jpg',
      1400,
      1400,
      0,
      '2026-11-08T08:15:00.000Z',
      '2026-11-08T08:25:00.000Z'
    );
    insertPhoto.run(
      'pho-mountain-mist',
      'alb-perjalanan',
      'Kabut Fajar Pegunungan',
      'Sinar pertama pagi menembus kabut pinus di jalur perbukitan.',
      'sample',
      'mountain-mist.jpg',
      1600,
      900,
      1,
      '2026-10-22T05:50:00.000Z',
      '2026-10-22T06:10:00.000Z'
    );
    insertPhoto.run(
      'pho-twilight-lanterns',
      'alb-catatan-privat',
      'Lentera Lorong Senja',
      'Pantulan hangat lentera kertas di jalan batu yang basah selepas hujan.',
      'sample',
      'twilight-lanterns.jpg',
      1200,
      1600,
      1,
      '2026-09-18T19:10:00.000Z',
      '2026-09-18T19:20:00.000Z'
    );
  });

  seed();
}
