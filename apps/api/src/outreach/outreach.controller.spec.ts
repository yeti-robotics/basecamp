import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedRequest } from '../access/session.guard.js';
import { OutreachController } from './outreach.controller.js';
import type { OpportunityInput, OutreachService } from './outreach.service.js';

describe('OutreachController', () => {
  it('derives the actor from the session for every operation', () => {
    const service = {
      list: vi.fn(),
      save: vi.fn(),
      cancel: vi.fn(),
      register: vi.fn(),
      withdraw: vi.fn(),
      participants: vi.fn(),
      manageParticipant: vi.fn(),
    };
    const controller = new OutreachController(service as unknown as OutreachService);
    const request = { authUserId: 'actor' } as AuthenticatedRequest;
    const input = { name: 'Demo' } as OpportunityInput;
    controller.list(request);
    controller.create(request, input);
    controller.edit(request, 3, input);
    controller.cancel(request, 3);
    controller.register(request, 3);
    controller.withdraw(request, 3);
    controller.participants(request, 3);
    controller.manageParticipant(request, 3, 'student', true);
    expect(service.list).toHaveBeenCalledWith('actor');
    expect(service.save.mock.calls).toEqual([
      ['actor', input],
      ['actor', input, 3],
    ]);
    for (const operation of [
      service.cancel,
      service.register,
      service.withdraw,
      service.participants,
    ]) {
      expect(operation).toHaveBeenCalledWith('actor', 3);
    }
    expect(service.manageParticipant).toHaveBeenCalledWith('actor', 3, 'student', true);
    expect(() => controller.list({} as AuthenticatedRequest)).toThrow('Unauthorized');
  });
});
