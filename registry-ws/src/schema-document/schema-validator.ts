import { Injectable } from '@nestjs/common';
import Ajv, { ValidateFunction } from 'ajv';
import addFormats from 'ajv-formats';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Problem } from './submission-rules';

/** From src and from dist the pinned schema is three folders up. In Docker that is /app/schema. */
export const SCHEMA_PATH = join(
  __dirname,
  '../../../schema/vendor/v1.0.0/dome-registry-schema.json',
);

/** Checks documents against the vendored DOME schema v1.0.0. */
@Injectable()
export class SchemaValidator {
  private readonly validate: ValidateFunction;

  constructor() {
    const ajv = new Ajv({ allErrors: true, allowUnionTypes: true });
    ajv.addKeyword('x-dome-schema-version');
    addFormats(ajv);
    this.validate = ajv.compile(JSON.parse(readFileSync(SCHEMA_PATH, 'utf8')) as object);
  }

  problems(document: unknown): Problem[] {
    if (this.validate(document)) return [];
    return (this.validate.errors ?? []).map((e) => ({
      path: e.instancePath.replace(/^\//, ''),
      message: `This does not follow DOME schema v1.0.0: ${e.message ?? 'not valid'}.`,
    }));
  }
}
