import { Module } from '@nestjs/common';
import { SchemaValidator } from './schema-validator';

@Module({ providers: [SchemaValidator], exports: [SchemaValidator] })
export class SchemaDocumentModule {}
