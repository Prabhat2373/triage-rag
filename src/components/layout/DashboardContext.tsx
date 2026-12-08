'use client';

import React, { createContext, useContext, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { DEFAULT_CHAT_MODEL } from '@/features/chat/models/catalog';
import type { ChatSessionSummary } from '@/features/chat/types';
import type { AuthContext } from '@/features/accounts/session';

type ActiveChat =
  | { kind: 'draft'; version: number; sessionId: number | null }
  | { kind: 'history'; sessionId: number };

interface DashboardContextType {
  auth: AuthContext;
  chatSessions: ChatSessionSummary[];
  setChatSessions: React.Dispatch<React.SetStateAction<ChatSessionSummary[]>>;
  activeChat: ActiveChat;
  openChat: (sessionId: number | null, replace?: boolean) => void;
  saveDraftSession: (sessionId: number) => void;
  selectedModel: string;
  setSelectedModel: (model: string) => void;
  evidenceOpen: boolean;
  setEvidenceOpen: (open: boolean) => void;
  evidenceCount: number;
  setEvidenceCount: (count: number) => void;
}

function parseChatId(value: string | null) {
  if (!value || !/^[1-9]\d{0,9}$/.test(value)) return null;
  const id = Number(value);
  return id <= 2_147_483_647 ? id : null;
}

const DashboardContext = createContext<DashboardContextType | null>(null);

export function useDashboard() {
  const context = useContext(DashboardContext);
  if (!context) {
    throw new Error('useDashboard must be used within a DashboardProvider');
  }
  return context;
}

interface ProviderProps {
  auth: AuthContext;
  initialChatSessions: ChatSessionSummary[];
  children: React.ReactNode;
}

export function DashboardProvider({
  auth,
  initialChatSessions,
  children,
}: ProviderProps) {
  const [chatSessions, setChatSessions] = useState<ChatSessionSummary[]>(initialChatSessions);
  const pathname = usePathname();
  const router = useRouter();
  const params = useSearchParams();
  const sessionId = pathname === '/' ? parseChatId(params.get('chat')) : null;
  const [draft, setDraft] = useState({ version: 0, sessionId: null as number | null });
  const activeChat: ActiveChat = sessionId === null || sessionId === draft.sessionId
    ? { kind: 'draft', version: draft.version, sessionId }
    : { kind: 'history', sessionId };
  const [selectedModel, setSelectedModel] = useState<string>(DEFAULT_CHAT_MODEL);
  const [evidenceOpen, setEvidenceOpen] = useState(false);
  const [evidenceCount, setEvidenceCount] = useState(0);

  function openChat(id: number | null, replace = false) {
    const url = id === null ? '/' : `/?chat=${id}`;
    if (pathname !== '/') {
      router.push(url);
    } else if (window.location.pathname + window.location.search !== url) {
      if (replace) window.history.replaceState(null, '', url);
      else window.history.pushState(null, '', url);
    }
    if (id === null) {
      setDraft((current) => ({ version: current.version + 1, sessionId: null }));
      setSelectedModel(DEFAULT_CHAT_MODEL);
    }
    setEvidenceOpen(false);
    setEvidenceCount(0);
  }

  function saveDraftSession(id: number) {
    if (window.location.pathname !== '/' || parseChatId(new URLSearchParams(window.location.search).get('chat')) !== null) return;
    setDraft((current) => ({ ...current, sessionId: id }));
    window.history.replaceState(null, '', `/?chat=${id}`);
  }

  return (
    <DashboardContext.Provider
      value={{
        auth,
        chatSessions,
        setChatSessions,
        activeChat,
        openChat,
        saveDraftSession,
        selectedModel,
        setSelectedModel,
        evidenceOpen,
        setEvidenceOpen,
        evidenceCount,
        setEvidenceCount,
      }}
    >
      {children}
    </DashboardContext.Provider>
  );
}
