import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { DemoChat } from '@/features/demo/DemoChat';
import { DEMO_GEMINI_MODEL } from '@/features/demo/answer-request';
import { isDemoChatEnabled, isDemoMode } from '@/features/demo/config';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Explore the demo | TriageRAG' };

export default function DemoPage() {
  if (!isDemoChatEnabled()) notFound();
  return <DemoChat modelName={DEMO_GEMINI_MODEL} showSignInLink={!isDemoMode()} />;
}
