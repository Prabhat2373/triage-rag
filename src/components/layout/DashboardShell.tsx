'use client';

import React, { useState } from 'react';
import { usePathname } from 'next/navigation';
import { getOlderChatSessionsAction } from '@/features/chat/actions';
import { AppSidebar } from './AppSidebar';
import { AppHeader } from './AppHeader';
import { IngestIncidentModal } from '@/features/incidents/ui/IngestIncidentModal';
import { useTheme } from '@/hooks/useTheme';
import { useDashboard } from './DashboardContext';
import { isChatModel } from '@/features/chat/models/catalog';

const pageTitles: Record<string, string> = {
  '/': 'Incident copilot',
  '/knowledge-base': 'Knowledge base',
  '/integrations': 'Integrations',
  '/observability': 'Observability',
  '/audit': 'Audit log',
};

interface Props {
  kbCount: number | null;
  initialSessionCursor: { id: number; updatedAt: string } | null;
  children: React.ReactNode;
}

export function DashboardShell({ kbCount, initialSessionCursor, children }: Props) {
  const [sessionCursor, setSessionCursor] = useState(initialSessionCursor);
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [sessionError, setSessionError] = useState('');
  const pathname = usePathname();
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [ingestModalOpen, setIngestModalOpen] = useState(false);
  const { isDark, toggleTheme } = useTheme();

  const {
    auth,
    chatSessions,
    setChatSessions,
    activeChat,
    openChat,
    setSelectedModel,
    evidenceOpen,
    setEvidenceOpen,
    evidenceCount,
  } = useDashboard();

  async function loadOlderSessions() {
    if (!sessionCursor || loadingSessions) return;
    setLoadingSessions(true);
    setSessionError('');
    try {
      const { sessions, nextCursor } = await getOlderChatSessionsAction(sessionCursor);
      setChatSessions((current) => {
        const loadedIds = new Set(current.map(({ id }) => id));
        return [...current, ...sessions.filter(({ id }) => !loadedIds.has(id))];
      });
      setSessionCursor(nextCursor);
    } catch {
      setSessionError('Unable to load older chats. Try again.');
    } finally {
      setLoadingSessions(false);
    }
  }

  const activeSessionId = activeChat.sessionId;
  const activeSessionTitle = chatSessions.find(({ id }) => id === activeSessionId)?.title;
  const handleNewChat = () => {
    setMobileSidebarOpen(false);
    openChat(null);
  };

  const handleSelectSession = (id: number) => {
    setMobileSidebarOpen(false);
    if (id !== activeSessionId) openChat(id);
    const found = chatSessions.find((s) => s.id === id);
    if (found) {
      if (isChatModel(found.model)) setSelectedModel(found.model);
    }
  };

  return (
    <div className="flex h-dvh w-full bg-[#f8f7fc] dark:bg-[#181620] text-slate-800 dark:text-slate-100 font-sans overflow-hidden transition-colors duration-200">
      <a href="#workspace-content" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:text-slate-950">Skip to workspace content</a>
      {mobileSidebarOpen && (
        <button type="button" aria-label="Close workspace navigation" onClick={() => setMobileSidebarOpen(false)} className="fixed inset-0 z-30 bg-slate-950/45 lg:hidden" />
      )}
      <div className={`h-full shrink-0 ${sidebarOpen ? 'lg:block' : 'lg:hidden'} ${mobileSidebarOpen ? 'fixed inset-y-0 left-0 z-40 shadow-xl lg:static lg:shadow-none' : 'hidden'}`}>
        <AppSidebar
          auth={auth}
          chatSessions={chatSessions}
          onLoadOlderSessions={sessionCursor ? loadOlderSessions : undefined}
          loadingSessions={loadingSessions}
          sessionError={sessionError}
          activeSessionId={activeSessionId}
          onSelectSession={handleSelectSession}
          onNewChat={handleNewChat}
          onSessionDeleted={(id) => {
            setChatSessions((sessions) => sessions.filter((session) => session.id !== id));
            if (activeSessionId === id) openChat(null, true);
          }}
          onCloseSidebar={() => {
            if (mobileSidebarOpen) setMobileSidebarOpen(false);
            else setSidebarOpen(false);
          }}
          onNavigate={() => setMobileSidebarOpen(false)}
          isDark={isDark}
          onToggleTheme={toggleTheme}
          kbCount={kbCount}
        />
      </div>

      <div className="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden">
        <AppHeader
          sidebarOpen={sidebarOpen}
          onOpenSidebar={() => setSidebarOpen(true)}
          mobileSidebarOpen={mobileSidebarOpen}
          onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
          title={pathname === '/' && kbCount === null ? 'Website copilot' : pageTitles[pathname] ?? 'Account settings'}
          subtitle={pathname === '/' && activeSessionTitle ? activeSessionTitle : auth.org.name}
          incidentCount={kbCount}
          onOpenIngest={() => setIngestModalOpen(true)}
          evidenceCount={evidenceCount}
          onToggleEvidence={pathname === '/' ? () => setEvidenceOpen(!evidenceOpen) : undefined}
          evidenceOpen={evidenceOpen}
        />

        <main id="workspace-content" tabIndex={-1} className="flex-1 flex overflow-hidden relative">
          {children}
        </main>
      </div>

      {kbCount !== null && <IngestIncidentModal
        isOpen={ingestModalOpen}
        onClose={() => setIngestModalOpen(false)}
        orgName={auth.org.name}
      />}
    </div>
  );
}
