import { lazy, Suspense, useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { MotionConfig } from 'motion/react';
import { Loader2 } from 'lucide-react';
import { AppLockGate } from './components/AppLockGate';
import { AppShell } from './components/AppShell';
import { AuthGate } from './components/AuthGate';
import { ConfirmProvider } from './components/ConfirmDialog';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastProvider } from './components/ToastProvider';
import { AuthProvider } from './context/AuthContext';
import { VaultCacheProvider } from './context/VaultCacheContext';
import {
  FRONTEND_MODE_CHANGE_EVENT,
  getSavedFrontendMode,
  type FrontendMode,
} from './lib/frontendMode';
import { VaultHomePage } from './pages/VaultHomePage';

// Lazy-load secondary routes for a lean, fast initial PWA bundle
const UploadPage = lazy(() => import('./pages/UploadPage').then((m) => ({ default: m.UploadPage })));
const MedicinesPage = lazy(() =>
  import('./pages/MedicinesPage').then((m) => ({ default: m.MedicinesPage })),
);
const DocumentDetailPage = lazy(() =>
  import('./pages/DocumentDetailPage').then((m) => ({ default: m.DocumentDetailPage })),
);
const MembersPage = lazy(() =>
  import('./pages/MembersPage').then((m) => ({ default: m.MembersPage })),
);
const MemberDetailPage = lazy(() =>
  import('./pages/MemberDetailPage').then((m) => ({ default: m.MemberDetailPage })),
);
const VisitModePage = lazy(() =>
  import('./pages/VisitModePage').then((m) => ({ default: m.VisitModePage })),
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);
const TrashPage = lazy(() =>
  import('./pages/TrashPage').then((m) => ({ default: m.TrashPage })),
);
const HelpPage = lazy(() =>
  import('./pages/HelpPage').then((m) => ({ default: m.HelpPage })),
);
const ProfilesDirectoryPage = lazy(() =>
  import('./pages/ProfilesDirectoryPage').then((m) => ({ default: m.ProfilesDirectoryPage })),
);
const ProfilePage = lazy(() =>
  import('./pages/ProfilePage').then((m) => ({ default: m.ProfilePage })),
);
const FilesExplorerPage = lazy(() =>
  import('./pages/FilesExplorerPage').then((m) => ({ default: m.FilesExplorerPage })),
);
const StatsPage = lazy(() =>
  import('./pages/StatsPage').then((m) => ({ default: m.StatsPage })),
);
const ChatHubPage = lazy(() =>
  import('./pages/ChatHubPage').then((m) => ({ default: m.ChatHubPage })),
);
const BinderHubPage = lazy(() =>
  import('./pages/BinderHubPage').then((m) => ({ default: m.BinderHubPage })),
);

function RouteFallback() {
  return (
    <div className="py-16 flex flex-col items-center gap-2 text-slate-500">
      <Loader2 className="w-6 h-6 animate-spin text-teal-700" />
      <span className="text-xs">Loading…</span>
    </div>
  );
}

export function App() {
  const [frontendMode, setFrontendMode] = useState<FrontendMode>(() => getSavedFrontendMode());

  useEffect(() => {
    const sync = () => setFrontendMode(getSavedFrontendMode());
    window.addEventListener(FRONTEND_MODE_CHANGE_EVENT, sync);
    return () => window.removeEventListener(FRONTEND_MODE_CHANGE_EVENT, sync);
  }, []);

  const homeElement =
    frontendMode === 'chat' ? (
      <ChatHubPage />
    ) : frontendMode === 'binder' ? (
      <BinderHubPage />
    ) : (
      <VaultHomePage />
    );

  return (
    <MotionConfig reducedMotion="user">
      <ErrorBoundary>
        <AuthProvider>
          <ToastProvider>
            <ConfirmProvider>
              <AuthGate>
                <AppLockGate>
                  <VaultCacheProvider>
                    <BrowserRouter>
                      <AppShell>
                        <Suspense fallback={<RouteFallback />}>
                          <Routes>
                            <Route path="/" element={homeElement} />
                            <Route path="/upload" element={<UploadPage />} />
                            <Route path="/medicines" element={<MedicinesPage />} />
                            <Route path="/documents/:id" element={<DocumentDetailPage />} />
                            <Route path="/documents/:id/edit" element={<UploadPage />} />
                            <Route path="/members" element={<MembersPage />} />
                            <Route path="/members/:id" element={<MemberDetailPage />} />
                            <Route path="/members/:id/visit" element={<VisitModePage />} />
                            <Route path="/profiles" element={<ProfilesDirectoryPage />} />
                            <Route path="/profiles/:userId" element={<ProfilePage />} />
                            <Route path="/files" element={<FilesExplorerPage />} />
                            <Route path="/stats" element={<StatsPage />} />
                            <Route path="/chat" element={<ChatHubPage />} />
                            <Route path="/binder" element={<BinderHubPage />} />
                            <Route path="/trash" element={<TrashPage />} />
                            <Route path="/help" element={<HelpPage />} />
                            <Route path="/settings" element={<SettingsPage />} />
                            <Route path="*" element={<Navigate to="/" replace />} />
                          </Routes>
                        </Suspense>
                      </AppShell>
                    </BrowserRouter>
                  </VaultCacheProvider>
                </AppLockGate>
              </AuthGate>
            </ConfirmProvider>
          </ToastProvider>
        </AuthProvider>
      </ErrorBoundary>
    </MotionConfig>
  );
}
