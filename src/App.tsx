import { AnimatePresence, MotionConfig } from 'motion/react';
import { NexoraProvider, useNexora } from './context/NexoraContext';
import { RealtimeProvider } from './context/RealtimeContext';
import { BackgroundShaderCanvas } from './engine/BackgroundShaderCanvas';
import { useGlobalCursorConfig } from './hooks/useCursorEngine';
import { AppShell } from './components/layout/AppShell';
import { AuthModal } from './components/layout/AuthModal';
import { CinematicLoader } from './components/layout/CinematicLoader';
import { CommandPalette } from './components/layout/CommandPalette';
import { PageTransition } from './components/ui/MotionPrimitives';
import { LiquidGlassSvgDefs } from './components/ui/LiquidGlass';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { MusicProvider } from './context/MusicContext';
import { FloatingMusicPlayer } from './components/music/FloatingMusicPlayer';
import { RankUpOverlay } from './components/ranks/RankUpOverlay';
import { FloatingChatDrawer } from './components/social/FloatingChatDrawer';
import { FriendsDrawer } from './components/social/FriendsDrawer';
import { MatchFoundOverlay } from './components/play/MatchFoundOverlay';
import { HomePage } from './pages/HomePage';
import { LeaderboardsPage } from './pages/LeaderboardsPage';
import { ServerBrowserPage } from './pages/ServerBrowserPage';
import { TournamentsPage } from './pages/TournamentsPage';
import { MatchLobbyPage } from './pages/MatchLobbyPage';
import { SkinchangerPage } from './pages/SkinchangerPage';
import { ShopAndPerksPage } from './pages/ShopAndPerksPage';
import { CommunityPage } from './pages/CommunityPage';
import { ClansPage } from './pages/ClansPage';
import { FairPlayAndStaffPage } from './pages/FairPlayAndStaffPage';
import { ProfilePage } from './pages/ProfilePage';
import { SettingsPage } from './pages/SettingsPage';
import { ReservationsAndAccountPage } from './pages/ReservationsAndAccountPage';
import { AdminDashboardPage } from './pages/AdminDashboardPage';

function NexoraRouter() {
  const { route, subFilter, theme, bgSettings, glassSettings, activeRankUp, dismissRankUp } = useNexora();

  useGlobalCursorConfig(
    bgSettings.performanceMode || !bgSettings.cursorReactive || !glassSettings.cursorInteraction
  );

  const renderPage = () => {
    switch (route) {
      case 'home':
        return <HomePage />;
      case 'leaderboards':
        return <LeaderboardsPage key={`lb-${subFilter ?? 'overall'}`} initialTab={subFilter} />;
      case 'matches':
        return <LeaderboardsPage key="lb-matches" initialTab="matches" />;
      case 'play':
        return <ServerBrowserPage key={`srv-${subFilter ?? 'All'}`} initialMode={subFilter} />;
      case 'tournaments':
        return <TournamentsPage key={`tourn-${subFilter ?? 'list'}`} tournamentId={subFilter} />;
      case 'match-lobby':
        return <MatchLobbyPage key={`lobby-${subFilter ?? 'active'}`} lobbyId={subFilter} />;
      case 'skinchanger':
        return <SkinchangerPage key={`skin-${subFilter ?? 'All'}`} initialFilter={subFilter} />;
      case 'shop':
        return <ShopAndPerksPage key={`shop-${subFilter ?? 'shop'}`} mode="shop" initialTab={subFilter} />;
      case 'perks':
        return <ShopAndPerksPage key={`perks-${subFilter ?? 'perks'}`} mode="perks" initialTab={subFilter} />;
      case 'community':
      case 'social':
        return <CommunityPage key={`comm-${subFilter ?? 'ch_general'}`} initialFilter={subFilter} />;
      case 'clans':
        return <ClansPage key={`clans-${subFilter ?? 'territories'}`} initialTab={subFilter} />;
      case 'fairplay':
        return <FairPlayAndStaffPage key={`fp-${subFilter ?? 'rules'}`} mode="fairplay" initialTab={subFilter} />;
      case 'staff':
        return <FairPlayAndStaffPage key={`st-${subFilter ?? 'staff'}`} mode="staff" initialTab={subFilter} />;
      case 'reservations':
        return <ReservationsAndAccountPage mode="reservations" />;
      case 'profile':
        return <ProfilePage key={`prof-${subFilter ?? 'me'}`} targetKey={subFilter} />;
      case 'settings':
        return <SettingsPage key={`set-${subFilter ?? 'account'}`} initialSection={subFilter} />;
      case 'settings-account':
        return <SettingsPage key="set-account" initialSection="account" />;
      case 'settings-glass':
        return <SettingsPage key="set-glass" initialSection="appearance" />;
      case 'settings-themes':
        return <SettingsPage key="set-themes" initialSection="themes" />;
      case 'settings-background':
        return <SettingsPage key="set-background" initialSection="background" />;
      case 'admin':
        return <AdminDashboardPage />;
      default:
        return <HomePage />;
    }
  };

  return (
    <MotionConfig reducedMotion={glassSettings.reducedMotionOverride === 'reduce' ? 'always' : 'user'}>
      <LiquidGlassSvgDefs />
      <CinematicLoader />
      <BackgroundShaderCanvas theme={theme} settings={bgSettings} />
      <AppShell>
        <AnimatePresence mode="wait">
          <PageTransition routeKey={`${route}:${subFilter ?? 'default'}`}>
            {renderPage()}
          </PageTransition>
        </AnimatePresence>
      </AppShell>
      <AuthModal />
      <CommandPalette />
      <FloatingChatDrawer />
      <FriendsDrawer />
      <MatchFoundOverlay />
      <FloatingMusicPlayer />
      <RankUpOverlay event={activeRankUp} onClose={dismissRankUp} />
    </MotionConfig>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MotionConfig reducedMotion="user">
        <NexoraProvider>
          <RealtimeProvider>
            <MusicProvider>
              <NexoraRouter />
            </MusicProvider>
          </RealtimeProvider>
        </NexoraProvider>
      </MotionConfig>
    </ErrorBoundary>
  );
}
