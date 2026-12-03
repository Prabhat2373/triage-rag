import { and, asc, desc, eq, ilike, or } from 'drizzle-orm';
import { db } from '@/db';
import { tickets } from '@/db/schema';
import { sanitizeText } from '@/features/privacy/redact';

const displayFields = {
  id: tickets.id,
  ticketCode: tickets.ticketCode,
  title: tickets.title,
  category: tickets.category,
  symptom: tickets.symptom,
  resolution: tickets.resolution,
  sourceUrl: tickets.sourceUrl,
  createdAt: tickets.createdAt,
};

export type IncidentRecord = Pick<typeof tickets.$inferSelect, keyof typeof displayFields>;

function redactIncident(record: IncidentRecord): IncidentRecord {
  return {
    ...record,
    ticketCode: sanitizeText(record.ticketCode).sanitized,
    title: sanitizeText(record.title).sanitized,
    category: sanitizeText(record.category).sanitized,
    symptom: sanitizeText(record.symptom).sanitized,
    resolution: sanitizeText(record.resolution).sanitized,
  };
}

export async function listIncidents(orgId: number, page: number, search: string, category: string) {
  const scope = eq(tickets.orgId, orgId);
  const pattern = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
  const pageSize = 30;
  const [records, categories] = await Promise.all([
    db.select(displayFields).from(tickets)
      .where(and(scope, category ? eq(tickets.category, category) : undefined,
        search ? or(ilike(tickets.ticketCode, pattern), ilike(tickets.title, pattern), ilike(tickets.symptom, pattern)) : undefined))
      .orderBy(desc(tickets.createdAt), desc(tickets.id)).limit(pageSize + 1).offset((page - 1) * pageSize),
    db.selectDistinct({ category: tickets.category }).from(tickets)
      .where(scope).orderBy(asc(tickets.category)),
  ]);

  return {
    tickets: records.slice(0, pageSize).map(redactIncident),
    categories: categories.map(({ category }) => sanitizeText(category).sanitized),
    hasNextPage: records.length > pageSize,
  };
}

export async function findIncidentByCode(orgId: number, ticketCode: string) {
  const [record] = await db.select(displayFields).from(tickets)
    .where(and(eq(tickets.orgId, orgId), eq(tickets.ticketCode, ticketCode)))
    .orderBy(desc(tickets.createdAt)).limit(1);
  return record ? redactIncident(record) : null;
}
