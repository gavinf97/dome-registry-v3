import { Inject, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';
import { NOTE_MODEL, Note, REVISION_MODEL, Revision } from '../models';
import { Actor, can } from '../permissions/permissions';
import { Alerts, AuditLog, JournalDirectory, People } from '../seams';
import { NewNoteDto } from './dto';
import { EntryHead, factsOf } from './scope';

export interface Message {
  id: string;
  at: Date;
  from: { id: string; name: string; orcid?: string };
  audience: 'reviewers' | 'owner';
  text: string;
}

const LIST_LIMIT = 500;

@Injectable()
export class NotesService {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @InjectModel(NOTE_MODEL) private readonly notes: Model<Note>,
    @InjectModel(REVISION_MODEL) private readonly revisions: Model<Revision>,
    private readonly people: People,
    private readonly audit: AuditLog,
    private readonly alerts: Alerts,
    private readonly journals: JournalDirectory,
  ) {}

  /** A reviewer who owns the entry never reads what the other reviewers wrote about it. */
  async list(actor: Actor, entry: EntryHead): Promise<Message[]> {
    const owns = entry.ownerId !== null && String(entry.ownerId) === actor.accountId;
    const notes = await this.notes
      .find(
        {
          entryId: entry._id,
          ...(owns
            ? {
                $or: [{ audience: 'owner' }, { authorId: new Types.ObjectId(actor.accountId) }],
              }
            : {}),
        },
        { authorId: 1, audience: 1, text: 1, createdAt: 1 },
      )
      .sort({ createdAt: -1, _id: -1 })
      .limit(LIST_LIMIT)
      .maxTimeMS(this.config.mongo.maxTimeMs)
      .lean<Note[]>();
    return this.messages(notes.reverse());
  }

  async add(actor: Actor, entry: EntryHead, input: NewNoteDto): Promise<Message> {
    const note = await this.notes.create({
      entryId: entry._id,
      authorId: new Types.ObjectId(actor.accountId),
      audience: input.audience,
      text: input.text,
      createdAt: new Date(),
    });
    await this.audit.append({
      stream: String(entry._id),
      actor,
      actorRole: can({ ...actor, isAdmin: false }, 'entry.note', factsOf(entry))
        ? 'curator'
        : 'admin',
      action: input.audience === 'owner' ? 'message-sent' : 'note-added',
      detail: { noteId: String(note._id) },
      isPublic: false,
    });
    if (input.audience === 'owner' && entry.ownerId)
      await this.alerts.toAccount(
        entry.ownerId,
        'message',
        {
          entry: entry.shortid,
          title: await this.title(entry),
          journal: await this.journalName(entry),
        },
        `message:${String(note._id)}`,
      );
    return (await this.messages([note.toObject()]))[0]!;
  }

  private async journalName({ journalId }: EntryHead): Promise<string> {
    if (!journalId) return '';
    const names = await this.journals.names([journalId]).catch(() => new Map<string, string>());
    return names.get(journalId) ?? '';
  }

  private async title(entry: EntryHead): Promise<string> {
    const revision = await this.revisions
      .findById(entry.workingRevisionId ?? entry.publishedRevisionId, { 'publication.title': 1 })
      .maxTimeMS(this.config.mongo.maxTimeMs)
      .lean<Pick<Revision, 'publication'>>();
    return typeof revision?.publication?.title === 'string' ? revision.publication.title : '';
  }

  private async messages(notes: Note[]): Promise<Message[]> {
    const names = await this.people.publicNames(notes.map((note) => note.authorId));
    return notes.map((note) => ({
      id: String(note._id),
      at: note.createdAt,
      from: names.get(String(note.authorId)) ?? {
        id: String(note.authorId),
        name: 'A registered user',
      },
      audience: note.audience,
      text: note.text,
    }));
  }
}
