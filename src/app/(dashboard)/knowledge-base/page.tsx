import { incidentsEnabled } from '@/features/incidents/config';
import { getAuthContext } from '@/features/accounts/session';
import { listIncidents } from '@/features/incidents/incident-records';
import { redirect } from 'next/navigation';
import { KnowledgeBaseView } from '@/features/incidents/ui/KnowledgeBaseView';

export const dynamic = 'force-dynamic';

export default async function KnowledgeBasePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const auth = await getAuthContext();
  if (!auth) {
    redirect('/login');
  }

  if (!incidentsEnabled()) redirect('/integrations');

  const params = await searchParams;
  const search = typeof params.q === 'string' ? params.q.trim().slice(0, 200) : '';
  const category = typeof params.category === 'string' ? params.category.slice(0, 200) : '';
  const page = typeof params.page === 'string' && /^[1-9][0-9]{0,5}$/.test(params.page) ? Number(params.page) : 1;
  const result = await listIncidents(auth.org.id, page, search, category);

  return <KnowledgeBaseView key={JSON.stringify([search, category])} auth={auth} {...result}
    page={page} search={search} category={category} />;
}
