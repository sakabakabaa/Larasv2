/** Who is in the course and class, and answers to student questions, as prepared by the AI helper. */
export interface PeopleStepPayload {
  kind: 'move_students' | 'add_students' | 'remove_students' | 'answer_question' | 'remind_students';
  /** Class the students go to; null = no class. */
  toId: string | null;
  toName: string | null;
  students: Array<{ id: string; name: string; nim: string; fromId: string | null; from: string | null }>;
  /** NIMs without an account. */
  unknownNims: string[];
  question?: { id: string; title: string; body: string; author: string };
  answer?: string;
  /** remind_students: the task they have not handed in. */
  task?: { id: string; title: string };
}
