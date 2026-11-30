import { filledDetails } from '../details/read';
import type { Details } from '../details/types';
import type { AnswerProvenance, Publication } from '../models';
import { DOME_FIELD_PATHS, DOME_FIELDS, DOME_SECTIONS, DomeContent } from '../scoring/fields';
import { computeScore } from '../scoring/score';
import { LIMITS } from './limits';

export interface Problem {
  path: string;
  message: string;
}

export interface SubmissionInput {
  publication: Publication;
  content: DomeContent;
  details: Details;
  provenance: Record<string, AnswerProvenance>;
  changeNote: string;
  /** How many versions are already public. */
  publishedVersions: number;
}

const DOI = /^10\.\d{4,9}\/\S+$/;
const DRAFTED = new Set(['copilot', 'agent_skill']);

/** True for an answer a tool drafted and no person has accepted. */
export const needsAcceptance = (p: AnswerProvenance | undefined): boolean =>
  p !== undefined && DRAFTED.has(p.source) && !p.acceptedBy;

/** True for an answer that began as a tool draft. */
export const isDrafted = (p: AnswerProvenance | undefined): boolean =>
  p !== undefined && DRAFTED.has(p.source);

function publicationProblems({ publication, changeNote }: SubmissionInput): Problem[] {
  const problems: Problem[] = [];
  const add = (field: string, message: string): number =>
    problems.push({ path: `publication/${field}`, message });
  const year = Number(publication.year);
  if (!publication.title.trim()) add('title', 'Enter the title of the paper.');
  if (!/^\d{4}$/.test(publication.year)) add('year', 'Enter the year as four digits.');
  else if (year < 1950 || year > new Date().getUTCFullYear() + 1)
    add('year', 'Check the year of publication.');
  if (publication.doi && !DOI.test(publication.doi))
    add('doi', 'This is not a DOI. A DOI starts with 10 and has a slash, such as 10.1000/example.');
  if (!publication.doi && !publication.pmid && !changeNote.trim())
    add('doi', 'Enter a DOI or PMID. If the paper has none, say why in the change note.');
  return problems;
}

function lengthProblems({ publication, content, changeNote }: SubmissionInput): Problem[] {
  const problems: Problem[] = [];
  const check = (path: string, value: string | undefined, max: number): void => {
    if ((value?.length ?? 0) > max)
      problems.push({ path, message: `Shorten this to ${max} characters or fewer.` });
  };
  for (const field of ['title', 'authors', 'journal', 'doi', 'pmid', 'pmcid'] as const)
    check(
      `publication/${field}`,
      publication[field],
      field === 'pmcid' ? LIMITS.pmid : LIMITS[field],
    );
  for (const section of DOME_SECTIONS)
    for (const field of DOME_FIELDS[section])
      check(`${section}/${field}`, content[section]?.[field], LIMITS.answer);
  check('changeNote', changeNote, LIMITS.changeNote);
  if (publication.tags.length > LIMITS.tags || publication.tags.some((t) => t.length > LIMITS.tag))
    problems.push({
      path: 'publication/tags',
      message: `Use up to ${LIMITS.tags} tags of ${LIMITS.tag} characters.`,
    });
  return problems;
}

/**
 * The rules for sending an entry to review. They sit beside DOME schema v1.0.0, which accepts an
 * entry with no answers at all.
 */
export function submissionProblems(input: SubmissionInput): Problem[] {
  const problems = [...publicationProblems(input), ...lengthProblems(input)];
  if (computeScore(input.content).total === 0)
    problems.push({ path: 'content', message: 'Answer at least one question.' });
  if (input.publishedVersions > 0 && !input.changeNote.trim())
    problems.push({ path: 'changeNote', message: 'Say what changed in this version.' });
  for (const path of DOME_FIELD_PATHS)
    if (needsAcceptance(input.provenance[path]))
      problems.push({ path, message: 'Check this drafted answer, then accept, edit or clear it.' });
  for (const { slot } of filledDetails(input.details))
    if (needsAcceptance(input.provenance[slot.id]))
      problems.push({
        path: slot.id,
        message: 'Check this drafted detail, then accept, edit or clear it.',
      });
  return problems;
}
