import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';

// Require an explicit offset so the server's local zone never determines an instant.
export const instant = z.iso.datetime({ offset: true });

export function parseInstant(value: unknown, field: string): Date {
  if (typeof value !== 'string') throw new BadRequestException(`${field} is required`);
  if (!instant.safeParse(value).success) {
    throw new BadRequestException(`${field} must be a valid timestamp with a UTC offset`);
  }
  return new Date(value);
}
