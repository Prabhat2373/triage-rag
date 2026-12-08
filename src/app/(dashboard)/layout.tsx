import { incidentsEnabled } from '@/features/incidents/config';
import { isDemoMode } from '@/features/demo/config';
import { getAuthContext } from '@/features/accounts/session';
import { listChatSessions } from '@/features/chat/conversation/session-list';
import { db } from '@/db';
import { tickets } from '@/db/schema';
import { count, eq } from 'drizzle-orm';
import { redirect } from 'next/navigation';
import { DashboardProvider } from '@/components/layout/DashboardContext';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { Analytics } from '@vercel/analytics/next';
export const dynamic = 'force-dynamic';

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  if (isDemoMode()) return children;

  const auth = await getAuthContext();
  if (!auth) {
    redirect('/login');
  }

  const [chatHistory, incidentCount] = await Promise.all([
    listChatSessions(auth),
    incidentsEnabled()
      ? db.select({ total: count() }).from(tickets).where(eq(tickets.orgId, auth.org.id)).then(([row]) => row.total)
      : null,
  ]);

  return (
    <DashboardProvider
      auth={auth}
      initialChatSessions={chatHistory.sessions}
    >
<Analytics />
      <DashboardShell kbCount={incidentCount} initialSessionCursor={chatHistory.nextCursor}>
        {children}
      </DashboardShell>
    </DashboardProvider>
  );
}
