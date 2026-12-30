import { BadRequestException, ConflictException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { validateManufacturingTransition } from './manufacturing.js';

describe('manufacturing transitions', () => {
  it('accepts a valid completion with a positive quantity', () => {
    expect(() => validateManufacturingTransition('in_progress', 'complete', 2)).not.toThrow();
  });

  it('rejects skipped transitions and duplicate completion', () => {
    expect(() => validateManufacturingTransition('designing', 'complete', 2)).toThrow(
      ConflictException,
    );
    expect(() => validateManufacturingTransition('complete', 'complete', 2)).toThrow(
      ConflictException,
    );
  });

  it('rejects invalid completion quantities and quantities on other transitions', () => {
    for (const quantity of [0, -1, 1.5, Number.NaN, 2147483648]) {
      expect(() => validateManufacturingTransition('in_progress', 'complete', quantity)).toThrow(
        BadRequestException,
      );
    }
    expect(() => validateManufacturingTransition('designing', 'ready', 1)).toThrow(
      BadRequestException,
    );
  });
});
