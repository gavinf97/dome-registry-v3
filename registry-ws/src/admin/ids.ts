import { Injectable, NotFoundException, PipeTransform } from '@nestjs/common';
import { SHORTID } from '../review/scope';

const pipe = (pattern: RegExp, message: string) => {
  @Injectable()
  class IdPipe implements PipeTransform<string, string> {
    transform(value: string): string {
      if (!pattern.test(value)) throw new NotFoundException(message);
      return value;
    }
  }
  return IdPipe;
};

export const ShortIdPipe = pipe(SHORTID, 'We could not find this entry.');
export const ObjectIdPipe = pipe(/^[0-9a-f]{24}$/, 'We could not find this record.');
export const JournalIdPipe = pipe(/^[A-Za-z0-9:._ -]{1,100}$/, 'We could not find this journal.');
