import { BadRequestException, ConflictException } from '@nestjs/common';

export type ManufacturingStatus = 'designing' | 'ready' | 'in_progress' | 'complete';

const transitions: Record<ManufacturingStatus, readonly ManufacturingStatus[]> = {
  designing: ['ready'],
  ready: ['designing', 'in_progress'],
  in_progress: ['ready', 'complete'],
  complete: [],
};

/** Validate a manufacturing transition before writing status and inventory together. */
export function validateManufacturingTransition(
  current: ManufacturingStatus,
  next: ManufacturingStatus,
  completedQuantity?: number,
): void {
  if (!transitions[current]?.includes(next)) {
    throw new ConflictException('Invalid manufacturing status transition');
  }
  if (next === 'complete') {
    if (
      !Number.isSafeInteger(completedQuantity) ||
      completedQuantity! <= 0 ||
      completedQuantity! > 2147483647
    ) {
      throw new BadRequestException('Completed quantity must be a positive 32-bit integer');
    }
  } else if (completedQuantity !== undefined) {
    throw new BadRequestException('Completed quantity is only valid when completing a part');
  }
}
