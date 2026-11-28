import type { ActivityElement } from '../types/lms';

export function liveAnswerIssue(elements: ActivityElement[], answers: Record<string, unknown>): 'incomplete' | 'too_long' | null {
  const tooLong = (value: unknown): boolean => typeof value === 'string' ? value.length > 20000 : Array.isArray(value) ? value.some(tooLong) : Boolean(value && typeof value === 'object' && Object.values(value).some(tooLong));
  for (const element of elements) if (tooLong(answers[element.id])) return 'too_long';
  const required = elements.filter((element) => !['text', 'link_file', 'image', 'audio', 'video', 'explainer'].includes(element.type));
  for (const element of required) {
    const answer = answers[element.id];
    if (element.type === 'mcq') { if (typeof answer !== 'number' || !Number.isInteger(answer) || answer < 0 || answer >= (element.options?.length ?? 0)) return 'incomplete'; }
    else if (element.type === 'pair_match') { const map = answer as Record<string, unknown> | null; if (!map || typeof map !== 'object' || !element.pairs?.every((pair) => typeof map[pair.left] === 'string' && map[pair.left] !== '')) return 'incomplete'; }
    else if (element.type === 'sort_list') { if (!Array.isArray(answer) || answer.length !== (element.sortItems?.length ?? 0) || answer.some((item) => !item)) return 'incomplete'; }
    else if (element.type === 'gap_fill') { const blankCount = element.gapAnswers?.length ?? Math.max(0, (element.gapTemplate ?? '').split('___').length - 1); if (!Array.isArray(answer) || blankCount === 0 || Array.from({ length: blankCount }).some((_, index) => typeof answer[index] !== 'string' || !Boolean((answer[index] as string).trim()))) return 'incomplete'; }
    else if (element.type === 'read_confirm') { if (answer !== true) return 'incomplete'; }
    else if (typeof answer === 'string' ? !answer.trim() : Array.isArray(answer) ? answer.length === 0 || answer.some((item) => item === '' || item == null) : answer === undefined || answer === null) return 'incomplete';
  }
  return null;
}
