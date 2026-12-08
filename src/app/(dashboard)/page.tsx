import { incidentsEnabled } from '@/features/incidents/config';
import { isDemoMode } from '@/features/demo/config';
import { DemoChat } from '@/features/demo/DemoChat';
import { DEMO_GEMINI_MODEL } from '@/features/demo/answer-request';
import { getAuthContext } from '@/features/accounts/session';
import { getChatModelOptions } from '@/features/chat/models/registry';
import { getIncidentSuggestions } from '@/features/chat/retrieval/suggestions';
import { redirect } from 'next/navigation';
import { readyWebsiteOptions } from '@/features/integrations/websites/store';
import { CopilotPageClient } from '@/features/chat/ui/CopilotPageClient';

export const dynamic = 'force-dynamic';

export default async function CopilotPage() {
  if (isDemoMode()) return <DemoChat modelName={DEMO_GEMINI_MODEL} />;

  const auth = await getAuthContext();
  if (!auth) redirect('/login');

  const [incidentSuggestions, websites] = await Promise.all([
    incidentsEnabled() ? getIncidentSuggestions(auth.org.id) : null,
    readyWebsiteOptions(auth.org.id),
  ]);
  return <CopilotPageClient websites={websites} incidentSuggestions={incidentSuggestions} modelOptions={getChatModelOptions()} />;
}
