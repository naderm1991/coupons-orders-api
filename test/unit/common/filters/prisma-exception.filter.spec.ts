import { ArgumentsHost, HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaExceptionFilter } from '../../../../src/common/filters/prisma-exception.filter';

// Unit test: feed the filter a fake Prisma error and a fake HTTP response,
// then check which status code and message it sends.
describe('PrismaExceptionFilter', () => {
  const prismaError = (code: string, meta?: Record<string, unknown>) =>
    new Prisma.PrismaClientKnownRequestError('prisma error', {
      code,
      clientVersion: 'test',
      meta,
    });

  function run(error: Prisma.PrismaClientKnownRequestError) {
    const reply = jest.fn();
    // Fake HTTP adapter: BaseExceptionFilter sends the response through it.
    const httpAdapter = {
      reply,
      isHeadersSent: () => false,
      end: jest.fn(),
    };
    const filter = new PrismaExceptionFilter(httpAdapter as never);
    const host = {
      getArgByIndex: () => ({}),
      switchToHttp: () => ({ getResponse: () => ({}) }),
    } as unknown as ArgumentsHost;

    filter.catch(error, host);
    const [, body, status] = reply.mock.calls[0];
    return { status, body };
  }

  it('P2025 (record not found) → 404', () => {
    const { status, body } = run(
      prismaError('P2025', { modelName: 'Product' }),
    );
    expect(status).toBe(HttpStatus.NOT_FOUND);
    expect(body.message).toBe('Product not found');
  });

  it('P2002 (unique value already used) → 409', () => {
    const { status } = run(
      prismaError('P2002', { modelName: 'User', target: ['email'] }),
    );
    expect(status).toBe(HttpStatus.CONFLICT);
  });

  it('P2003 (foreign key still in use) → 409', () => {
    const { status } = run(prismaError('P2003', { modelName: 'Product' }));
    expect(status).toBe(HttpStatus.CONFLICT);
  });

  it('unknown Prisma codes stay a 500 (no details leaked)', () => {
    const { status, body } = run(prismaError('P1001'));
    expect(status).toBe(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(body.message).toBe('Internal server error');
  });
});
