import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { ConflictException, ServiceUnavailableException } from '@nestjs/common';
import { Response } from 'express';
import { MongooseError, mongo } from 'mongoose';

const DUPLICATE_KEY = 11000;
const MAX_TIME_EXPIRED = 50;

/** Turns database faults into clear HTTP errors. The database message is never sent to a client. */
@Catch(MongooseError, mongo.MongoError)
export class MongoUnavailableFilter implements ExceptionFilter {
  private readonly logger = new Logger(MongoUnavailableFilter.name);

  catch(exception: Error & { code?: number | string }, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const error = this.toHttp(exception);
    this.logger.error(`${exception.name} (${exception.code ?? 'no code'})`);
    response.status(error.getStatus()).json(error.getResponse());
  }

  private toHttp(exception: Error & { code?: number | string }): HttpException {
    if (exception.code === DUPLICATE_KEY)
      return new ConflictException('This record already exists.');
    if (exception instanceof mongo.MongoServerError && exception.code !== MAX_TIME_EXPIRED)
      return new HttpException('The request could not be completed.', 500);
    if (exception.name === 'ValidationError' || exception.name === 'CastError')
      return new HttpException('The request could not be completed.', 400);
    return new ServiceUnavailableException('The database is not available, please try again soon.');
  }
}
