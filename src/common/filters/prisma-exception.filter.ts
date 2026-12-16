import {
  ArgumentsHost,
  Catch,
  ConflictException,
  HttpException,
  NotFoundException,
} from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { Prisma } from '@prisma/client';

// Turns known Prisma errors into proper HTTP responses instead of a 500.
// Registered globally in AppModule (APP_FILTER), so every module gets it.
// Error codes: https://www.prisma.io/docs/orm/reference/error-reference
@Catch(Prisma.PrismaClientKnownRequestError)
export class PrismaExceptionFilter extends BaseExceptionFilter {
  catch(error: Prisma.PrismaClientKnownRequestError, host: ArgumentsHost) {
    const httpError = this.toHttpException(error);

    // Known code → send the 404/409; unknown code → Nest's default 500.
    super.catch(httpError ?? error, host);
  }

  private toHttpException(
    error: Prisma.PrismaClientKnownRequestError,
  ): HttpException | null {
    const model = (error.meta?.modelName as string | undefined) ?? 'Record';

    switch (error.code) {
      case 'P2025': // record to update/delete was not found
        return new NotFoundException(`${model} not found`);
      case 'P2002': // unique constraint failed (e.g. an email that already exists)
        return new ConflictException(
          `${model} with this ${String(error.meta?.target ?? 'value')} already exists`,
        );
      case 'P2003': // foreign key constraint failed (e.g. deleting a product used by an order)
        return new ConflictException(
          `${model} is still referenced by other records`,
        );
      default:
        return null;
    }
  }
}
