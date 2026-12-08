'use client';

import { getSessionMessagesAction } from '../actions';
import { useState, useRef, useEffect, useLayoutEffect } from 'react';
import { ArrowDown, ArrowUpRight, BookOpen, Database, ListChecks, Search, Telescope } from 'lucide-react';
import Link from 'next/link';
import type { ChatModelOption } from '../models/catalog';
import { isConversationalFollowUp, isGreetingOrAcknowledgment } from '../conversation/context';
import type { IncidentSuggestionState } from '../retrieval/suggestions';
import { ChatWelcome } from './ChatWelcome';
import { MessageItem, type DisplayMessage } from './MessageItem';
import { ChatInput } from './ChatInput';
import { visibleEvidence } from './visible-evidence';
import { EvidenceInspector } from './EvidenceInspector';
import { TicketDetailModal } from '@/features/incidents/ui/TicketDetailModal';
import { submitEvaluation } from '@/features/chat/actions';
import { readChatEvents } from '@/features/chat/stream-events';
import type { ChatMessage, ChatSessionSummary, KnowledgeSource } from '@/features/chat/types';
import { getIncidentByCode } from '@/features/incidents/actions';
import type { IncidentRecord } from '@/features/incidents/incident-records';

const websitePrompts = [
  { label: 'Explore the website', prompt: 'What topics does this website cover?', Icon: Telescope },
  { label: 'Find a starting point', prompt: 'Where should I start, and which pages should I read first?', Icon: ListChecks },
  { label: 'Find common answers', prompt: 'What common questions does this website answer? Include links to the relevant pages.', Icon: Search },
];

interface Props {
  websites?: { id: number; name: string }[];
  demoIncidents?: IncidentRecord[];
  chatEndpoint?: string;
  incidentSuggestions: IncidentSuggestionState | null;
  initialChatMessages: ChatMessage[];
  initialHistoryCursor?: number | null;
  activeSessionId: number | null;
  selectedModel: string;
  modelOptions: ChatModelOption[];
  onSelectModel: (model: string) => void;
  onSessionUpdated?: (session: ChatSessionSummary) => void;
  evidenceOpen: boolean;
  onCloseEvidence: () => void;
  onOpenEvidence: () => void;
  onSetEvidenceCount?: (count: number) => void;
}

export function ChatInterface({
  websites = [],
  demoIncidents,
  chatEndpoint = '/api/chat',
  incidentSuggestions,
  initialChatMessages,
  initialHistoryCursor = null,
  activeSessionId,
  selectedModel,
  modelOptions,
  onSelectModel,
  onSessionUpdated,
  evidenceOpen,
  onCloseEvidence,
  onOpenEvidence,
  onSetEvidenceCount,
}: Props) {
  const [messages, setMessages] = useState<DisplayMessage[]>(initialChatMessages);
  const [historyCursor, setHistoryCursor] = useState(initialHistoryCursor);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [input, setInput] = useState('');
  const defaultSource: KnowledgeSource = incidentSuggestions || !websites[0]
    ? 'incidents'
    : `website:${websites[0].id}`;
  const [selectedSource, setKnowledgeSource] = useState<KnowledgeSource>(() => {
    const source = initialChatMessages.findLast((message) => message.sources?.length)?.sources?.[0];
    if (source?.websiteSourceId) {
      return websites.some(({ id }) => id === source.websiteSourceId) ? `website:${source.websiteSourceId}` : defaultSource;
    }
    return defaultSource;
  });
  const sourceOptions = [
    ...(incidentSuggestions ? [{ value: 'incidents' as const, name: 'Incidents', Icon: Database }] : []),
    ...websites.map(({ id, name }) => ({ value: `website:${id}` as const, name, Icon: BookOpen })),
  ];
  const knowledgeSource = sourceOptions.some(({ value }) => value === selectedSource) ? selectedSource : defaultSource;
  const websiteName = websites.find(({ id }) => `website:${id}` === knowledgeSource)?.name;
  const [isLoading, setIsLoading] = useState(false);
  const [evidenceMessageId, setEvidenceMessageId] = useState<ChatMessage['id']>();
  const evidenceMessage = evidenceMessageId === undefined
    ? messages.findLast((message) => message.role === 'assistant')
    : messages.find((message) => message.id === evidenceMessageId);
  const retrievedSources = visibleEvidence(evidenceMessage);
  const [inspectedTicket, setInspectedTicket] = useState<IncidentRecord | null>(null);
  const transcriptRef = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  const [showJump, setShowJump] = useState(false);

  function trackScroll() {
    const transcript = transcriptRef.current;
    if (!transcript) return;
    followLatest.current = transcript.scrollHeight - transcript.scrollTop - transcript.clientHeight < 80;
    setShowJump(!followLatest.current);
  }

  function jumpToLatest() {
    const transcript = transcriptRef.current;
    if (!transcript) return;
    followLatest.current = true;
    transcript.scrollTop = transcript.scrollHeight;
    setShowJump(false);
  }

  const activeRequest = useRef<AbortController | null>(null);
  const requestNumber = useRef(0);

  async function loadEarlierMessages() {
    if (activeSessionId === null || historyCursor === null || loadingHistory) return;
    setLoadingHistory(true);
    setHistoryError('');
    try {
      const result = await getSessionMessagesAction(activeSessionId, historyCursor);
      if (!result.success || !result.messages) throw new Error('Conversation unavailable.');
      followLatest.current = false;
      const earlierMessages = result.messages;
      setMessages((current) => [...earlierMessages, ...current]);
      setHistoryCursor(result.nextCursor);
    } catch {
      setHistoryError('Unable to load earlier messages. Try again.');
    } finally {
      setLoadingHistory(false);
    }
  }

  useEffect(() => () => activeRequest.current?.abort(), []);
  useEffect(() => {
    onSetEvidenceCount?.(retrievedSources.length);
  }, [onSetEvidenceCount, retrievedSources.length]);

  useLayoutEffect(() => {
    const transcript = transcriptRef.current;
    if (transcript && followLatest.current) transcript.scrollTop = transcript.scrollHeight;
  }, [messages, isLoading]);

  const [citationError, setCitationError] = useState('');
  const citationRequest = useRef(0);

  async function handleCitationClick(ticketCode: string) {
    const requestId = ++citationRequest.current;
    setCitationError('');
    try {
      const code = ticketCode.replace(/^\[|\]$/g, '').trim();
      const incident = demoIncidents
        ? demoIncidents.find(({ ticketCode }) => ticketCode === code)
        : await getIncidentByCode(code);
      if (requestId !== citationRequest.current) return;
      if (!incident) throw new Error('Incident unavailable');
      setInspectedTicket(incident);
    } catch {
      if (requestId === citationRequest.current) setCitationError('This incident is no longer available.');
    }
  }

  const handleFeedback = async (message: ChatMessage, rating: 'helpful' | 'unhelpful', evaluationId?: number) => {
    return submitEvaluation({
      evaluationId,
      query: message.content,
      modelUsed: message.model ?? selectedModel,
      similarityScore: message.sources?.[0]?.matchKind === 'keyword' ? 'Keyword match' : message.sources?.[0] ? `${(message.sources[0].similarity * 100).toFixed(1)}%` : 'N/A',
      rating,
      latencyMs: message.retrievalLatencyMs,
    });
  };

  const handleSendMessage = async (queryText?: string, retryUserId?: string) => {
    const textToSend = queryText || input;
    if (!textToSend.trim() || activeRequest.current) return;

    const recentMessages = retryUserId ? messages.slice(0, -2) : messages;
    const previousQuestion = recentMessages.findLast((message, index) =>
      message.role === 'user' && (demoIncidents
        ? !isConversationalFollowUp(message.content) && Boolean(recentMessages[index + 1]?.sources?.length)
        : !isGreetingOrAcknowledgment(message.content) && !isConversationalFollowUp(message.content))
    )?.content.slice(0, 1800);

    const turn = ++requestNumber.current;
    const userMsgId = retryUserId ?? `pending-user-${turn}`;
    const assistantMsgId = `pending-answer-${turn}`;

    const priorMessages = retryUserId ? messages.slice(0, -1) : [
      ...messages, { id: userMsgId, role: 'user' as const, content: textToSend },
    ];
    followLatest.current = true;
    setShowJump(false);
    setMessages([...priorMessages, { id: assistantMsgId, role: 'assistant', content: '', model: selectedModel }]);
    setEvidenceMessageId(undefined);
    if (!retryUserId) setInput('');
    setIsLoading(true);

    const request = new AbortController();
    activeRequest.current = request;

    try {
      const response = await fetch(chatEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: textToSend, model: selectedModel, knowledgeSource: chatEndpoint === '/api/chat' ? knowledgeSource : undefined, sessionId: activeSessionId, hasPreviousReply: demoIncidents ? recentMessages.some((message) => message.role === 'assistant' && Boolean(message.content.trim())) : undefined, previousQuestion: activeSessionId == null ? previousQuestion : undefined }),
        signal: request.signal,
      });

      if (!response.ok || !response.body) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.error || `Chat request failed (HTTP ${response.status}).`);
      }

      let finished = false;
      for await (const event of readChatEvents(response.body)) {
        if (event.type === 'evidence') {
          setMessages((previous) => previous.map((message) => {
            if (message.id === userMsgId) return { ...message, content: event.query };
            if (message.id !== assistantMsgId) return message;
            return {
              ...message,
              sources: event.sources,
              retrievalLatencyMs: event.retrievalLatencyMs,
              redactedCount: event.redactedCount,
            };
          }));
        } else if (event.type === 'text') {
          setMessages((previous) => previous.map((message) =>
            message.id === assistantMsgId ? { ...message, content: message.content + event.text } : message
          ));
        } else if (event.type === 'error') {
          throw new Error(event.message);
        } else if (event.type === 'done') {
          finished = true;
          if (!request.signal.aborted && event.session) onSessionUpdated?.(event.session);
          break;
        }
      }

      if (!finished) throw new Error('The chat response ended early.');
    } catch (error) {
      if (request.signal.aborted) {
        if (request.signal.reason === 'user-stopped') {
          setMessages((previous) => previous.map((item) =>
            item.id === assistantMsgId ? { ...item, interruption: { kind: 'stopped' } } : item
          ));
        }
        return;
      }
      const message = error instanceof Error ? error.message : 'Could not complete the response.';
      setMessages((previous) =>
        previous.map((item) => item.id === assistantMsgId ? { ...item, interruption: { kind: 'error', message } } : item)
      );
    } finally {
      activeRequest.current = null;
      setIsLoading(false);
    }
  };

  const showWebsiteWelcome = messages.length === 0 && Boolean(websiteName);

  return (
    <div className="relative flex min-w-0 flex-1 overflow-hidden">
      <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden bg-[#f5f6fb] dark:bg-[#15141e]">
        {chatEndpoint === '/api/chat' && (
          <header className="shrink-0 border-b border-slate-200 bg-white px-4 py-3 dark:border-white/10 dark:bg-[#23202c] sm:px-6">
            <div role="group" aria-label="Knowledge source" className="mx-auto flex max-w-3xl flex-wrap items-center gap-1.5">
              <span className="mr-1 text-xs font-medium text-slate-600 dark:text-slate-300">Search in</span>
              {sourceOptions.map(({ value, name, Icon }) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={knowledgeSource === value}
                  disabled={isLoading}
                  onClick={() => setKnowledgeSource(value)}
                  className="inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-violet-500 aria-pressed:bg-slate-100 aria-pressed:text-slate-950 disabled:opacity-70 dark:text-slate-200 dark:hover:bg-white/10 dark:aria-pressed:bg-white/12 dark:aria-pressed:text-white"
                >
                  <Icon aria-hidden="true" className="size-4 shrink-0" />
                  <span className="truncate">{name}</span>
                </button>
              ))}
              {websites.length === 0 && (
                <Link href="/integrations" className="ml-auto rounded-md px-2 py-2 text-xs font-medium text-violet-700 hover:underline focus-visible:outline-2 focus-visible:outline-violet-500 dark:text-violet-300">
                  Website sources
                </Link>
              )}
            </div>
          </header>
        )}
        {showWebsiteWelcome && <div aria-hidden="true" className="min-h-0 flex-[3]" />}
        <div ref={transcriptRef} onScroll={trackScroll} aria-label="Conversation" className={`min-h-0 overflow-y-auto px-4 py-4 sm:px-6 sm:py-6 ${showWebsiteWelcome ? 'shrink' : 'flex-1'}`}>
          <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col">
            {messages.length === 0 ? (
              knowledgeSource !== 'incidents' ? (
                <section aria-labelledby="website-welcome-title" className="py-2 sm:py-4">
                  <span className="inline-grid size-11 place-items-center rounded-xl border border-slate-200 bg-white text-slate-700 dark:border-white/12 dark:bg-white/6 dark:text-slate-200">
                    <BookOpen aria-hidden="true" className="size-5" />
                  </span>
                  <h1 id="website-welcome-title" className="mt-4 break-words text-2xl font-semibold tracking-tight text-slate-950 sm:text-4xl dark:text-white">
                    Ask {websiteName}
                  </h1>
                  <p className="mt-2 max-w-xl text-sm leading-relaxed text-slate-600 sm:text-base dark:text-slate-300">
                    Ask a question about this site and follow the source links to read more.
                  </p>
                  <div className="mt-6 grid gap-2 sm:grid-cols-3">
                    {websitePrompts.map(({ label, prompt, Icon }) => (
                      <button
                        key={label}
                        type="button"
                        onClick={() => setInput(prompt)}
                        className="flex min-h-11 items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-left text-sm font-medium text-slate-800 transition-colors hover:border-slate-400 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-violet-500 dark:border-white/12 dark:bg-white/5 dark:text-slate-100 dark:hover:bg-white/10"
                      >
                        <Icon aria-hidden="true" className="size-4 shrink-0 text-slate-500 dark:text-slate-400" />
                        <span className="flex-1">{label}</span>
                        <ArrowUpRight aria-hidden="true" className="size-3.5 shrink-0 text-slate-500" />
                      </button>
                    ))}
                  </div>
                </section>
              ) : incidentSuggestions && <ChatWelcome sample={Boolean(demoIncidents)} {...incidentSuggestions} onPrompt={handleSendMessage} />
            ) : (
              <div className="space-y-8 py-3 sm:py-6">
                {historyCursor !== null && (
                  <button type="button" className="ui-button ui-button-quiet" disabled={loadingHistory || isLoading}
                    onClick={() => void loadEarlierMessages()}>
                    {loadingHistory ? 'Loading…' : 'Load earlier messages'}
                  </button>
                )}
                {historyError && <p role="alert" className="text-sm text-rose-600">{historyError}</p>}
                {messages.map((m, idx) => (
                  <MessageItem
                    key={m.id || idx}
                    message={m}
                    isLoading={isLoading}
                    isLast={idx === messages.length - 1}
                    onRetry={idx === messages.length - 1 && messages[idx - 1]?.role === 'user'
                      ? () => void handleSendMessage(messages[idx - 1].content, messages[idx - 1].id)
                      : undefined}
                    onCitationClick={handleCitationClick}
                    onOpenEvidence={() => {
                      setEvidenceMessageId(m.id);
                      onOpenEvidence();
                    }}
                    onFeedback={demoIncidents ? undefined : handleFeedback}
                  />
                ))}
              </div>
            )}
          </div>
        </div>

        {showJump && messages.length > 0 && (
          <div className="relative z-10 flex h-0 justify-center">
            <button type="button" onClick={jumpToLatest} className="absolute bottom-3 inline-flex min-h-9 items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-md hover:bg-violet-50 focus-visible:outline-2 focus-visible:outline-violet-500 dark:border-white/15 dark:bg-[#252131] dark:text-slate-100">
              <ArrowDown aria-hidden="true" className="size-4" /> Jump to latest
            </button>
          </div>
        )}
        {citationError && <p role="alert" className="px-6 text-xs text-red-600">{citationError}</p>}
        <ChatInput
          knowledgeSource={knowledgeSource}
          websiteName={websiteName}
          input={input}
          setInput={setInput}
          onSubmit={handleSendMessage}
          isLoading={isLoading}
          selectedModel={selectedModel}
          modelOptions={modelOptions}
          onSelectModel={onSelectModel}
          onStop={() => activeRequest.current?.abort('user-stopped')}
        />
        {showWebsiteWelcome && <div aria-hidden="true" className="min-h-0 flex-[4]" />}
      </div>

      <EvidenceInspector
        isOpen={evidenceOpen}
        onClose={onCloseEvidence}
        sources={retrievedSources}
        onSelectTicket={handleCitationClick}
      />

      <TicketDetailModal
        ticket={inspectedTicket}
        onClose={() => setInspectedTicket(null)}
      />
    </div>
  );
}
