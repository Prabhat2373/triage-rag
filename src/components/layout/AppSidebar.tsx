'use client';

import React, { useTransition } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname, useRouter } from 'next/navigation';
import {
  Shield,
  Plus,
  Terminal,
  Database,
  Webhook,
  Activity,
  PanelLeftClose,
  Clock,
  MessageSquare,
  Trash2,
  Sun,
  Moon,
  LogOut,
} from 'lucide-react';
import { logoutAction } from '@/features/accounts/actions';
import { Modal } from '@/components/ui/Modal';
import { deleteChatSessionAction } from '@/features/chat/actions';
import type { ChatSessionSummary } from '@/features/chat/types';
import type { AuthContext } from '@/features/accounts/session';

interface Props {
  auth: AuthContext;
  chatSessions: ChatSessionSummary[];
  onLoadOlderSessions?: () => void;
  loadingSessions: boolean;
  sessionError: string;
  activeSessionId: number | null;
  onSelectSession?: (id: number) => void;
  onNewChat?: () => void;
  onSessionDeleted: (id: number) => void;
  onCloseSidebar: () => void;
  onNavigate: () => void;
  isDark: boolean;
  onToggleTheme: () => void;
  kbCount: number | null;
}

export function AppSidebar({
  auth,
  chatSessions,
  onLoadOlderSessions,
  loadingSessions,
  sessionError,
  activeSessionId,
  onSelectSession,
  onNewChat,
  onSessionDeleted,
  onCloseSidebar,
  onNavigate,
  isDark,
  onToggleTheme,
  kbCount,
}: Props) {
  const pathname = usePathname();
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [deletingId, setDeletingId] = React.useState<number | null>(null);
  const [chatToDelete, setChatToDelete] = React.useState<{ id: number; title: string } | null>(null);
  const [deleteError, setDeleteError] = React.useState('');

  const handleLogout = () => {
    startTransition(async () => {
      await logoutAction();
      router.push('/login');
      router.refresh();
    });
  };

  const handleDeleteSession = async () => {
    if (!chatToDelete || deletingId !== null) return;
    const { id } = chatToDelete;
    setDeleteError('');
    setDeletingId(id);
    try {
      const result = await deleteChatSessionAction(id);
      if (result.success) {
        setChatToDelete(null);
        onSessionDeleted(id);
      }
      else setDeleteError('Unable to delete this conversation.');
    } catch {
      setDeleteError('Unable to delete this conversation.');
    } finally {
      setDeletingId(null);
    }
  };

  const navItems = [
    { label: kbCount === null ? 'Website copilot' : 'Incident copilot', href: '/', icon: Terminal },
    ...(kbCount === null ? [] : [{ label: 'Knowledge base', href: '/knowledge-base', icon: Database, badge: kbCount }]),
    { label: 'Integrations', href: '/integrations', icon: Webhook },
    { label: 'Observability', href: '/observability', icon: Activity },
    ...(auth.isAdmin ? [{ label: 'Audit log', href: '/audit', icon: Shield }] : []),
  ];

  return (
    <aside className="w-64 sm:w-68 border-r border-slate-200 dark:border-white/10 bg-[#f9f9fd] dark:bg-[#1b1926] flex flex-col justify-between shrink-0 select-none transition-all duration-200 z-30 h-full overflow-hidden">
      {/* Top Fixed Area */}
      <div className="p-3 pb-2 shrink-0">
        {/* Brand & Collapse */}
        <div className="flex items-center justify-between mb-3 px-2 pt-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="size-9 rounded-xl bg-violet-700 flex items-center justify-center text-white font-bold shrink-0 shadow-xs">
              <Shield className="h-4 w-4" />
            </div>
            <div className="truncate">
              <div className="font-semibold text-sm tracking-tight text-slate-900 dark:text-white truncate">TriageRAG</div>
              <div className="text-xs text-slate-600 dark:text-slate-400 truncate">{auth.org.name}</div>
            </div>
          </div>
          <button
            onClick={onCloseSidebar}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-white/10 transition cursor-pointer"
            title="Collapse sidebar"
          >
            <PanelLeftClose className="h-4 w-4" />
          </button>
        </div>

        {/* New Triage Chat Button */}
        <button
          onClick={() => {
            if (onNewChat) {
              onNewChat();
            } else {
              router.push('/');
            }
          }}
          className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl bg-white dark:bg-[#272336] border border-slate-200 dark:border-white/10 text-slate-800 dark:text-slate-100 text-sm font-semibold hover:border-slate-300 dark:hover:border-white/20 transition shadow-2xs cursor-pointer mb-3"
        >
          <div className="flex items-center gap-2">
            <Plus className="h-4 w-4 text-violet-700 dark:text-violet-300" />
            <span>New chat</span>
          </div>
        </button>

        {/* Dedicated App Pages Navigation */}
        <nav aria-label="Workspace" className="space-y-1">
          <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wider px-2 py-0.5">
            Workspace
          </div>

          {navItems.map((item) => {
            const isActive = pathname === item.href;
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onNavigate}
                aria-current={isActive ? 'page' : undefined}
                className={`w-full flex items-center justify-between px-3 py-2 min-h-10 rounded-lg border text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600 dark:focus-visible:outline-violet-300 ${
                  isActive
                    ? 'border-violet-200 bg-violet-100 text-violet-950 dark:border-violet-300/25 dark:bg-violet-400/20 dark:text-violet-100'
                    : 'border-transparent text-slate-900 dark:text-slate-100 hover:bg-white dark:hover:bg-white/10 hover:text-violet-900 dark:hover:text-violet-100'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <Icon aria-hidden="true" className="size-4 shrink-0 text-violet-700 dark:text-violet-300" />
                  <span>{item.label}</span>
                </div>
                {item.badge !== undefined && (
                  <span className="text-xs tabular-nums px-1.5 py-0.5 rounded-md bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-slate-300">
                    {item.badge}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
      </div>

      {/* Middle Scrollable Section: User-Isolated Chat History */}
      <div className="flex-1 overflow-y-auto min-h-0 px-3 py-2 space-y-1 border-t border-slate-200 dark:border-white/10">
        <div className="flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider px-2 py-1">
          <div className="flex items-center gap-1.5">
            <Clock className="h-3 w-3" />
            <span>Recent chats</span>
          </div>
          <span className="text-xs px-1.5 py-0.2 rounded-full bg-slate-200 dark:bg-white/10 text-slate-500 dark:text-slate-400 font-mono">
            {chatSessions.length}
          </span>
        </div>

        {chatSessions.length === 0 ? (
          <div className="px-2 py-4 text-center text-sm text-slate-600 dark:text-slate-400">
            Your conversations will appear here.
          </div>
        ) : (
          chatSessions.map((session) => {
            const isSelected = pathname === '/' && activeSessionId === session.id;
            return (
              <div
                key={session.id}
                className={`group relative flex items-center justify-between px-2.5 py-1 rounded-lg border text-sm font-medium transition ${
                  isSelected
                    ? 'border-violet-200 bg-white text-slate-950 font-semibold shadow-2xs dark:border-violet-300/25 dark:bg-white/10 dark:text-white'
                    : 'border-transparent text-slate-900 dark:text-slate-100 hover:bg-white dark:hover:bg-white/10 hover:text-violet-900 dark:hover:text-violet-100'
                }`}
              >
                <button type="button" aria-current={isSelected ? 'true' : undefined} onClick={() => onSelectSession?.(session.id)} className="flex min-h-9 min-w-0 flex-1 items-center gap-2.5 rounded-md pr-1 text-left focus-visible:outline-2 focus-visible:outline-violet-500">
                  <MessageSquare
                    className={`h-3.5 w-3.5 shrink-0 ${
                      isSelected ? 'text-violet-700 dark:text-violet-300' : 'text-slate-600 dark:text-slate-300'
                    }`}
                  />
                  <span className="truncate">{session.title || 'Untitled chat'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDeleteError('');
                    setChatToDelete(session);
                  }}
                  disabled={deletingId === session.id}
                  className="sm:opacity-0 group-hover:opacity-100 focus-visible:opacity-100 p-2 hover:text-red-500 rounded transition text-slate-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                  title="Delete chat thread"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            );
          })
        )}
        {onLoadOlderSessions && (
          <button type="button" className="ui-button ui-button-quiet w-full"
            onClick={onLoadOlderSessions} disabled={loadingSessions}>
            {loadingSessions ? 'Loading…' : 'Load older chats'}
          </button>
        )}
        {sessionError && <p role="alert" className="px-2 text-xs text-red-600">{sessionError}</p>}
      </div>

      {/* Bottom Fixed Area: Account and profile */}
      <div className="p-3 border-t border-slate-200 dark:border-white/10 space-y-2 shrink-0">

        {/* Profile Card */}
        <div className="flex items-center justify-between p-2 rounded-xl hover:bg-slate-200/60 dark:hover:bg-white/5 transition">
          <Link
            href="/settings/profile"
            onClick={onNavigate}
            aria-label="Account settings"
            aria-current={pathname.startsWith('/settings/') ? 'location' : undefined}
            className="flex items-center gap-2.5 text-left flex-1 min-w-0 cursor-pointer"
          >
            <Image
              unoptimized
              width={32}
              height={32}
              src={auth.user.avatar}
              alt={auth.user.name}
              className="h-8 w-8 rounded-full border border-slate-300 dark:border-slate-700 object-cover shrink-0"
            />
            <div className="truncate">
              <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                {auth.user.name}
              </div>
              <div className="text-xs text-slate-600 dark:text-slate-400 capitalize">
                {auth.user.role} · Settings
              </div>
            </div>
          </Link>

          <div className="flex items-center gap-1">
            <button
              onClick={onToggleTheme}
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-white/10 transition cursor-pointer"
              title="Toggle theme"
            >
              {isDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            </button>
            <button
              onClick={handleLogout}
              className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer"
              title="Sign out"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
      {chatToDelete && (
        <Modal
          title="Delete chat?"
          description="This permanently deletes the conversation and all its messages."
          onClose={() => setChatToDelete(null)}
          busy={deletingId !== null}
          footer={
            <>
              <button type="button" className="ui-button ui-button-quiet" disabled={deletingId !== null} onClick={() => setChatToDelete(null)}>Cancel</button>
              <button type="button" className="ui-button border-transparent bg-red-700 text-white hover:bg-red-800" disabled={deletingId !== null} onClick={() => void handleDeleteSession()}>
                {deletingId !== null ? 'Deleting…' : 'Delete chat'}
              </button>
            </>
          }
        >
          <p className="break-words text-sm font-medium">{chatToDelete.title || 'Untitled chat'}</p>
          {deleteError && <p role="alert" className="mt-2 text-sm text-red-600 dark:text-red-400">{deleteError}</p>}
        </Modal>
      )}
    </aside>
  );
}
