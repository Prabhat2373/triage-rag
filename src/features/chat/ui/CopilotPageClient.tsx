'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { IncidentSuggestionState } from '../retrieval/suggestions';
import { ChatHistorySkeleton } from './ChatHistorySkeleton';
import { ChatInterface } from './ChatInterface';
import { useDashboard } from '@/components/layout/DashboardContext';
import { getSessionMessagesAction } from '@/features/chat/actions';
import { getDefaultChatModel, isChatModel, type ChatModelOption } from '../models/catalog';
import type { ChatMessage, ChatSessionSummary } from '../types';

type Props = { incidentSuggestions: IncidentSuggestionState | null; modelOptions: ChatModelOption[]; websites: { id: number; name: string }[] };
type History = { messages: ChatMessage[]; nextCursor: number | null } | { error: string };

export function CopilotPageClient(props: Props) {
  const { activeChat } = useDashboard();
  if (!props.incidentSuggestions && props.websites.length === 0) {
    return (
      <section className="m-auto max-w-md p-6 text-center">
        <h1 className="text-2xl font-semibold">Connect a website to start chatting</h1>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
          Add a public website in Integrations and wait for its first sync to finish. Once its pages are indexed, you can ask questions about them here.
        </p>
        <Link href="/integrations" className="ui-button ui-button-primary mt-5">Go to Integrations</Link>
      </section>
    );
  }

  const viewKey = activeChat.kind === 'draft' ? `draft-${activeChat.version}` : `history-${activeChat.sessionId}`;
  return <ActiveConversation key={viewKey} {...props} />;
}

function ActiveConversation({ incidentSuggestions, modelOptions, websites }: Props) {
  const {
    activeChat,
    saveDraftSession,
    selectedModel,
    setSelectedModel,
    setChatSessions,
    evidenceOpen,
    setEvidenceOpen,
    setEvidenceCount,
  } = useDashboard();

  // A draft keeps the same view when its first exchange is saved.
  const [initialSessionId] = useState(activeChat.sessionId);
  const [history, setHistory] = useState<History | null>(null);

  useEffect(() => {
    if (initialSessionId === null) return;

    let cancelled = false;
    void getSessionMessagesAction(initialSessionId).then((result) => {
      if (cancelled) return;
      if (!result.success) {
        if (result.unavailable && window.location.pathname === '/'
          && new URLSearchParams(window.location.search).get('chat') === String(initialSessionId)) {
          window.history.replaceState(null, '', '/');
          return;
        }
        throw new Error(result.error);
      }
      setChatSessions((sessions) => sessions.some(({ id }) => id === result.session.id)
        ? sessions : [...sessions, result.session]);
      setHistory({ messages: result.messages, nextCursor: result.nextCursor });
      if (isChatModel(result.session.model)) setSelectedModel(result.session.model);
    }).catch(() => {
      if (!cancelled) setHistory({ error: 'Unable to load this conversation.' });
    });
    return () => {
      cancelled = true;
    };
  }, [initialSessionId, setChatSessions, setSelectedModel]);

  function updateSession(session: ChatSessionSummary) {
    setChatSessions((sessions) => [session, ...sessions.filter(({ id }) => id !== session.id)]);
    if (activeChat.kind === 'draft' && activeChat.sessionId === null) {
      saveDraftSession(session.id);
    }
  }

  if (initialSessionId !== null && !history) return <ChatHistorySkeleton />;
  if (history && 'error' in history) {
    return <div className="p-6 text-sm" role="alert">{history.error}</div>;
  }

  return (
    <ChatInterface
      websites={websites}
      incidentSuggestions={incidentSuggestions}
      initialChatMessages={history?.messages ?? []}
      initialHistoryCursor={history?.nextCursor ?? null}
      activeSessionId={activeChat.sessionId}
      selectedModel={modelOptions.some(({ id, available }) => id === selectedModel && available) ? selectedModel : getDefaultChatModel(modelOptions)}
      modelOptions={modelOptions}
      onSelectModel={setSelectedModel}
      onSessionUpdated={updateSession}
      evidenceOpen={evidenceOpen}
      onCloseEvidence={() => setEvidenceOpen(false)}
      onOpenEvidence={() => setEvidenceOpen(true)}
      onSetEvidenceCount={setEvidenceCount}
    />
  );
}
