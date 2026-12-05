import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import { firebaseAuth, firebaseConfig } from './firebase';
import { clearDriveFolderCache } from './googleDrive';

export const SCOPES = ['https://www.googleapis.com/auth/drive.file'] as const;

const auth = firebaseAuth;

function createGoogleProvider(includeDriveScope: boolean, loginHint?: string): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  if (includeDriveScope) {
    for (const scope of SCOPES) {
      provider.addScope(scope);
    }
    provider.setCustomParameters({
      prompt: 'select_account consent',
      include_granted_scopes: 'true',
      ...(loginHint ? { login_hint: loginHint } : {}),
    });
  } else {
    provider.setCustomParameters({
      prompt: 'select_account',
      ...(loginHint ? { login_hint: loginHint } : {}),
    });
  }
  return provider;
}

let isSigningIn = false;
// Access token stored strictly in memory (never in localStorage or sessionStorage)
let cachedAccessToken: string | null = null;
let cachedTokenExpiresAt = 0;
let cachedTokenUid: string | null = null;

function mapFirebaseAuthError(err: unknown): Error {
  const code = (err as { code?: string })?.code || '';
  const host = typeof window !== 'undefined' ? window.location.hostname : '';
  const projectId = firebaseConfig.projectId;

  const rawMessage = err instanceof Error ? err.message : '';
  if (rawMessage.includes('deleted_client') || rawMessage.toLowerCase().includes('oauth client was deleted')) {
    return new Error(
      `OAuth Client ID untuk proyek "${projectId}" telah terhapus di Google Cloud Console. Pulihkan Web client yang terhapus di Credentials atau buat OAuth Web Client baru lalu tempelkan ke Firebase Console → Authentication → Sign-in method → Google → Web SDK configuration.`
    );
  }
  if (
    rawMessage.includes('invalid_client') ||
    rawMessage.toLowerCase().includes('client secret is invalid')
  ) {
    return new Error(
      `Konfigurasi Web client secret Google di Firebase Authentication (${projectId}) tidak cocok atau kedaluwarsa. Perbarui Web client ID & Web client secret di Firebase Console → Authentication → Sign-in method → Google → Web SDK configuration sesuai OAuth 2.0 Web Client di Google Cloud Console.`
    );
  }
  if (
    rawMessage.includes('access_denied') ||
    rawMessage.includes('403') ||
    code === 'auth/user-cancelled'
  ) {
    return new Error(
      `Akses Google ditolak (403 access_denied). Pastikan email Anda terdaftar di Google Cloud Console (${projectId}) → OAuth Consent Screen → Test users (jika status masih Testing) dan Google Drive API sudah aktif, lalu centang izin saat dialog persetujuan muncul.`
    );
  }

  switch (code) {
    case 'auth/unauthorized-domain':
      return new Error(
        `Domain "${host}" belum diizinkan di Firebase project "${projectId}". Tambahkan "${host}" di Firebase Console → Authentication → Settings → Authorized domains.`
      );
    case 'auth/operation-not-allowed':
      return new Error(
        `Login Google belum diaktifkan di Firebase project "${projectId}". Aktifkan provider Google di Firebase Console → Authentication → Sign-in method.`
      );
    case 'auth/popup-blocked':
      return new Error(
        'Popup login Google diblokir browser. Izinkan popup untuk situs ini lalu coba lagi.'
      );
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return new Error('Popup login Google ditutup sebelum selesai. Silakan coba lagi.');
    case 'auth/network-request-failed':
      return new Error('Koneksi jaringan bermasalah saat menghubungi Google Auth.');
    default:
      return err instanceof Error
        ? err
        : new Error('Gagal masuk dengan Google. Silakan coba kembali.');
  }
}

export function initGoogleAuth(
  onAuthSuccess?: (user: User, accessToken: string) => void,
  onAuthFailure?: () => void
) {
  return onAuthStateChanged(auth, (user) => {
    const validToken = getGoogleAccessToken();
    if (user && validToken && (!cachedTokenUid || cachedTokenUid === user.uid)) {
      onAuthSuccess?.(user, validToken);
    } else if (!user && !isSigningIn) {
      cachedAccessToken = null;
      cachedTokenExpiresAt = 0;
      cachedTokenUid = null;
      onAuthFailure?.();
    } else if (user && !isSigningIn && !validToken) {
      // User session exists in Firebase Auth after reload, but memory-only Drive OAuth token needs re-consent when Drive is used
      onAuthFailure?.();
    }
  });
}

export async function googleSignIn(options?: {
  includeDriveScope?: boolean;
  loginHint?: string;
}): Promise<{ user: User; accessToken: string | null }> {
  const includeDriveScope = options?.includeDriveScope ?? true;
  try {
    isSigningIn = true;
    const provider = createGoogleProvider(includeDriveScope, options?.loginHint);
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (cachedTokenUid && cachedTokenUid !== result.user.uid) {
      cachedAccessToken = null;
      cachedTokenExpiresAt = 0;
      clearDriveFolderCache();
    }
    if (includeDriveScope && credential?.accessToken) {
      cachedAccessToken = credential.accessToken;
      cachedTokenExpiresAt = Date.now() + 55 * 60 * 1000;
      cachedTokenUid = result.user.uid;
    } else if (!includeDriveScope && cachedTokenUid !== result.user.uid) {
      cachedAccessToken = null;
      cachedTokenExpiresAt = 0;
      cachedTokenUid = result.user.uid;
    }
    return {
      user: result.user,
      accessToken: includeDriveScope
        ? (credential?.accessToken ?? null)
        : cachedTokenUid === result.user.uid
          ? getGoogleAccessToken()
          : null,
    };
  } catch (err) {
    throw mapFirebaseAuthError(err);
  } finally {
    isSigningIn = false;
  }
}

export function isGoogleTokenNearExpiry(): boolean {
  if (!cachedAccessToken) return true;
  if (!cachedTokenExpiresAt) return false;
  return Date.now() >= cachedTokenExpiresAt - 5 * 60 * 1000;
}

export async function refreshGoogleDriveSession(loginHint?: string): Promise<{ user: User; accessToken: string }> {
  const res = await googleSignIn({
    includeDriveScope: true,
    loginHint: loginHint || auth.currentUser?.email || undefined,
  });
  if (!res.accessToken) {
    throw new Error('Token Google Drive tidak berhasil diperbarui.');
  }
  return { user: res.user, accessToken: res.accessToken };
}

export function getGoogleAccessToken(): string | null {
  if (!cachedAccessToken) return null;
  if (cachedTokenExpiresAt && Date.now() > cachedTokenExpiresAt) {
    cachedAccessToken = null;
    cachedTokenExpiresAt = 0;
    return null;
  }
  return cachedAccessToken;
}

export async function googleSignOut(): Promise<void> {
  cachedAccessToken = null;
  cachedTokenExpiresAt = 0;
  cachedTokenUid = null;
  clearDriveFolderCache();
  await auth.signOut();
}
