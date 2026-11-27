import { asc, eq } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import { personalCalendarEvents } from '../db/schema.ts';
import type { PersonalCalendarEvent, PersonalEventCategory } from '../../src/types/lms.ts';

function mapPersonalEventRow(
  row: typeof personalCalendarEvents.$inferSelect
): PersonalCalendarEvent {
  return {
    id: row.id,
    ownerUserId: row.ownerUserId,
    courseId: row.courseId ?? null,
    title: row.title,
    category: row.category as PersonalEventCategory,
    eventDate: row.eventDate,
    startTime: row.startTime,
    endTime: row.endTime,
    allDay: row.allDay,
    location: row.location,
    notes: row.notes,
    completed: row.completed,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listPersonalEventsForUser(
  ownerUserId: string
): Promise<PersonalCalendarEvent[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(personalCalendarEvents)
    .where(eq(personalCalendarEvents.ownerUserId, ownerUserId))
    .orderBy(asc(personalCalendarEvents.eventDate), asc(personalCalendarEvents.startTime));
  return rows.map(mapPersonalEventRow);
}

export async function findPersonalEventById(
  eventId: string
): Promise<PersonalCalendarEvent | null> {
  const db = getDb();
  const [row] = await db
    .select()
    .from(personalCalendarEvents)
    .where(eq(personalCalendarEvents.id, eventId))
    .limit(1);
  return row ? mapPersonalEventRow(row) : null;
}

export async function createPersonalEventRecord(params: {
  ownerUserId: string;
  courseId: string | null;
  title: string;
  category: PersonalEventCategory;
  eventDate: string;
  startTime: string;
  endTime: string;
  allDay: boolean;
  location: string;
  notes: string;
  completed?: boolean;
}): Promise<PersonalCalendarEvent> {
  const db = getDb();
  const now = new Date();
  const id = `cal-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

  const [row] = await db
    .insert(personalCalendarEvents)
    .values({
      id,
      ownerUserId: params.ownerUserId,
      courseId: params.courseId,
      title: params.title,
      category: params.category,
      eventDate: params.eventDate,
      startTime: params.startTime,
      endTime: params.endTime,
      allDay: params.allDay,
      location: params.location,
      notes: params.notes,
      completed: Boolean(params.completed),
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  return mapPersonalEventRow(row);
}

export async function updatePersonalEventRecord(
  eventId: string,
  patch: {
    courseId?: string | null;
    title?: string;
    category?: PersonalEventCategory;
    eventDate?: string;
    startTime?: string;
    endTime?: string;
    allDay?: boolean;
    location?: string;
    notes?: string;
    completed?: boolean;
  }
): Promise<PersonalCalendarEvent | null> {
  const db = getDb();
  const [row] = await db
    .update(personalCalendarEvents)
    .set({
      ...(patch.courseId !== undefined ? { courseId: patch.courseId } : {}),
      ...(patch.title !== undefined ? { title: patch.title } : {}),
      ...(patch.category !== undefined ? { category: patch.category } : {}),
      ...(patch.eventDate !== undefined ? { eventDate: patch.eventDate } : {}),
      ...(patch.startTime !== undefined ? { startTime: patch.startTime } : {}),
      ...(patch.endTime !== undefined ? { endTime: patch.endTime } : {}),
      ...(patch.allDay !== undefined ? { allDay: patch.allDay } : {}),
      ...(patch.location !== undefined ? { location: patch.location } : {}),
      ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
      ...(patch.completed !== undefined ? { completed: patch.completed } : {}),
      updatedAt: new Date(),
    })
    .where(eq(personalCalendarEvents.id, eventId))
    .returning();

  return row ? mapPersonalEventRow(row) : null;
}

export async function deletePersonalEventRecord(eventId: string): Promise<boolean> {
  const db = getDb();
  const rows = await db
    .delete(personalCalendarEvents)
    .where(eq(personalCalendarEvents.id, eventId))
    .returning({ id: personalCalendarEvents.id });
  return rows.length > 0;
}
