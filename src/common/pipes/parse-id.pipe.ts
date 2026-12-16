import { BadRequestException, Injectable, PipeTransform } from '@nestjs/common';
import { MAX_INT32 } from '../constants';

// Like ParseIntPipe, but only accepts ids that can exist in an INTEGER id column:
// whole numbers from 1 to 2147483647. Anything else is a 400, not a database error (500).
@Injectable()
export class ParseIdPipe implements PipeTransform<string, number> {
  transform(value: string): number {
    const id = Number(value);

    if (!/^\d+$/.test(value) || id < 1 || id > MAX_INT32) {
      throw new BadRequestException(
        `id must be a whole number from 1 to ${MAX_INT32}`,
      );
    }
    return id;
  }
}
