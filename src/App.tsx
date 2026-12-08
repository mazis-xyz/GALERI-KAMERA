import type { User } from 'firebase/auth';
import {
  ArrowLeft,
  ArrowUpDown,
  BookOpen,
  Calendar,
  CheckSquare,
  FolderPlus,
  Grid2X2,
  Grid3X3,
  Loader2,
  Play,
  QrCode,
  SlidersHorizontal,
  Upload,
  UploadCloud,
} from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AdminLoginModal,
  CreateAlbumModal,
  UnlockAlbumModal,
  UploadPhotoModal,
} from './components/AdminAndAlbumModals';
import { AlbumGrid } from './components/AlbumGrid';
import { AuthScreen, type AuthSlideshowPhoto } from './components/AuthScreen';
import { BatchActionBar } from './components/BatchActionBar';
import { Breadcrumb } from './components/Breadcrumb';
import { ConfirmActionModal } from './components/ConfirmActionModal';
import { Header } from './components/Header';
import { LandingPage } from './components/LandingPage';
import { EditAlbumModal, EditPhotoMetaModal } from './components/MetadataModals';
import { MobileBottomNav } from './components/MobileBottomNav';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PhotoGrid } from './components/PhotoGrid';
import { SearchableAlbumSelect } from './components/SearchableAlbumSelect';

// Lazy-load heavy studio, viewer, and admin modals to drastically reduce initial JS bundle
const ActivityLogModal = lazy(() =>
  import('./components/ActivityLogModal').then((m) => ({ default: m.ActivityLogModal }))
);
const AdminSettingsModal = lazy(() =>
  import('./components/AdminSettingsModal').then((m) => ({ default: m.AdminSettingsModal }))
);
const CollageStudioModal = lazy(() =>
  import('./components/CollageStudioModal').then((m) => ({ default: m.CollageStudioModal }))
);
const FlipbookModal = lazy(() =>
  import('./components/FlipbookModal').then((m) => ({ default: m.FlipbookModal }))
);
const GoogleDriveModal = lazy(() =>
  import('./components/GoogleDriveModal').then((m) => ({ default: m.GoogleDriveModal }))
);
const LegalModal = lazy(() =>
  import('./components/LegalModal').then((m) => ({ default: m.LegalModal }))
);
const LightboxModal = lazy(() =>
  import('./components/LightboxModal').then((m) => ({ default: m.LightboxModal }))
);
const PhotoEditorModal = lazy(() =>
  import('./components/PhotoEditorModal').then((m) => ({ default: m.PhotoEditorModal }))
);
const ShareAlbumModal = lazy(() =>
  import('./components/ShareAlbumModal').then((m) => ({ default: m.ShareAlbumModal }))
);
const TrashModal = lazy(() =>
  import('./components/TrashModal').then((m) => ({ default: m.TrashModal }))
);
const UserProfileModal = lazy(() =>
  import('./components/UserProfileModal').then((m) => ({ default: m.UserProfileModal }))
);
import {
  type AuthContextHeaders,
  batchDeletePhotos,
  batchMovePhotos,
  clearWorkspaceDriveSession,
  deleteAlbum,
  deletePhoto,
  fetchAlbums,
  fetchBreadcrumbs,
  fetchPhotos,
  fetchSessionState,
  fetchShowcase,
  fetchWorkspaceDriveStatus,
  getWorkspaceEventsUrl,
  isNodeBackendAvailable,
  logoutSession,
  registerAdminDriveSession,
  resolveShareLink,
  resolveShareLinkInfo,
  syncPendingWorkspaceDrive,
  syncTwoWayDrive,
  toggleFavoritePhoto,
  updateAlbum,
} from './lib/api';
import { googleSignOut, initGoogleAuth } from './lib/googleAuth';
import { moveDriveFileToAlbum, trashDriveItem } from './lib/googleDrive';
import { downloadPhotosAsZip } from './lib/zipDownload';
import type {
  AlbumItem,
  AuthUser,
  BreadcrumbItem,
  DriveWorkspaceStatus,
  MediaTypeFilter,
  PhotoItem,
  PhotoSortOption,
  ResolvedShareView,
  ShareInviteInfo,
  SyncStatusFilter,
  ViewMode,
} from './types/gallery';

const PAGE_SIZE = 48;

export function App() {
  // Theme state
  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return localStorage.getItem('galerikamera-theme') === 'dark';
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    localStorage.setItem('galerikamera-theme', isDark ? 'dark' : 'light');
  }, [isDark]);

  // Auth tokens, cookie-restored flags & user profile kept strictly in React memory (never persisted to localStorage)
  const [sessionHydrated, setSessionHydrated] = useState(false);
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [adminSessionActive, setAdminSessionActive] = useState(false);
  const [allowMemberUploads, setAllowMemberUploads] = useState(false);
  const [requireAuthToView, setRequireAuthToView] = useState(false);
  const [needsAdminSetup, setNeedsAdminSetup] = useState(false);
  const [userToken, setUserToken] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [albumTokens, setAlbumTokens] = useState<Record<string, string>>({});
  const [pageScreen, setPageScreen] = useState<'landing' | 'auth' | 'gallery'>(() => {
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('share')) {
      return 'auth';
    }
    return 'landing';
  });
  const [authInitialMode, setAuthInitialMode] = useState<'login' | 'register'>(() => {
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('share')) {
      return 'register';
    }
    return 'login';
  });

  const isAdmin = Boolean(adminToken || adminSessionActive || currentUser?.role === 'admin');
  const canContribute = Boolean(
    isAdmin ||
      currentUser?.role === 'contributor' ||
      (allowMemberUploads && currentUser && currentUser.role === 'member')
  );
  const canEditPhotos = canContribute;
  const canDownload = canContribute;
  const canDelete = isAdmin;
  const canOpenAdminLogin = !currentUser && !isAdmin;

  const auth = useMemo<AuthContextHeaders>(
    () => ({ adminToken, userToken, albumTokens }),
    [adminToken, userToken, albumTokens]
  );

  // Navigation & gallery state
  const [activeSection, setActiveSection] = useState<'gallery' | 'albums' | 'favorites'>('gallery');
  const [currentAlbumId, setCurrentAlbumId] = useState<string | null>(null);
  const [breadcrumbs, setBreadcrumbs] = useState<BreadcrumbItem[]>([{ id: null, name: 'Galeri Kamera' }]);
  const [albums, setAlbums] = useState<AlbumItem[]>([]);
  const [allAlbums, setAllAlbums] = useState<AlbumItem[]>([]);
  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  const [totalPhotos, setTotalPhotos] = useState(0);
  const [hasMorePhotos, setHasMorePhotos] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<ViewMode>('standard');
  const [sortBy, setSortBy] = useState<PhotoSortOption>('newest');
  const [mediaFilter, setMediaFilter] = useState<MediaTypeFilter>('all');
  const [syncFilter, setSyncFilter] = useState<SyncStatusFilter>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [filterBarOpen, setFilterBarOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [showcasePhotos, setShowcasePhotos] = useState<PhotoItem[]>([]);
  const [showcaseTotalPhotos, setShowcaseTotalPhotos] = useState(0);
  const [showcaseTotalAlbums, setShowcaseTotalAlbums] = useState(0);
  const [showcaseLoading, setShowcaseLoading] = useState(true);
  const [toast, setToast] = useState<string | null>(null);

  // Drag & Drop Upload
  const dragCounterRef = useRef(0);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [droppedFiles, setDroppedFiles] = useState<File[]>([]);

  // Shared link view (?share=<token>) — requires registration/login before entry
  const [pendingShareToken, setPendingShareToken] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return new URLSearchParams(window.location.search).get('share');
  });
  const [shareInvite, setShareInvite] = useState<ShareInviteInfo | null>(null);
  const [sharedView, setSharedView] = useState<ResolvedShareView | null>(null);
  const [shareError, setShareError] = useState<string | null>(null);

  // Multi-select batch action state (Feature 1)
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isDownloadingZip, setIsDownloadingZip] = useState(false);
  const [zipProgress, setZipProgress] = useState<{ done: number; total: number } | null>(null);

  // Google Drive Auth & Auto-Sync state (accessToken kept strictly in React memory)
  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [googleAccessToken, setGoogleAccessToken] = useState<string | null>(null);
  const [driveAutoSync, setDriveAutoSync] = useState(true);
  const [driveModalOpen, setDriveModalOpen] = useState(false);
  const [workspaceDriveStatus, setWorkspaceDriveStatus] = useState<DriveWorkspaceStatus | null>(null);
  const lastSyncedDriveTokenRef = useRef<string | null>(null);

  // Explicit Confirmation Dialog for destructive / Google Drive mutating actions
  type ConfirmDialogState =
    | { kind: 'delete-album'; album: AlbumItem }
    | { kind: 'delete-photo'; photo: PhotoItem }
    | { kind: 'batch-delete'; photos: PhotoItem[] }
    | { kind: 'batch-move'; photos: PhotoItem[]; targetAlbumId: string | null; targetAlbumName: string };
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);

  // Modals
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [lightboxAutoplay, setLightboxAutoplay] = useState(false);
  const [editingPhoto, setEditingPhoto] = useState<PhotoItem | null>(null);
  const [editingPhotoMeta, setEditingPhotoMeta] = useState<PhotoItem | null>(null);
  const [editingAlbum, setEditingAlbum] = useState<AlbumItem | null>(null);
  const [flipbookOpen, setFlipbookOpen] = useState(false);
  const [flipbookPhotos, setFlipbookPhotos] = useState<PhotoItem[] | null>(null);
  const [collageOpen, setCollageOpen] = useState(false);
  const [collagePhotos, setCollagePhotos] = useState<PhotoItem[] | null>(null);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [adminModalOpen, setAdminModalOpen] = useState(false);
  const [adminSettingsOpen, setAdminSettingsOpen] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);
  const [pendingAdminAction, setPendingAdminAction] = useState<(() => void) | null>(null);
  const [unlockModalAlbum, setUnlockModalAlbum] = useState<AlbumItem | null>(null);
  const [createAlbumOpen, setCreateAlbumOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [activityLogOpen, setActivityLogOpen] = useState(false);
  const [activityRefreshKey, setActivityRefreshKey] = useState(0);
  const sseConnectedRef = useRef(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [legalModalState, setLegalModalState] = useState<{
    open: boolean;
    tab: 'privacy' | 'terms';
  }>({ open: false, tab: 'privacy' });

  const toastTimerRef = useRef<number | null>(null);
  const galleryRequestIdRef = useRef(0);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
      toastTimerRef.current = null;
    }, 3200);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    return initGoogleAuth(
      (user, token) => {
        setGoogleUser(user);
        setGoogleAccessToken(token);
      },
      () => {
        setGoogleUser(null);
        setGoogleAccessToken(null);
      }
    );
  }, []);

  const handleDriveAuthExpired = useCallback(() => {
    setGoogleAccessToken(null);
    showToast('Sesi Google Drive berakhir. Hubungkan kembali di menu Drive.');
  }, [showToast]);

  const openResolvedShare = useCallback(
    async (shareToken: string, customAuth?: AuthContextHeaders, opts?: { silent?: boolean }) => {
      if (!opts?.silent) {
        setLoading(true);
        setShareError(null);
      }
      try {
        const data = await resolveShareLink(shareToken, customAuth ?? auth);
        if (data.albumId && data.albumToken) {
          setAlbumTokens((prev) => ({ ...prev, [data.albumId!]: data.albumToken! }));
        }
        setSharedView(data);
        setShareInvite(null);
        setPendingShareToken(null);
        setPhotos(data.photos);
        setPageScreen('gallery');
        if (!opts?.silent && data.mode === 'flipbook' && data.photos.length > 0) {
          const shareImages = data.photos.filter((p) => p.mediaType !== 'video');
          if (shareImages.length > 0) {
            setFlipbookPhotos(shareImages);
            setFlipbookOpen(true);
          }
        }
      } catch (err) {
        if (!opts?.silent) {
          const msg = err instanceof Error ? err.message : 'Tautan berbagi tidak valid.';
          setShareError(msg);
        }
      } finally {
        if (!opts?.silent) {
          setLoading(false);
        }
      }
    },
    [auth]
  );

  const openResolvedShareRef = useRef(openResolvedShare);
  openResolvedShareRef.current = openResolvedShare;

  // Hydrate persistent HttpOnly cookie session, ?share invite, ?drive_oauth callback & workspace Drive status strictly ONCE on mount
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const shareToken = params.get('share');
    const driveOAuthStatus = params.get('drive_oauth');
    const driveOAuthMsg = params.get('msg');
    if (driveOAuthStatus) {
      params.delete('drive_oauth');
      params.delete('msg');
      const nextSearch = params.toString();
      window.history.replaceState({}, '', `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}`);
      if (driveOAuthStatus === 'connected') {
        showToast('Database Google Drive pusat (24/7) aktif untuk semua pengguna!');
      } else {
        showToast(driveOAuthMsg || 'Gagal menghubungkan OAuth Google Drive.');
      }
    }
    let active = true;

    Promise.all([
      fetchSessionState().catch(() => null),
      shareToken ? resolveShareLinkInfo(shareToken).catch((err) => err as Error) : Promise.resolve(null),
    ])
      .then(async ([session, inviteResult]) => {
        if (!active) return;

        if (session) {
          setNeedsAdminSetup(session.needsAdminSetup);
          setAllowMemberUploads(session.allowMemberUploads);
          setRequireAuthToView(Boolean(session.requireAuthToView));
          if (session.driveStatus) {
            setWorkspaceDriveStatus(session.driveStatus);
          }
          if (session.user) {
            setCurrentUser(session.user);
          }
          if (session.isAdmin) {
            setAdminSessionActive(true);
          }
        }

        if (shareToken) {
          if (inviteResult instanceof Error) {
            setShareError(inviteResult.message);
            setPendingShareToken(null);
            if (session?.user || session?.isAdmin) {
              setPageScreen('gallery');
            } else {
              setPageScreen('auth');
            }
            return;
          }
          if (inviteResult) {
            setShareInvite(inviteResult);
          }
          if (session?.user || session?.isAdmin) {
            await openResolvedShareRef.current(shareToken);
          } else {
            setAuthInitialMode('register');
            setPageScreen('auth');
          }
          return;
        }

        if (session?.user || session?.isAdmin) {
          setPageScreen('gallery');
        }
      })
      .finally(() => {
        if (active) setSessionHydrated(true);
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!sessionHydrated || sharedView) return;
    let active = true;
    setShowcaseLoading(true);
    fetchShowcase()
      .then((res) => {
        if (!active) return;
        setShowcasePhotos(res.photos);
        setShowcaseTotalPhotos(res.totalPhotos);
        setShowcaseTotalAlbums(res.totalAlbums);
      })
      .catch(() => {
        // Keep fallback showcase photos if showcase fetch fails
      })
      .finally(() => {
        if (active) setShowcaseLoading(false);
      });
    return () => {
      active = false;
    };
  }, [sessionHydrated, sharedView, pageScreen, totalPhotos]);

  // Enforce privacy gate when enabled by admin or pending share invite (still allow viewing marketing landing page)
  useEffect(() => {
    if ((requireAuthToView || pendingShareToken) && !currentUser && !isAdmin && !sharedView) {
      setPageScreen((prev) => (pendingShareToken ? 'auth' : prev === 'gallery' ? 'auth' : prev));
    }
  }, [requireAuthToView, pendingShareToken, currentUser, isAdmin, sharedView]);

  const loadGallery = useCallback(async (opts?: { silent?: boolean }) => {
    if (sharedView || !sessionHydrated) return;
    if (requireAuthToView && !currentUser && !isAdmin) {
      setAlbums([]);
      setAllAlbums([]);
      setPhotos([]);
      setTotalPhotos(0);
      setHasMorePhotos(false);
      setLoading(false);
      return;
    }
    const requestId = ++galleryRequestIdRef.current;
    const isAlbumRoot = activeSection === 'albums' && !currentAlbumId;
    if (!opts?.silent) {
      setLoading(true);
    }
    try {
      const [subAlbums, flatAlbums, photoRes, crumbs] = await Promise.all([
        activeSection === 'albums' && currentAlbumId ? fetchAlbums(currentAlbumId, auth) : Promise.resolve([]),
        fetchAlbums(null, auth, true),
        isAlbumRoot
          ? Promise.resolve({ photos: [], total: 0, hasMore: false, nextOffset: 0 })
          : fetchPhotos(
              {
                albumId: activeSection === 'albums' ? currentAlbumId : null,
                favoritesOnly: activeSection === 'favorites',
                q: searchQuery.trim() || undefined,
                sort: sortBy,
                mediaType: mediaFilter,
                syncStatus: syncFilter,
                dateFrom: dateFrom || undefined,
                dateTo: dateTo || undefined,
                limit: PAGE_SIZE,
                offset: 0,
              },
              auth
            ),
        activeSection === 'albums'
          ? fetchBreadcrumbs(currentAlbumId)
          : Promise.resolve([
              { id: null, name: activeSection === 'favorites' ? 'Foto Favorit' : 'Galeri Kamera' },
            ]),
      ]);
      if (requestId !== galleryRequestIdRef.current) return;
      setAlbums(subAlbums);
      setAllAlbums(flatAlbums);
      setPhotos(photoRes.photos);
      setTotalPhotos(photoRes.total);
      setHasMorePhotos(Boolean(photoRes.hasMore));
      setBreadcrumbs(crumbs);
    } catch (err) {
      if (requestId !== galleryRequestIdRef.current) return;
      showToast(err instanceof Error ? err.message : 'Gagal memuat galeri.');
    } finally {
      if (requestId === galleryRequestIdRef.current) {
        setLoading(false);
      }
    }
  }, [
    sessionHydrated,
    activeSection,
    currentAlbumId,
    searchQuery,
    sortBy,
    mediaFilter,
    syncFilter,
    dateFrom,
    dateTo,
    auth,
    sharedView,
    requireAuthToView,
    currentUser,
    isAdmin,
    showToast,
  ]);

  const handleLoadMore = async () => {
    if (sharedView || loadingMore || !hasMorePhotos) return;
    const requestId = galleryRequestIdRef.current;
    setLoadingMore(true);
    try {
      const photoRes = await fetchPhotos(
        {
          albumId: activeSection === 'albums' ? currentAlbumId : null,
          favoritesOnly: activeSection === 'favorites',
          q: searchQuery.trim() || undefined,
          sort: sortBy,
          mediaType: mediaFilter,
          syncStatus: syncFilter,
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
          limit: PAGE_SIZE,
          offset: photos.length,
        },
        auth
      );
      if (requestId !== galleryRequestIdRef.current) return;
      setPhotos((prev) => {
        const existing = new Set(prev.map((p) => p.id));
        const next = [...prev];
        for (const item of photoRes.photos) {
          if (!existing.has(item.id)) next.push(item);
        }
        return next;
      });
      setTotalPhotos(photoRes.total);
      setHasMorePhotos(Boolean(photoRes.hasMore));
    } catch (err) {
      if (requestId !== galleryRequestIdRef.current) return;
      showToast(err instanceof Error ? err.message : 'Gagal memuat foto berikutnya.');
    } finally {
      setLoadingMore(false);
    }
  };

  // Stable refs for SSE & focus refresh so search keystrokes / filter changes never reconnect EventSource
  const liveRefreshRef = useRef({
    loadGallery,
    openResolvedShare,
    sharedView,
    auth,
  });
  liveRefreshRef.current = { loadGallery, openResolvedShare, sharedView, auth };

  // Auto-bridge Admin's Google Drive token to backend server for automatic workspace uploads & two-way sync
  useEffect(() => {
    if (!isAdmin || !googleAccessToken) return;
    if (lastSyncedDriveTokenRef.current === googleAccessToken) return;
    lastSyncedDriveTokenRef.current = googleAccessToken;

    let cancelled = false;
    registerAdminDriveSession(googleAccessToken, auth)
      .then((res) => {
        if (cancelled) return;
        setWorkspaceDriveStatus(res.driveStatus);
        setActivityRefreshKey((k) => k + 1);
        if (res.syncResult && (res.syncResult.foldersSynced > 0 || res.syncResult.photosSynced > 0)) {
          void liveRefreshRef.current.loadGallery({ silent: true });
          showToast(
            `Google Drive Workspace aktif: ${res.syncResult.foldersSynced} folder & ${res.syncResult.photosSynced} media disinkronkan.`
          );
        }
      })
      .catch((err) => {
        lastSyncedDriveTokenRef.current = null;
        if (!cancelled && err instanceof Error && err.message) {
          showToast(err.message);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isAdmin, googleAccessToken, auth, showToast]);

  const hasSignedInUser = Boolean(currentUser);

  // Real-time workspace SSE stream (only connects when Node backend is available, never churns on filter/search)
  useEffect(() => {
    if (!sessionHydrated) return;
    if (requireAuthToView && !hasSignedInUser && !isAdmin) return;
    if (typeof EventSource === 'undefined') return;

    let closed = false;
    let debounceTimer: number | null = null;
    let es: EventSource | null = null;
    let onWorkspace: ((evt: MessageEvent) => void) | null = null;

    const refreshFromWorkspaceEvent = (eventType?: string) => {
      if (debounceTimer !== null) {
        window.clearTimeout(debounceTimer);
      }
      debounceTimer = window.setTimeout(() => {
        if (closed) return;
        const { loadGallery: lg, openResolvedShare: ors, sharedView: sv, auth: curAuth } = liveRefreshRef.current;
        if (sv) {
          void ors(sv.token, curAuth, { silent: true });
        } else {
          void lg({ silent: true });
        }
        void fetchWorkspaceDriveStatus()
          .then((res) => setWorkspaceDriveStatus(res.driveStatus))
          .catch(() => {});
        if (eventType === 'settings:changed' || eventType === 'users:changed') {
          void fetchSessionState()
            .then((session) => {
              if (closed || !session) return;
              setAllowMemberUploads(session.allowMemberUploads);
              setRequireAuthToView(Boolean(session.requireAuthToView));
              if (session.driveStatus) setWorkspaceDriveStatus(session.driveStatus);
              if (session.user) setCurrentUser(session.user);
              setAdminSessionActive(Boolean(session.isAdmin));
            })
            .catch(() => {});
        }
        setActivityRefreshKey((k) => k + 1);
      }, 250);
    };

    void isNodeBackendAvailable().then((available) => {
      if (closed || !available) return;
      es = new EventSource(getWorkspaceEventsUrl(), { withCredentials: true });
      es.onopen = () => {
        sseConnectedRef.current = true;
      };
      es.onerror = () => {
        sseConnectedRef.current = false;
      };
      onWorkspace = (evt: MessageEvent) => {
        let type = '';
        try {
          const parsed = JSON.parse(evt.data) as { type?: string };
          type = parsed.type || '';
        } catch {
          type = '';
        }
        refreshFromWorkspaceEvent(type);
      };
      es.addEventListener('workspace', onWorkspace);
    });

    return () => {
      closed = true;
      sseConnectedRef.current = false;
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      if (es && onWorkspace) {
        es.removeEventListener('workspace', onWorkspace);
      }
      es?.close();
    };
  }, [sessionHydrated, requireAuthToView, hasSignedInUser, isAdmin]);

  // Silent workspace refresh on focus/visibility & gentle fallback interval when Node backend is active without SSE
  useEffect(() => {
    if (!sessionHydrated || (!hasSignedInUser && !isAdmin)) return;
    let disposed = false;
    let lastRefreshAt = 0;

    const handleWorkspaceRefresh = (force = false) => {
      if (document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (!force && now - lastRefreshAt < 5_000) return;
      lastRefreshAt = now;
      const { loadGallery: lg, openResolvedShare: ors, sharedView: sv, auth: curAuth } = liveRefreshRef.current;
      if (sv) {
        void ors(sv.token, curAuth, { silent: true });
      } else {
        void lg({ silent: true });
      }
      void fetchWorkspaceDriveStatus()
        .then((res) => setWorkspaceDriveStatus(res.driveStatus))
        .catch(() => {});
    };

    const onFocusOrVisible = () => {
      void isNodeBackendAvailable().then((available) => {
        if (!disposed && available) handleWorkspaceRefresh(false);
      });
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);

    const fallbackInterval = window.setInterval(() => {
      if (!sseConnectedRef.current) {
        void isNodeBackendAvailable().then((available) => {
          if (!disposed && available) handleWorkspaceRefresh(true);
        });
      }
    }, 20_000);

    return () => {
      disposed = true;
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
      window.clearInterval(fallbackInterval);
    };
  }, [sessionHydrated, hasSignedInUser, isAdmin]);

  useEffect(() => {
    if (sharedView) return;
    const timer = window.setTimeout(() => {
      loadGallery();
    }, searchQuery ? 180 : 0);
    return () => window.clearTimeout(timer);
  }, [loadGallery, searchQuery, sharedView]);

  // Clear selection when navigating between views
  useEffect(() => {
    setSelectedIds(new Set());
    setSelectionMode(false);
  }, [currentAlbumId, activeSection, sharedView]);

  const requireAdminThen = (action: () => void) => {
    if (isAdmin) {
      action();
    } else if (canOpenAdminLogin) {
      setPendingAdminAction(() => action);
      setAdminModalOpen(true);
    } else {
      showToast('Hanya Admin workspace yang memiliki kewenangan untuk aksi ini.');
    }
  };

  const requireContributorThen = (action: () => void) => {
    if (canContribute) {
      action();
    } else if (!currentUser) {
      setAuthInitialMode('register');
      setPageScreen('auth');
      showToast('Daftar atau masuk akun terlebih dahulu untuk membuat folder dan mengunggah foto.');
    } else {
      showToast('Akun Penonton hanya dapat melihat galeri.');
    }
  };

  const isAlbumDirectoryRoot = Boolean(!sharedView && activeSection === 'albums' && !currentAlbumId);

  const displayedAlbums = useMemo(() => {
    if (activeSection !== 'albums') return [];
    if (currentAlbumId) return albums;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return allAlbums;
    return allAlbums.filter(
      (a) =>
        a.name.toLowerCase().includes(q) ||
        (a.description || '').toLowerCase().includes(q)
    );
  }, [activeSection, currentAlbumId, albums, allAlbums, searchQuery]);

  const currentAlbumName = useMemo(() => {
    if (sharedView) return sharedView.title;
    if (activeSection === 'favorites') return 'Foto Favorit';
    if (activeSection === 'gallery') return 'Galeri Kamera';
    if (!currentAlbumId) return 'Semua Album';
    return breadcrumbs[breadcrumbs.length - 1]?.name || 'Album';
  }, [sharedView, activeSection, currentAlbumId, breadcrumbs]);

  const selectedPhotoList = useMemo(
    () => photos.filter((p) => selectedIds.has(p.id)),
    [photos, selectedIds]
  );

  const imageOnlyPhotos = useMemo(
    () => photos.filter((p) => p.mediaType !== 'video'),
    [photos]
  );

  const landingShowcasePhotos = useMemo(
    () => (imageOnlyPhotos.length > 0 ? imageOnlyPhotos : showcasePhotos),
    [imageOnlyPhotos, showcasePhotos]
  );

  const authSlideshowPhotos = useMemo<AuthSlideshowPhoto[]>(() => {
    const items: AuthSlideshowPhoto[] = [];
    const seenUrls = new Set<string>();
    const sourcePhotos = imageOnlyPhotos.length > 0 ? imageOnlyPhotos : showcasePhotos;

    for (const p of sourcePhotos) {
      if (!p.url || seenUrls.has(p.url)) continue;
      seenUrls.add(p.url);
      items.push({
        id: p.id,
        url: p.url,
        title: p.title,
        albumName: p.albumName ?? null,
      });
      if (items.length >= 12) return items;
    }

    for (const alb of allAlbums) {
      if (!alb.coverUrl || seenUrls.has(alb.coverUrl)) continue;
      seenUrls.add(alb.coverUrl);
      items.push({
        id: `alb-${alb.id}`,
        url: alb.coverUrl,
        title: alb.name,
        albumName: 'Sampul Album',
      });
      if (items.length >= 12) break;
    }

    return items;
  }, [imageOnlyPhotos, showcasePhotos, allAlbums]);

  const canModifyPhoto = useCallback(
    (photo: PhotoItem) => Boolean(!sharedView && canEditPhotos && (isAdmin || photo.canManage)),
    [sharedView, canEditPhotos, isAdmin]
  );

  const activeFilterCount =
    (mediaFilter !== 'all' ? 1 : 0) +
    (syncFilter !== 'all' ? 1 : 0) +
    (dateFrom ? 1 : 0) +
    (dateTo ? 1 : 0);

  const handleOpenAlbum = (album: AlbumItem) => {
    if (album.isPrivate && !album.isUnlocked) {
      setUnlockModalAlbum(album);
      return;
    }
    setActiveSection('albums');
    setCurrentAlbumId(album.id);
  };

  const handleToggleFavorite = async (photo: PhotoItem) => {
    if (sharedView) return;
    if (!currentUser && !isAdmin) {
      showToast('Masuk ke akun Anda terlebih dahulu untuk menyimpan foto favorit.');
      return;
    }
    try {
      const res = await toggleFavoritePhoto(photo.id, auth);
      setPhotos((prev) =>
        prev
          .map((p) => (p.id === photo.id ? { ...p, isFavorite: res.isFavorite } : p))
          .filter((p) => (activeSection === 'favorites' ? p.isFavorite : true))
      );
      if (activeSection === 'favorites' && !res.isFavorite) {
        setTotalPhotos((prev) => Math.max(0, prev - 1));
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengubah status favorit.');
    }
  };

  const handleDeleteSinglePhoto = (photo: PhotoItem) => {
    if (!isAdmin) {
      showToast('Hanya Admin yang dapat menghapus foto.');
      return;
    }
    setConfirmDialog({ kind: 'delete-photo', photo });
  };

  const handleDeleteAlbum = (album: AlbumItem) => {
    if (!isAdmin) {
      showToast('Hanya Admin yang dapat menghapus album.');
      return;
    }
    setConfirmDialog({ kind: 'delete-album', album });
  };

  // Multi-select handlers (keep state updaters pure)
  const handleToggleSelect = (photoId: string) => {
    const next = new Set(selectedIds);
    if (next.has(photoId)) next.delete(photoId);
    else next.add(photoId);
    setSelectedIds(next);
    if (next.size === 0) {
      setSelectionMode(false);
    }
  };

  const handleEnterSelectionWithPhoto = (photoId: string) => {
    setSelectionMode(true);
    setSelectedIds(new Set([photoId]));
  };

  const handleSelectGroup = (groupPhotoIds: string[]) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      const allSelected = groupPhotoIds.every((id) => next.has(id));
      for (const id of groupPhotoIds) {
        if (allSelected) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  };

  const handleDownloadSelectedZip = async () => {
    if (!canDownload) {
      showToast('Penonton hanya dapat melihat galeri dan tidak dapat mengunduh foto.');
      return;
    }
    if (selectedPhotoList.length === 0) return;
    setIsDownloadingZip(true);
    setZipProgress({ done: 0, total: selectedPhotoList.length });
    try {
      const result = await downloadPhotosAsZip(selectedPhotoList, (done, total) => {
        setZipProgress({ done, total });
      });
      showToast(
        result.failed > 0
          ? `${result.added} media diunduh sebagai ZIP (${result.failed} gagal).`
          : `${result.added} media berhasil diunduh sebagai ZIP.`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal membuat arsip ZIP.');
    } finally {
      setIsDownloadingZip(false);
      setZipProgress(null);
    }
  };

  const handleBatchMove = async (targetAlbumId: string | null) => {
    requireAdminThen(() => {
      const targetAlbumName =
        targetAlbumId === null
          ? 'Galeri Utama'
          : allAlbums.find((a) => a.id === targetAlbumId)?.name || 'Album Tujuan';
      setConfirmDialog({
        kind: 'batch-move',
        photos: selectedPhotoList,
        targetAlbumId,
        targetAlbumName,
      });
    });
  };

  const handleBatchDelete = async () => {
    requireAdminThen(() => {
      setConfirmDialog({
        kind: 'batch-delete',
        photos: selectedPhotoList,
      });
    });
  };

  const executeConfirmedDialog = async (includeDrive: boolean) => {
    if (!confirmDialog) return;
    try {
      if (confirmDialog.kind === 'delete-photo') {
        const { photo } = confirmDialog;
        await deletePhoto(photo.id, auth);
        let driveFailed = false;
        if (includeDrive && googleAccessToken && photo.driveFileId) {
          await trashDriveItem(photo.driveFileId, googleAccessToken).catch(() => {
            driveFailed = true;
          });
        }
        setPhotos((prev) => prev.filter((p) => p.id !== photo.id));
        setTotalPhotos((prev) => Math.max(0, prev - 1));
        setLightboxIndex(null);
        showToast(
          includeDrive && photo.driveFileId
            ? driveFailed
              ? 'Foto dihapus dari galeri (gagal menghapus di Google Drive).'
              : 'Foto dihapus dari galeri & dipindahkan ke Sampah Google Drive.'
            : 'Foto berhasil dihapus.'
        );
      } else if (confirmDialog.kind === 'delete-album') {
        const { album } = confirmDialog;
        await deleteAlbum(album.id, auth);
        let driveFailed = false;
        if (includeDrive && googleAccessToken && album.driveFolderId) {
          await trashDriveItem(album.driveFolderId, googleAccessToken).catch(() => {
            driveFailed = true;
          });
        }
        await loadGallery();
        showToast(
          includeDrive && album.driveFolderId
            ? driveFailed
              ? `Album "${album.name}" dihapus dari galeri (gagal menghapus di Google Drive).`
              : `Album "${album.name}" dihapus dari galeri & Google Drive.`
            : `Album "${album.name}" dihapus.`
        );
      } else if (confirmDialog.kind === 'batch-delete') {
        const targetPhotos = confirmDialog.photos;
        const res = await batchDeletePhotos(
          targetPhotos.map((p) => p.id),
          auth
        );
        let driveErrors = 0;
        if (includeDrive && googleAccessToken) {
          for (const p of targetPhotos) {
            if (p.driveFileId) {
              await trashDriveItem(p.driveFileId, googleAccessToken).catch(() => {
                driveErrors++;
              });
            }
          }
        }
        setSelectedIds(new Set());
        setSelectionMode(false);
        await loadGallery();
        showToast(
          driveErrors > 0
            ? `${res.deletedCount} foto dihapus (${driveErrors} gagal di Google Drive).`
            : `${res.deletedCount} foto berhasil dihapus.`
        );
      } else if (confirmDialog.kind === 'batch-move') {
        const { photos: targetPhotos, targetAlbumId } = confirmDialog;
        const res = await batchMovePhotos(
          targetPhotos.map((p) => p.id),
          targetAlbumId,
          auth
        );
        let driveErrors = 0;
        if (includeDrive && googleAccessToken) {
          const targetAlbumObj = targetAlbumId
            ? allAlbums.find((a) => a.id === targetAlbumId) || null
            : null;
          const albumsSnapshot = allAlbums.map((a) => ({ ...a }));
          for (const p of targetPhotos) {
            if (p.driveFileId) {
              await moveDriveFileToAlbum({
                fileId: p.driveFileId,
                targetAlbum: targetAlbumObj,
                allAlbums: albumsSnapshot,
                accessToken: googleAccessToken,
                auth,
              }).catch(() => {
                driveErrors++;
              });
            }
          }
        }
        setSelectedIds(new Set());
        setSelectionMode(false);
        await loadGallery();
        showToast(
          driveErrors > 0
            ? `${res.movedCount} foto dipindahkan (${driveErrors} gagal di Google Drive).`
            : `${res.movedCount} foto berhasil dipindahkan.`
        );
      }
      setConfirmDialog(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menjalankan aksi.');
    }
  };

  const handleExitSharedView = () => {
    const cleanUrl = window.location.pathname;
    window.history.replaceState({}, '', cleanUrl);
    setSharedView(null);
    setShareError(null);
  };

  const handleDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    if (sharedView || !canContribute) return;
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dragCounterRef.current += 1;
    setIsDraggingFiles(true);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (sharedView || !canContribute) return;
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (sharedView || !canContribute) return;
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
    if (dragCounterRef.current === 0) {
      setIsDraggingFiles(false);
    }
  };

  const handleDropFiles = (e: React.DragEvent<HTMLDivElement>) => {
    if (sharedView || !canContribute) return;
    if (!e.dataTransfer.files || e.dataTransfer.files.length === 0) return;
    e.preventDefault();
    dragCounterRef.current = 0;
    setIsDraggingFiles(false);

    const mediaFiles = Array.from(e.dataTransfer.files).filter(
      (f) => f.type.startsWith('image/') || f.type.startsWith('video/')
    );
    if (mediaFiles.length === 0) {
      showToast('Hanya berkas foto atau video yang dapat diunggah.');
      return;
    }
    setDroppedFiles(mediaFiles);
    requireContributorThen(() => setUploadOpen(true));
  };

  const resolveStudioImages = async (list: PhotoItem[]): Promise<PhotoItem[]> => {
    const direct = list.filter((p) => p.mediaType !== 'video');
    if (direct.length > 0) return direct;
    if (isAlbumDirectoryRoot) {
      try {
        const res = await fetchPhotos({ limit: PAGE_SIZE, offset: 0, mediaType: 'image' }, auth);
        return res.photos.filter((p) => p.mediaType !== 'video');
      } catch {
        return [];
      }
    }
    return [];
  };

  const openFlipbookFromImages = async (list: PhotoItem[]) => {
    const isAllCurrentImages = list === imageOnlyPhotos;
    const imgs = await resolveStudioImages(list);
    if (imgs.length === 0) {
      showToast('Belum ada foto (gambar) untuk dibuka di Flipbook.');
      return;
    }
    setFlipbookPhotos(isAllCurrentImages ? null : imgs);
    setFlipbookOpen(true);
  };

  const openCollageFromImages = async (list: PhotoItem[]) => {
    if (!canEditPhotos) {
      showToast('Penonton hanya dapat melihat galeri dan tidak dapat mengedit atau membuat kolase.');
      return;
    }
    const isAllCurrentImages = list === imageOnlyPhotos;
    const imgs = await resolveStudioImages(list);
    if (imgs.length === 0) {
      showToast('Belum ada foto (gambar) untuk Studio Kolase.');
      return;
    }
    setCollagePhotos(isAllCurrentImages ? null : imgs);
    setCollageOpen(true);
  };

  const handleLogoutAdmin = async () => {
    // Wait for server cookie invalidation BEFORE clearing state so no race re-hydrates adminSessionActive
    lastSyncedDriveTokenRef.current = null;
    await logoutSession('admin').catch(() => {});
    setAdminToken(null);
    setAdminSessionActive(false);
    void fetchWorkspaceDriveStatus()
      .then((res) => setWorkspaceDriveStatus(res.driveStatus))
      .catch(() => {});
    showToast(
      currentUser?.role === 'admin'
        ? 'Sesi PIN Admin diakhiri (akun Anda masih berstatus Admin; gunakan Keluar Akun untuk keluar penuh).'
        : 'Keluar dari Mode Admin.'
    );
  };

  const handleLogoutUser = async () => {
    // Preserve server Drive bridge for remaining workspace members
    lastSyncedDriveTokenRef.current = null;
    await logoutSession('all').catch(() => {});
    // Clear any cached private media from PWA Cache Storage on logout
    if (typeof window !== 'undefined' && 'caches' in window) {
      void window.caches.delete('galerikamera-media-cache').catch(() => {});
    }
    setUserToken(null);
    setCurrentUser(null);
    setAdminToken(null);
    setAdminSessionActive(false);
    setAlbumTokens({});
    setProfileModalOpen(false);
    setActiveSection('gallery');
    setCurrentAlbumId(null);
    if (googleUser) {
      await googleSignOut().catch(() => {});
      setGoogleUser(null);
      setGoogleAccessToken(null);
    }
    void fetchWorkspaceDriveStatus()
      .then((res) => setWorkspaceDriveStatus(res.driveStatus))
      .catch(() => {});
    setAuthInitialMode('login');
    setPageScreen('auth');
    showToast('Anda telah keluar dari akun.');
  };

  const handleSyncPendingWorkspace = useCallback(async () => {
    const res = await syncPendingWorkspaceDrive(auth);
    setWorkspaceDriveStatus(res.driveStatus);
    await loadGallery({ silent: true });
    setActivityRefreshKey((k) => k + 1);
    return res.syncResult;
  }, [auth, loadGallery]);

  const handleSyncTwoWayWorkspace = useCallback(async () => {
    const res = await syncTwoWayDrive(auth);
    setWorkspaceDriveStatus(res.driveStatus);
    if (sharedView) {
      await openResolvedShare(sharedView.token, auth, { silent: true });
    } else {
      await loadGallery({ silent: true });
    }
    setActivityRefreshKey((k) => k + 1);
    return res.syncResult;
  }, [auth, loadGallery, openResolvedShare, sharedView]);

  if (pageScreen === 'landing' && !sharedView) {
    return (
      <>
        <LandingPage
          isDark={isDark}
          canExploreDemo={!requireAuthToView && !pendingShareToken}
          isSignedIn={Boolean(currentUser || isAdmin)}
          galleryPhotos={landingShowcasePhotos}
          totalPhotos={imageOnlyPhotos.length > 0 ? totalPhotos : showcaseTotalPhotos}
          totalAlbums={allAlbums.length > 0 ? allAlbums.length : showcaseTotalAlbums}
          isLoadingGallery={!sessionHydrated || (loading && showcaseLoading)}
          onToggleTheme={() => setIsDark((v) => !v)}
          onOpenAuth={(mode) => {
            setAuthInitialMode(mode);
            setPageScreen('auth');
          }}
          onEnterGallery={() => {
            if ((requireAuthToView || pendingShareToken) && !currentUser && !isAdmin) {
              setAuthInitialMode('login');
              setPageScreen('auth');
              return;
            }
            setPageScreen('gallery');
          }}
          onSelectPhoto={(photo) => {
            if ((requireAuthToView || pendingShareToken) && !currentUser && !isAdmin) {
              setAuthInitialMode('login');
              setPageScreen('auth');
              return;
            }
            const idx = photos.findIndex((p) => p.id === photo.id);
            setPageScreen('gallery');
            if (idx >= 0) {
              setLightboxAutoplay(false);
              setLightboxIndex(idx);
            }
          }}
          onOpenLegal={(tab) => setLegalModalState({ open: true, tab })}
        />

        {toast && (
          <div
            role="status"
            aria-live="polite"
            className="fixed top-6 left-1/2 -translate-x-1/2 z-[80] rounded-xl bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 px-4 py-2 text-xs font-semibold shadow-xl"
          >
            {toast}
          </div>
        )}

        {legalModalState.open && (
          <Suspense fallback={null}>
            <LegalModal
              isOpen={legalModalState.open}
              initialTab={legalModalState.tab}
              onClose={() => setLegalModalState((prev) => ({ ...prev, open: false }))}
            />
          </Suspense>
        )}
      </>
    );
  }

  if (pageScreen === 'auth' && !sharedView) {
    return (
      <>
        <AuthScreen
          initialMode={authInitialMode}
          isDark={isDark}
          canReturnToGallery={Boolean((currentUser || isAdmin) && !pendingShareToken)}
          shareInvite={shareInvite}
          slideshowPhotos={authSlideshowPhotos}
          onToggleTheme={() => setIsDark((v) => !v)}
          onBackToLanding={() => setPageScreen('landing')}
          onAuthSuccess={async (payload) => {
            setUserToken(payload.userToken);
            setCurrentUser(payload.user);
            if (payload.adminToken) {
              setAdminToken(payload.adminToken);
              setAdminSessionActive(true);
            }
            if (payload.googleUser) {
              setGoogleUser(payload.googleUser);
            }
            if (payload.googleAccessToken) {
              setGoogleAccessToken(payload.googleAccessToken);
            }

            let latestDriveStatus = payload.driveStatus;
            if (latestDriveStatus) {
              setWorkspaceDriveStatus(latestDriveStatus);
            } else {
              const statusRes = await fetchWorkspaceDriveStatus().catch(() => null);
              if (statusRes?.driveStatus) {
                latestDriveStatus = statusRes.driveStatus;
                setWorkspaceDriveStatus(statusRes.driveStatus);
              }
            }

            const nextAuth: AuthContextHeaders = {
              adminToken: payload.adminToken || adminToken,
              userToken: payload.userToken,
              albumTokens,
            };
            if (pendingShareToken) {
              await openResolvedShare(pendingShareToken, nextAuth);
              const roleText =
                payload.user.role === 'admin'
                  ? 'Admin'
                  : payload.user.role === 'viewer'
                    ? 'Penonton'
                    : 'Kontributor';
              showToast(`Selamat datang, ${payload.user.name} (${roleText})!`);
            } else {
              setPageScreen('gallery');
              showToast(
                payload.user.role === 'admin' && !payload.googleAccessToken && !latestDriveStatus?.connected
                  ? `Selamat datang, ${payload.user.name}! Buka menu Drive untuk mengaktifkan sinkronisasi Google Drive.`
                  : latestDriveStatus?.connected && payload.user.role !== 'admin'
                    ? `Selamat datang, ${payload.user.name}! Terhubung ke Google Drive Workspace.`
                    : `Selamat datang, ${payload.user.name}!`
              );
            }
            setActivityRefreshKey((k) => k + 1);
          }}
          onContinueAsGuest={() => {
            if (requireAuthToView || pendingShareToken) return;
            setPageScreen('gallery');
          }}
        />

        {toast && (
          <div
            role="status"
            aria-live="polite"
            className="fixed top-6 left-1/2 -translate-x-1/2 z-[80] rounded-xl bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 px-4 py-2 text-xs font-semibold shadow-xl"
          >
            {toast}
          </div>
        )}

        <AdminLoginModal
          isOpen={adminModalOpen}
          needsSetup={needsAdminSetup}
          googleUser={googleUser}
          onGoogleSignedIn={(user, token) => {
            setGoogleUser(user);
            setGoogleAccessToken(token);
          }}
          onClose={() => {
            setAdminModalOpen(false);
            setPendingAdminAction(null);
          }}
          onSuccess={async (token) => {
            setAdminToken(token);
            setAdminSessionActive(true);
            setNeedsAdminSetup(false);
            if (pendingShareToken) {
              await openResolvedShare(pendingShareToken, { adminToken: token, userToken, albumTokens });
            } else {
              setPageScreen('gallery');
            }
            showToast('Mode Admin aktif.');
          }}
        />

        {legalModalState.open && (
          <Suspense fallback={null}>
            <LegalModal
              isOpen={legalModalState.open}
              initialTab={legalModalState.tab}
              onClose={() => setLegalModalState((prev) => ({ ...prev, open: false }))}
            />
          </Suspense>
        )}
      </>
    );
  }

  return (
    <div
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDropFiles}
      className="min-h-[100dvh] bg-stone-50 dark:bg-neutral-950 text-stone-900 dark:text-stone-100 pb-[calc(4.75rem+env(safe-area-inset-bottom,0px))] md:pb-6"
    >
      {/* Drag & Drop Full-Window Overlay */}
      {isDraggingFiles && !sharedView && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-indigo-950/70 backdrop-blur-sm p-6 pointer-events-none">
          <div className="flex flex-col items-center justify-center rounded-3xl border-2 border-dashed border-indigo-300 bg-neutral-900/90 px-10 py-12 text-center text-white shadow-2xl">
            <UploadCloud className="w-12 h-12 text-indigo-400 mb-3 animate-bounce" />
            <h2 className="text-lg font-bold">Lepaskan untuk Mengunggah ke GALERI KAMERA</h2>
            <p className="mt-1 text-xs text-stone-300">
              Mendukung Foto (JPG, PNG, WebP) & Video (MP4, WebM, MOV)
            </p>
          </div>
        </div>
      )}

      <Header
        activeSection={activeSection}
        searchQuery={searchQuery}
        isAdmin={isAdmin}
        canContribute={canContribute}
        canEditPhotos={canEditPhotos}
        canOpenAdminLogin={canOpenAdminLogin}
        isDark={isDark}
        isGoogleConnected={Boolean(googleUser && googleAccessToken)}
        workspaceDriveConnected={Boolean(workspaceDriveStatus?.connected)}
        currentUser={currentUser}
        onSelectSection={(sec) => {
          if (sharedView) handleExitSharedView();
          setActiveSection(sec);
          setCurrentAlbumId(null);
        }}
        onSearchChange={setSearchQuery}
        onOpenFlipbook={() => openFlipbookFromImages(photos)}
        onOpenCollage={() => openCollageFromImages(photos)}
        onOpenShare={() => setShareModalOpen(true)}
        onOpenGoogleDrive={() => setDriveModalOpen(true)}
        onOpenActivityLog={() => setActivityLogOpen(true)}
        onOpenUpload={() => requireContributorThen(() => setUploadOpen(true))}
        onOpenCreateAlbum={() => requireContributorThen(() => setCreateAlbumOpen(true))}
        onOpenAdminSettings={() => requireAdminThen(() => setAdminSettingsOpen(true))}
        onOpenTrash={() => requireAdminThen(() => setTrashOpen(true))}
        onToggleTheme={() => setIsDark((v) => !v)}
        onOpenAdminLogin={() => {
          if (canOpenAdminLogin) setAdminModalOpen(true);
        }}
        onLogoutAdmin={handleLogoutAdmin}
        onOpenAuth={(mode) => {
          setAuthInitialMode(mode);
          setPageScreen('auth');
        }}
        onOpenProfile={() => setProfileModalOpen(true)}
        onOpenLegal={() => setLegalModalState({ open: true, tab: 'privacy' })}
        onLogoutUser={handleLogoutUser}
      />

      <main className="w-full px-3 sm:px-6 lg:px-8 pt-2.5 sm:pt-4">
        {/* Shared Link Error */}
        {shareError && (
          <div className="mb-4 flex items-center justify-between gap-3 rounded-2xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/50 px-4 py-3 text-sm text-rose-700 dark:text-rose-200">
            <span>{shareError}</span>
            <button
              type="button"
              onClick={handleExitSharedView}
              className="rounded-lg bg-rose-600 px-3 py-1 text-xs font-semibold text-white shrink-0"
            >
              Ke Galeri Utama
            </button>
          </div>
        )}

        {/* Shared View Banner (?share=<token>) */}
        {sharedView && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-200 dark:border-indigo-900/70 bg-indigo-50/80 dark:bg-indigo-950/40 px-4 py-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                  Workspace Bersama GALERI KAMERA
                </span>
                <span className="rounded-md bg-indigo-600 px-2 py-0.5 text-[10px] font-semibold text-white">
                  Peran:{' '}
                  {currentUser?.role === 'admin' || isAdmin
                    ? 'Admin'
                    : currentUser?.role === 'contributor' || canContribute
                      ? 'Kontributor'
                      : 'Penonton'}
                </span>
              </div>
              <h1 className="font-editorial text-lg sm:text-xl font-bold text-stone-900 dark:text-stone-100">
                {sharedView.title}
              </h1>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {canContribute && (
                <>
                  <button
                    type="button"
                    onClick={() => setCreateAlbumOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-neutral-900 px-3 py-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50"
                  >
                    <FolderPlus className="w-3.5 h-3.5" />
                    Buat Album
                  </button>
                  <button
                    type="button"
                    onClick={() => setUploadOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Unggah Foto
                  </button>
                </>
              )}
              {photos.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    setLightboxAutoplay(true);
                    setLightboxIndex(0);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  <Play className="w-3.5 h-3.5" />
                  Auto Slideshow
                </button>
              )}
              {photos.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setFlipbookPhotos(photos);
                    setFlipbookOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-stone-900 dark:bg-stone-100 px-3 py-1.5 text-xs font-semibold text-white dark:text-stone-900 hover:opacity-90"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  Buka Flipbook
                </button>
              )}
              <button
                type="button"
                onClick={handleExitSharedView}
                className="inline-flex items-center gap-1 rounded-xl border border-stone-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3 py-1.5 text-xs font-semibold text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-neutral-800"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Workspace Penuh
              </button>
            </div>
          </div>
        )}

        {/* Breadcrumb */}
        {!sharedView && activeSection === 'albums' && currentAlbumId && (
          <Breadcrumb items={breadcrumbs} onNavigate={(id) => setCurrentAlbumId(id)} />
        )}

        {/* Compact Gallery Toolbar */}
        <div className="mt-0.5 mb-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="min-w-0">
              <h1 className="font-editorial text-lg sm:text-2xl font-bold tracking-tight text-stone-900 dark:text-stone-100 truncate">
                {currentAlbumName}
              </h1>
              <p className="text-[11px] sm:text-xs text-stone-500 dark:text-neutral-400">
                {isAlbumDirectoryRoot
                  ? `${displayedAlbums.length} album`
                  : `${sharedView ? photos.length : totalPhotos || photos.length} foto${
                      albums.length > 0 && !sharedView && activeSection === 'albums'
                        ? ` · ${albums.length} sub-album`
                        : ''
                    }`}
              </p>
            </div>

            {/* Mobile quick actions aligned cleanly opposite title */}
            {!sharedView && (
              <div className="flex sm:hidden items-center gap-1.5 shrink-0">
                {isAlbumDirectoryRoot ? (
                  canContribute && (
                    <button
                      type="button"
                      onClick={() => requireContributorThen(() => setCreateAlbumOpen(true))}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 px-3 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
                    >
                      <FolderPlus className="w-3.5 h-3.5" />
                      <span>Buat Album</span>
                    </button>
                  )
                ) : (
                  canContribute && photos.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        if (selectionMode) {
                          setSelectionMode(false);
                          setSelectedIds(new Set());
                        } else {
                          setSelectionMode(true);
                        }
                      }}
                      className={`inline-flex h-9 items-center gap-1 rounded-xl border px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        selectionMode
                          ? 'border-indigo-500 bg-indigo-600 text-white'
                          : 'border-stone-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 text-stone-700 dark:text-stone-200'
                      }`}
                    >
                      <CheckSquare className="w-3.5 h-3.5" />
                      <span>{selectionMode ? 'Selesai' : 'Pilih'}</span>
                    </button>
                  )
                )}
                <button
                  type="button"
                  aria-label="Bagikan Album"
                  onClick={() => setShareModalOpen(true)}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-stone-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 text-stone-700 dark:text-stone-200 shrink-0"
                >
                  <QrCode className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar sm:flex-wrap sm:overflow-visible">
            {/* Searchable Album Quick-Jump Dropdown (type + Enter to apply) */}
            {!sharedView && allAlbums.length > 0 && (
              <div className="w-44 sm:w-52 shrink-0">
                <SearchableAlbumSelect
                  albums={allAlbums}
                  value={activeSection === 'albums' ? currentAlbumId || '' : ''}
                  onChange={(nextId) => {
                    if (!nextId) {
                      setActiveSection('albums');
                      setCurrentAlbumId(null);
                      return;
                    }
                    const picked = allAlbums.find((a) => a.id === nextId);
                    if (picked) {
                      handleOpenAlbum(picked);
                    }
                  }}
                  variant="compact"
                  rootLabel={activeSection === 'albums' ? 'Semua Album' : 'Cari / Buka Album...'}
                  searchPlaceholder="Ketik album lalu Enter..."
                  ariaLabel="Cari dan buka album"
                />
              </div>
            )}

            {/* Sort & Filter Controls */}
            {!sharedView && !isAlbumDirectoryRoot && (
              <>
                <div className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-stone-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-2.5 sm:px-3 text-xs shrink-0">
                  <ArrowUpDown className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                  <select
                    aria-label="Urutkan"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as PhotoSortOption)}
                    className="bg-transparent text-xs font-medium text-stone-700 dark:text-stone-200 focus:outline-none"
                  >
                    <option value="newest" className="dark:bg-neutral-900">Terbaru</option>
                    <option value="oldest" className="dark:bg-neutral-900">Terlama</option>
                    <option value="title_asc" className="dark:bg-neutral-900">Judul A-Z</option>
                    <option value="size_desc" className="dark:bg-neutral-900">Ukuran Terbesar</option>
                  </select>
                </div>

                <button
                  type="button"
                  onClick={() => setFilterBarOpen((v) => !v)}
                  className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-2.5 sm:px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    filterBarOpen || activeFilterCount > 0
                      ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300'
                      : 'border-stone-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 text-stone-700 dark:text-stone-200 hover:border-indigo-300'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                  <span>Filter</span>
                  {activeFilterCount > 0 && (
                    <span className="rounded bg-indigo-600 px-1 text-[10px] font-bold text-white">
                      {activeFilterCount}
                    </span>
                  )}
                </button>
              </>
            )}

            {/* Quick Auto Mode Slideshow */}
            {!isAlbumDirectoryRoot && photos.length > 1 && (
              <button
                type="button"
                title="Putar Slideshow Otomatis (Auto Mode)"
                onClick={() => {
                  setLightboxAutoplay(true);
                  setLightboxIndex(0);
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 sm:px-3 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors whitespace-nowrap shrink-0"
              >
                <Play className="w-3.5 h-3.5 shrink-0 fill-current" />
                <span>Auto Slideshow</span>
              </button>
            )}

            {/* Desktop Multi-select toggle */}
            {canContribute && !isAlbumDirectoryRoot && photos.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  if (selectionMode) {
                    setSelectionMode(false);
                    setSelectedIds(new Set());
                  } else {
                    setSelectionMode(true);
                  }
                }}
                className={`hidden sm:inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  selectionMode
                    ? 'border-indigo-500 bg-indigo-600 text-white'
                    : 'border-stone-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 text-stone-700 dark:text-stone-200 hover:border-indigo-300'
                }`}
              >
                <CheckSquare className="w-3.5 h-3.5 shrink-0" />
                <span>{selectionMode ? 'Selesai' : 'Pilih'}</span>
              </button>
            )}

            {/* View Mode Toggle: Standard / Compact / Timeline */}
            {!isAlbumDirectoryRoot && (
              <div className="inline-flex h-8 sm:h-9 items-center rounded-xl border border-stone-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-0.5 ml-auto sm:ml-0 shrink-0">
                <button
                  type="button"
                  title="Grid Standar"
                  onClick={() => setViewMode('standard')}
                  className={`inline-flex h-7 items-center gap-1 rounded-lg px-2 text-xs font-medium transition-colors ${
                    viewMode === 'standard'
                      ? 'bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900'
                      : 'text-stone-500 hover:text-stone-900 dark:hover:text-stone-100'
                  }`}
                >
                  <Grid2X2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title="Grid Padat"
                  onClick={() => setViewMode('compact')}
                  className={`inline-flex h-7 items-center gap-1 rounded-lg px-2 text-xs font-medium transition-colors ${
                    viewMode === 'compact'
                      ? 'bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900'
                      : 'text-stone-500 hover:text-stone-900 dark:hover:text-stone-100'
                  }`}
                >
                  <Grid3X3 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title="Tampilan Linimasa (Bulan & Tahun)"
                  onClick={() => setViewMode('timeline')}
                  className={`inline-flex h-7 items-center gap-1 rounded-lg px-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    viewMode === 'timeline'
                      ? 'bg-indigo-600 text-white'
                      : 'text-stone-500 hover:text-stone-900 dark:hover:text-stone-100'
                  }`}
                >
                  <Calendar className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Linimasa</span>
                </button>
              </div>
            )}

            {!sharedView && canContribute && (
              <>
                <button
                  type="button"
                  onClick={() => requireContributorThen(() => setCreateAlbumOpen(true))}
                  className="hidden sm:inline-flex h-9 items-center gap-1.5 rounded-xl border border-stone-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-3 text-xs font-medium text-stone-700 dark:text-stone-200 hover:border-indigo-300 transition-colors whitespace-nowrap shrink-0"
                >
                  <FolderPlus className="w-3.5 h-3.5 shrink-0" />
                  <span>Album</span>
                </button>
                <button
                  type="button"
                  onClick={() => requireContributorThen(() => setUploadOpen(true))}
                  className="hidden sm:inline-flex h-9 items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 px-3.5 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
                >
                  <Upload className="w-3.5 h-3.5 shrink-0" />
                  <span>Unggah</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Collapsible Filter Row */}
        {filterBarOpen && !sharedView && !isAlbumDirectoryRoot && (
          <div className="mb-4 flex flex-wrap items-center gap-2.5 rounded-2xl border border-stone-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-3.5 py-2.5 text-xs">
            <div className="flex items-center gap-1.5">
              <span className="text-stone-500 dark:text-neutral-400 font-medium">Media:</span>
              <select
                value={mediaFilter}
                onChange={(e) => setMediaFilter(e.target.value as MediaTypeFilter)}
                className="rounded-lg border border-stone-200 dark:border-neutral-700 bg-stone-50 dark:bg-neutral-950 px-2 py-1 text-xs"
              >
                <option value="all">Semua</option>
                <option value="image">Foto Saja</option>
                <option value="video">Video Saja</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-stone-500 dark:text-neutral-400 font-medium">Drive:</span>
              <select
                value={syncFilter}
                onChange={(e) => setSyncFilter(e.target.value as SyncStatusFilter)}
                className="rounded-lg border border-stone-200 dark:border-neutral-700 bg-stone-50 dark:bg-neutral-950 px-2 py-1 text-xs"
              >
                <option value="all">Semua</option>
                <option value="synced">Sudah di Drive</option>
                <option value="unsynced">Belum di Drive</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-stone-500 dark:text-neutral-400 font-medium">Tanggal:</span>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="rounded-lg border border-stone-200 dark:border-neutral-700 bg-stone-50 dark:bg-neutral-950 px-2 py-1 text-xs"
              />
              <span className="text-stone-400">–</span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="rounded-lg border border-stone-200 dark:border-neutral-700 bg-stone-50 dark:bg-neutral-950 px-2 py-1 text-xs"
              />
            </div>

            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  setMediaFilter('all');
                  setSyncFilter('all');
                  setDateFrom('');
                  setDateTo('');
                }}
                className="ml-auto font-semibold text-rose-600 dark:text-rose-400 hover:underline"
              >
                Reset Filter
              </button>
            )}
          </div>
        )}

        {/* Loading indicator */}
        {loading ? (
          <div className="flex items-center justify-center py-20 text-stone-400">
            <Loader2 className="w-6 h-6 animate-spin" />
          </div>
        ) : (
          <>
            {isAlbumDirectoryRoot ? (
              displayedAlbums.length > 0 ? (
                <AlbumGrid
                  albums={displayedAlbums}
                  isAdmin={isAdmin}
                  heading={`Semua Album (${displayedAlbums.length})`}
                  onOpenAlbum={handleOpenAlbum}
                  onEditAlbum={(album) => requireAdminThen(() => setEditingAlbum(album))}
                  onDeleteAlbum={handleDeleteAlbum}
                />
              ) : (
                <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-stone-300 dark:border-neutral-800 py-12 px-4 text-center">
                  <p className="text-sm font-medium text-stone-700 dark:text-neutral-300">
                    {searchQuery.trim() ? 'Tidak ada album yang cocok dengan pencarian.' : 'Belum ada album.'}
                  </p>
                  <p className="mt-1 text-xs text-stone-500 dark:text-neutral-400">
                    Buat album baru untuk mengelompokkan foto dan video Anda.
                  </p>
                  {canContribute && (
                    <button
                      type="button"
                      onClick={() => requireContributorThen(() => setCreateAlbumOpen(true))}
                      className="mt-4 inline-flex h-10 items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 px-4 text-xs font-semibold text-white transition-colors"
                    >
                      <FolderPlus className="w-4 h-4" />
                      <span>Buat Album Baru</span>
                    </button>
                  )}
                </div>
              )
            ) : (
              <>
                {!sharedView && activeSection === 'albums' && albums.length > 0 && (
                  <AlbumGrid
                    albums={albums}
                    isAdmin={isAdmin}
                    heading={`Sub-Album (${albums.length})`}
                    onOpenAlbum={handleOpenAlbum}
                    onEditAlbum={(album) => requireAdminThen(() => setEditingAlbum(album))}
                    onDeleteAlbum={handleDeleteAlbum}
                  />
                )}

                <PhotoGrid
                  photos={photos}
                  viewMode={viewMode}
                  selectionMode={selectionMode}
                  selectedIds={selectedIds}
                  canEditPhotos={canEditPhotos}
                  canSelect={canContribute}
                  onOpenPhoto={(photo) => {
                    const idx = photos.findIndex((p) => p.id === photo.id);
                    setLightboxAutoplay(false);
                    setLightboxIndex(idx >= 0 ? idx : 0);
                  }}
                  onEditPhoto={(photo) => {
                    if (!canEditPhotos) {
                      showToast('Penonton hanya dapat melihat galeri dan tidak dapat mengedit foto.');
                      return;
                    }
                    setEditingPhoto(photo);
                  }}
                  onToggleFavorite={handleToggleFavorite}
                  onToggleSelect={handleToggleSelect}
                  onEnterSelectionWithPhoto={handleEnterSelectionWithPhoto}
                  onSelectGroup={handleSelectGroup}
                />

                {!sharedView && hasMorePhotos && (
                  <div className="mt-5 flex justify-center">
                    <button
                      type="button"
                      disabled={loadingMore}
                      onClick={handleLoadMore}
                      className="inline-flex h-10 items-center gap-2 rounded-xl border border-stone-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-5 text-xs font-semibold text-stone-700 dark:text-stone-200 hover:border-indigo-400 disabled:opacity-60 transition-colors"
                    >
                      {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>
                        {loadingMore
                          ? 'Memuat...'
                          : `Muat Lebih Banyak (${photos.length} dari ${totalPhotos || photos.length})`}
                      </span>
                    </button>
                  </div>
                )}
              </>
            )}
          </>
        )}

        <footer className="mt-4 sm:mt-6 border-t border-stone-200/80 dark:border-neutral-800/80 pt-3 pb-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-500 dark:text-neutral-400">
          <span>© © 2026 GALERI KAMERA</span>
          <div className="flex items-center gap-2.5">
          </div>
        </footer>
      </main>

      {/* Multi-Select Floating Batch Action Bar (Feature 1) */}
      <BatchActionBar
        selectedCount={selectedIds.size}
        totalCount={photos.length}
        allAlbums={allAlbums}
        isDownloadingZip={isDownloadingZip}
        zipProgress={zipProgress}
        canEditPhotos={canEditPhotos}
        canDownload={canDownload}
        canMove={isAdmin}
        canDelete={canDelete}
        onSelectAll={() => setSelectedIds(new Set(photos.map((p) => p.id)))}
        onClearSelection={() => {
          setSelectedIds(new Set());
          setSelectionMode(false);
        }}
        onOpenCollage={() => openCollageFromImages(selectedPhotoList)}
        onOpenFlipbook={() => openFlipbookFromImages(selectedPhotoList)}
        onDownloadZip={handleDownloadSelectedZip}
        onBatchMove={handleBatchMove}
        onBatchDelete={handleBatchDelete}
      />

      {/* Mobile Compact Bottom Navigation */}
      <MobileBottomNav
        activeSection={activeSection}
        canContribute={canContribute}
        canEditPhotos={canEditPhotos}
        onSelectGallery={() => {
          if (sharedView) handleExitSharedView();
          setActiveSection('gallery');
          setCurrentAlbumId(null);
        }}
        onSelectAlbums={() => {
          if (sharedView) handleExitSharedView();
          setActiveSection('albums');
          setCurrentAlbumId(null);
        }}
        onSelectFavorites={() => {
          if (sharedView) handleExitSharedView();
          setActiveSection('favorites');
          setCurrentAlbumId(null);
        }}
        onOpenUpload={() => requireContributorThen(() => setUploadOpen(true))}
        onOpenFlipbook={() => openFlipbookFromImages(photos)}
        onOpenCollage={() => openCollageFromImages(photos)}
      />

      {/* PWA Offline Indicator (Feature 6) */}
      <OfflineIndicator />

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-16 left-1/2 -translate-x-1/2 z-[80] rounded-xl bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 px-4 py-2 text-xs font-semibold shadow-xl"
        >
          {toast}
        </div>
      )}

      {/* Lazy-loaded Heavy Modals */}
      <Suspense fallback={null}>
        {lightboxIndex !== null && (
          <LightboxModal
            photos={photos}
            currentIndex={lightboxIndex}
            initialAutoplay={lightboxAutoplay}
            isAdmin={isAdmin && !sharedView}
            canEditPhotos={canEditPhotos && !sharedView}
            canDownload={canDownload}
            canDelete={canDelete && !sharedView}
            canModifyPhoto={canModifyPhoto}
            onClose={() => {
              setLightboxIndex(null);
              setLightboxAutoplay(false);
            }}
            onChangeIndex={setLightboxIndex}
            onToggleFavorite={handleToggleFavorite}
            onEditPhoto={(photo) => {
              if (!canEditPhotos) {
                showToast('Penonton hanya dapat melihat galeri dan tidak dapat mengedit foto.');
                return;
              }
              setEditingPhoto(photo);
            }}
            onEditMeta={(photo) =>
              canModifyPhoto(photo)
                ? setEditingPhotoMeta(photo)
                : requireAdminThen(() => setEditingPhotoMeta(photo))
            }
            onDeletePhoto={canDelete ? handleDeleteSinglePhoto : undefined}
          />
        )}

        {editingPhoto && canEditPhotos && (
          <PhotoEditorModal
            photo={editingPhoto}
            allAlbums={allAlbums}
            auth={auth}
            canSave={canContribute}
            googleAccessToken={googleAccessToken}
            driveAutoSync={driveAutoSync}
            onDriveAuthExpired={handleDriveAuthExpired}
            onRequireAdmin={() => requireAdminThen(() => {})}
            onClose={() => setEditingPhoto(null)}
            onSavedPhoto={(created, driveSynced) => {
              const matchesView =
                activeSection === 'gallery' ||
                (activeSection === 'albums' && currentAlbumId === created.albumId);
              if (matchesView && !isAlbumDirectoryRoot) {
                setPhotos((prev) => [created, ...prev]);
                setTotalPhotos((prev) => prev + 1);
              } else {
                void loadGallery({ silent: true });
              }
              showToast(
                driveSynced
                  ? 'Hasil edit disimpan ke album & Google Drive!'
                  : 'Hasil edit foto disimpan ke album!'
              );
            }}
          />
        )}

        {flipbookOpen && (
          <FlipbookModal
            isOpen={flipbookOpen}
            title={flipbookPhotos ? `Pilihan (${flipbookPhotos.length} Foto)` : currentAlbumName}
            photos={flipbookPhotos ?? imageOnlyPhotos}
            onClose={() => {
              setFlipbookOpen(false);
              setFlipbookPhotos(null);
            }}
          />
        )}

        {collageOpen && canEditPhotos && (
          <CollageStudioModal
            isOpen={collageOpen}
            photos={collagePhotos ?? imageOnlyPhotos}
            allAlbums={allAlbums}
            defaultAlbumId={currentAlbumId}
            auth={auth}
            canSave={canContribute}
            googleAccessToken={googleAccessToken}
            driveAutoSync={driveAutoSync}
            onDriveAuthExpired={handleDriveAuthExpired}
            onRequireAdmin={() => requireAdminThen(() => {})}
            onClose={() => {
              setCollageOpen(false);
              setCollagePhotos(null);
            }}
            onSavedPhoto={(created, driveSynced) => {
              const matchesView =
                activeSection === 'gallery' ||
                (activeSection === 'albums' && currentAlbumId === created.albumId);
              if (matchesView && !isAlbumDirectoryRoot) {
                setPhotos((prev) => [created, ...prev]);
                setTotalPhotos((prev) => prev + 1);
              } else {
                void loadGallery({ silent: true });
              }
              showToast(
                driveSynced ? 'Kolase disimpan ke album & Google Drive!' : 'Kolase disimpan ke album!'
              );
            }}
          />
        )}

        {shareModalOpen && (
          <ShareAlbumModal
            isOpen={shareModalOpen}
            isAdmin={isAdmin}
            isAuthenticated={Boolean(currentUser || isAdmin)}
            currentAlbumId={activeSection === 'albums' ? currentAlbumId : null}
            currentAlbumName={currentAlbumName}
            allAlbums={allAlbums}
            auth={auth}
            onClose={() => setShareModalOpen(false)}
          />
        )}

        {driveModalOpen && (
          <GoogleDriveModal
            isOpen={driveModalOpen}
            isAdmin={isAdmin}
            canOpenAdminLogin={canOpenAdminLogin}
            googleUser={googleUser}
            googleAccessToken={googleAccessToken}
            autoSyncEnabled={driveAutoSync}
            workspaceDriveStatus={workspaceDriveStatus}
            allAlbums={allAlbums}
            photos={photos}
            auth={auth}
            onRequireAdmin={() => requireAdminThen(() => {})}
            onToggleAutoSync={setDriveAutoSync}
            onGoogleSignedIn={(user, token) => {
              setGoogleUser(user);
              setGoogleAccessToken(token);
              showToast('Google Drive berhasil terhubung!');
            }}
            onGoogleSignedOut={() => {
              setGoogleUser(null);
              setGoogleAccessToken(null);
              showToast('Sesi akun Google di peramban diputuskan.');
            }}
            onDisconnectWorkspaceBridge={async () => {
              await clearWorkspaceDriveSession(auth);
              lastSyncedDriveTokenRef.current = null;
              const res = await fetchWorkspaceDriveStatus();
              setWorkspaceDriveStatus(res.driveStatus);
              setActivityRefreshKey((k) => k + 1);
              showToast('Bridge Google Drive server diputuskan.');
            }}
            onAuthTokenExpired={handleDriveAuthExpired}
            onSyncPendingWorkspace={handleSyncPendingWorkspace}
            onSyncTwoWay={handleSyncTwoWayWorkspace}
            onSyncComplete={loadGallery}
            onClose={() => setDriveModalOpen(false)}
          />
        )}

        {activityLogOpen && (
          <ActivityLogModal
            isOpen={activityLogOpen}
            auth={auth}
            refreshKey={activityRefreshKey}
            onClose={() => setActivityLogOpen(false)}
          />
        )}
      </Suspense>

      {/* Explicit Confirmation Modal for Delete / Move (including Google Drive sync) */}
      {(() => {
        if (!confirmDialog) return null;
        if (confirmDialog.kind === 'delete-photo') {
          const hasDrive = Boolean(confirmDialog.photo.driveFileId);
          return (
            <ConfirmActionModal
              isOpen
              danger
              title="Pindahkan ke Tempat Sampah"
              description={`Pindahkan "${confirmDialog.photo.title}" ke Tempat Sampah? Anda masih bisa memulihkannya nanti.`}
              confirmLabel="Pindahkan ke Sampah"
              driveAffectedCount={hasDrive ? 1 : 0}
              driveOptionLabel="Ikut pindahkan berkas ini ke Sampah Google Drive"
              canSyncDrive={Boolean(googleAccessToken && hasDrive)}
              driveNeedsReconnect={!googleAccessToken && hasDrive}
              onCancel={() => setConfirmDialog(null)}
              onConfirm={executeConfirmedDialog}
            />
          );
        }
        if (confirmDialog.kind === 'delete-album') {
          const hasDrive = Boolean(confirmDialog.album.driveFolderId);
          return (
            <ConfirmActionModal
              isOpen
              danger
              title="Pindahkan Album ke Sampah"
              description={
                confirmDialog.album.isPrivate
                  ? `Pindahkan album privat "${confirmDialog.album.name}" beserta seluruh foto di dalamnya ke Tempat Sampah agar privasi tetap terlindungi?`
                  : `Pindahkan album "${confirmDialog.album.name}" ke Tempat Sampah? Foto di dalamnya akan aman dipindahkan ke Galeri Utama.`
              }
              confirmLabel="Hapus Album"
              driveAffectedCount={hasDrive ? 1 : 0}
              driveOptionLabel="Ikut pindahkan folder album ini ke Sampah Google Drive"
              canSyncDrive={Boolean(googleAccessToken && hasDrive)}
              driveNeedsReconnect={!googleAccessToken && hasDrive}
              onCancel={() => setConfirmDialog(null)}
              onConfirm={executeConfirmedDialog}
            />
          );
        }
        if (confirmDialog.kind === 'batch-delete') {
          const driveCount = confirmDialog.photos.filter((p) => Boolean(p.driveFileId)).length;
          return (
            <ConfirmActionModal
              isOpen
              danger
              title={`Hapus ${confirmDialog.photos.length} Item`}
              description={`Pindahkan ${confirmDialog.photos.length} item terpilih ke Tempat Sampah? Anda bisa memulihkannya kapan saja sebelum dikosongkan.`}
              confirmLabel="Pindahkan ke Sampah"
              driveAffectedCount={driveCount}
              driveOptionLabel={`Ikut pindahkan ${driveCount} berkas ke Sampah Google Drive`}
              canSyncDrive={Boolean(googleAccessToken && driveCount > 0)}
              driveNeedsReconnect={!googleAccessToken && driveCount > 0}
              onCancel={() => setConfirmDialog(null)}
              onConfirm={executeConfirmedDialog}
            />
          );
        }
        const driveCount = confirmDialog.photos.filter((p) => Boolean(p.driveFileId)).length;
        return (
          <ConfirmActionModal
            isOpen
            title={`Pindahkan ${confirmDialog.photos.length} Foto`}
            description={`Pindahkan ${confirmDialog.photos.length} foto terpilih ke "${confirmDialog.targetAlbumName}"?`}
            confirmLabel="Pindahkan"
            driveAffectedCount={driveCount}
            driveOptionLabel={`Ikut pindahkan ${driveCount} berkas foto di Google Drive ke folder tujuan`}
            canSyncDrive={Boolean(googleAccessToken && driveCount > 0)}
            driveNeedsReconnect={!googleAccessToken && driveCount > 0}
            onCancel={() => setConfirmDialog(null)}
            onConfirm={executeConfirmedDialog}
          />
        );
      })()}

      {/* Metadata Edit, Trash & Admin Security Modals */}
      <EditAlbumModal
        album={editingAlbum}
        allAlbums={allAlbums}
        auth={auth}
        onClose={() => setEditingAlbum(null)}
        onUpdated={() => {
          loadGallery();
          showToast('Info album berhasil diperbarui.');
        }}
      />

      <EditPhotoMetaModal
        photo={editingPhotoMeta}
        allAlbums={allAlbums}
        auth={auth}
        onClose={() => setEditingPhotoMeta(null)}
        onUpdated={(updated) => {
          setPhotos((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
          loadGallery();
          showToast('Info media berhasil diperbarui.');
        }}
        onSetAlbumCover={async (targetAlbumId, photoId) => {
          await updateAlbum(targetAlbumId, { coverPhotoId: photoId }, auth);
          await loadGallery();
          showToast('Sampul album berhasil diperbarui!');
        }}
      />

      <Suspense fallback={null}>
        {trashOpen && (
          <TrashModal
            isOpen={trashOpen}
            auth={auth}
            onChanged={loadGallery}
            onClose={() => setTrashOpen(false)}
          />
        )}

        {adminSettingsOpen && (
          <AdminSettingsModal
            isOpen={adminSettingsOpen}
            auth={auth}
            googleUser={googleUser}
            onOpenTrash={() => setTrashOpen(true)}
            onOpenActivityLog={() => setActivityLogOpen(true)}
            onGalleryChanged={loadGallery}
            onMemberUploadChanged={setAllowMemberUploads}
            onPrivacyGateChanged={setRequireAuthToView}
            onPinTokenRefreshed={(token) => setAdminToken(token)}
            onClose={() => setAdminSettingsOpen(false)}
          />
        )}
      </Suspense>

      {/* Admin, Unlock, Create Album, Upload, Profile & Legal Modals */}
      <AdminLoginModal
        isOpen={adminModalOpen && canOpenAdminLogin}
        needsSetup={needsAdminSetup}
        googleUser={googleUser}
        onGoogleSignedIn={(user, token) => {
          setGoogleUser(user);
          setGoogleAccessToken(token);
        }}
        onClose={() => {
          setAdminModalOpen(false);
          setPendingAdminAction(null);
        }}
        onSuccess={(token) => {
          setAdminToken(token);
          setAdminSessionActive(true);
          setNeedsAdminSetup(false);
          showToast('Mode Admin aktif.');
          if (pendingAdminAction) {
            const fn = pendingAdminAction;
            setPendingAdminAction(null);
            window.setTimeout(fn, 50);
          }
        }}
      />

      <Suspense fallback={null}>
        {profileModalOpen && (
          <UserProfileModal
            isOpen={profileModalOpen}
            user={currentUser}
            auth={auth}
            onUserUpdated={(updated, token) => {
              setCurrentUser(updated);
              if (token) setUserToken(token);
              showToast('Profil akun diperbarui.');
            }}
            onLogout={handleLogoutUser}
            onClose={() => setProfileModalOpen(false)}
          />
        )}

        {legalModalState.open && (
          <LegalModal
            isOpen={legalModalState.open}
            initialTab={legalModalState.tab}
            onClose={() => setLegalModalState((prev) => ({ ...prev, open: false }))}
          />
        )}
      </Suspense>

      <UnlockAlbumModal
        album={unlockModalAlbum}
        onClose={() => setUnlockModalAlbum(null)}
        onUnlocked={(albumId, token) => {
          if (token) {
            setAlbumTokens((prev) => ({ ...prev, [albumId]: token }));
          }
          setActiveSection('albums');
          setCurrentAlbumId(albumId);
          showToast('Album privat berhasil dibuka.');
        }}
      />

      <CreateAlbumModal
        isOpen={createAlbumOpen}
        isAdmin={isAdmin}
        parentId={sharedView?.albumId || currentAlbumId}
        parentName={
          sharedView?.albumId
            ? sharedView.albumName || currentAlbumName
            : currentAlbumId
              ? currentAlbumName
              : null
        }
        allAlbums={allAlbums}
        auth={auth}
        googleAccessToken={googleAccessToken}
        driveAutoSync={driveAutoSync}
        workspaceDriveStatus={workspaceDriveStatus}
        onOpenGoogleDrive={() => setDriveModalOpen(true)}
        onDriveAuthExpired={handleDriveAuthExpired}
        onClose={() => setCreateAlbumOpen(false)}
        onCreated={(_album, meta) => {
          if (sharedView) {
            void openResolvedShare(sharedView.token);
          } else {
            void loadGallery();
          }
          if (meta?.driveSynced) {
            showToast('Album dibuat & folder otomatis tersimpan di Google Drive!');
          } else if (meta?.driveError) {
            showToast(`Album dibuat (Drive gagal: ${meta.driveError})`);
          } else {
            showToast('Album baru berhasil dibuat.');
          }
        }}
      />

      <UploadPhotoModal
        isOpen={uploadOpen}
        isAdmin={isAdmin}
        defaultAlbumId={sharedView?.albumId || currentAlbumId}
        initialFiles={droppedFiles}
        allAlbums={allAlbums}
        auth={auth}
        googleAccessToken={googleAccessToken}
        driveAutoSync={driveAutoSync}
        workspaceDriveStatus={workspaceDriveStatus}
        onOpenGoogleDrive={() => setDriveModalOpen(true)}
        onDriveAuthExpired={handleDriveAuthExpired}
        onClose={() => {
          setUploadOpen(false);
          setDroppedFiles([]);
        }}
        onUploaded={(list, meta) => {
          setDroppedFiles([]);
          if (sharedView) {
            void openResolvedShare(sharedView.token);
          } else {
            void loadGallery();
          }
          if (meta && meta.driveSyncedCount > 0) {
            showToast(
              `${list.length} media diunggah (${meta.driveSyncedCount} masuk ke Google Drive).`
            );
          } else if (meta?.driveError) {
            showToast(`${list.length} media diunggah (Drive gagal: ${meta.driveError})`);
          } else {
            showToast(`${list.length} media berhasil diunggah.`);
          }
        }}
      />
    </div>
  );
}

export default App;
