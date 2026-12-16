import { BadRequestException } from '@nestjs/common';
import { ParseIdPipe } from '../../../../src/common/pipes/parse-id.pipe';

describe('ParseIdPipe', () => {
  const pipe = new ParseIdPipe();

  it.each([
    ['1', 1],
    ['42', 42],
    ['2147483647', 2147483647], // largest INTEGER
  ])('accepts %s', (input, expected) => {
    expect(pipe.transform(input)).toBe(expected);
  });

  it.each(['0', '-1', 'abc', '1.5', '1e3', '', '2147483648', '99999999999'])(
    'rejects "%s" with 400',
    (input) => {
      expect(() => pipe.transform(input)).toThrow(BadRequestException);
    },
  );
});
