import {
  BadRequestException,
  CallHandler,
  ExecutionContext,
  HttpException,
  Injectable,
  PayloadTooLargeException,
  ServiceUnavailableException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { createWriteStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { finalize, Observable } from 'rxjs';
import { ActorRequest } from '../seams';

export const MAX_PDF_MB = 20;
/** Any number of files. Together they have to fit the disk and memory of one run. */
export const MAX_TOTAL_MB = 200;
export const MAX_BODY = MAX_TOTAL_MB * 1024 * 1024 + 1024 * 1024;
const MAX_UPLOADS = 4;
/** Where uploads wait while a run reads them. Tests point it at a folder of their own. */
export const uploads = { root: tmpdir() };

export interface StoredPdf {
  path: string;
  size: number;
}
export interface UploadRequest extends ActorRequest {
  copilotFolder?: Promise<string>;
  /** Bytes of all files so far. The declared length can be missing. */
  copilotBytes?: number;
  /** The person's own key, moved here from the headers. */
  modelKey?: string;
}

/** Takes the key out of the request, so nothing later can log it. */
export function takeModelKey(req: UploadRequest): string | undefined {
  const value = req.headers['x-model-key'];
  delete req.headers['x-model-key'];
  const raw = req.rawHeaders;
  for (let i = 0; i < raw.length; i += 2)
    if (raw[i]?.toLowerCase() === 'x-model-key') raw[i + 1] = '';
  return typeof value === 'string' ? value : undefined;
}

class NotPdf extends Error {}

/** Passes the data through and fails as soon as the start is seen not to be a PDF. */
function pdfOnly(seen: (bytes: number) => void): Transform {
  let head = Buffer.alloc(0);
  let checked = false;
  const good = (): boolean => head.includes('%PDF-');
  return new Transform({
    transform(chunk: Buffer, _encoding, done) {
      try {
        seen(chunk.length);
      } catch (err) {
        return done(err as Error);
      }
      if (!checked) {
        head = Buffer.concat([head, chunk.subarray(0, 1024 - head.length)]);
        if (head.length >= 1024) {
          if (!good()) return done(new NotPdf());
          checked = true;
        }
      }
      done(null, chunk);
    },
    flush(done) {
      if (!checked && !good()) return done(new NotPdf());
      done();
    },
  });
}

/** Writes each file to a private folder that belongs to one request. Names from the client are not used. */
export const pdfStorage = {
  _handleFile(
    req: UploadRequest,
    file: { stream: Readable },
    done: (err: unknown, info?: StoredPdf) => void,
  ): void {
    req.copilotFolder ??= mkdtemp(join(uploads.root, 'copilot-'));
    const folder = req.copilotFolder;
    const write = async (): Promise<StoredPdf> => {
      const path = join(await folder, `${process.hrtime.bigint()}.pdf`);
      let size = 0;
      await pipeline(
        file.stream,
        pdfOnly((n) => {
          size += n;
          req.copilotBytes = (req.copilotBytes ?? 0) + n;
          if (req.copilotBytes > MAX_BODY) throw new PayloadTooLargeException();
        }),
        createWriteStream(path, { flags: 'wx', mode: 0o600 }),
      );
      return { path, size };
    };
    write().then(
      (info) => done(null, info),
      (err: unknown) => {
        file.stream.resume();
        done(err);
      },
    );
  },
  _removeFile(_req: unknown, _file: unknown, done: (err: null) => void): void {
    done(null); // The whole folder is removed at the end of the request.
  },
};

export async function removeFolder(req: UploadRequest): Promise<void> {
  const folder = await req.copilotFolder?.catch(() => undefined);
  if (folder) await rm(folder, { recursive: true, force: true });
}

const Files = FilesInterceptor('pdf', undefined, {
  storage: pdfStorage,
  limits: {
    fieldNameSize: 32,
    fieldSize: 1024,
    fields: 7,
    fileSize: MAX_PDF_MB * 1024 * 1024,
    headerPairs: 10,
  },
});

/** Limits uploads for the process and for each person, and turns parser faults into plain sentences. */
@Injectable()
export class PdfUploadInterceptor extends Files {
  private readonly active = new Map<string, number>();

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    const req = context.switchToHttp().getRequest<UploadRequest>();
    if (Number(req.headers['content-length'] ?? 0) > MAX_BODY)
      throw new PayloadTooLargeException('The files are too large.');
    if (!req.is('multipart/form-data'))
      throw new UnsupportedMediaTypeException('Send the paper as a form upload.');
    const who = req.actor?.accountId ?? '';
    if (this.active.has(who) || this.active.size >= MAX_UPLOADS)
      throw new ServiceUnavailableException('Copilot is busy, please try again in a few minutes.');
    this.active.set(who, 1);
    try {
      const result = (await super.intercept(context, next)) as Observable<unknown>;
      // Runs after the handler, and also when a field is refused before it.
      return result.pipe(finalize(() => void removeFolder(req)));
    } catch (err) {
      await removeFolder(req);
      throw plainFault(err);
    } finally {
      this.active.delete(who);
    }
  }
}

function plainFault(err: unknown): HttpException {
  const status = err instanceof HttpException ? err.getStatus() : 0;
  if (err instanceof NotPdf || (err as { cause?: unknown }).cause instanceof NotPdf)
    return new UnsupportedMediaTypeException('One of the files is not a PDF.');
  if (status === 413)
    return new PayloadTooLargeException(
      `Add PDF files of at most ${MAX_PDF_MB} MB each and ${MAX_TOTAL_MB} MB together.`,
    );
  return new BadRequestException(
    `The upload could not be read, please add PDFs of up to ${MAX_PDF_MB} MB each.`,
  );
}
