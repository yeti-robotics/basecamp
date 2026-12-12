import { describe, expect, it, vi } from 'vitest';
import { OutreachController } from './outreach.controller.js';
import type { OpportunityInput, OutreachService } from './outreach.service.js';

describe('OutreachController', () => {
  it('passes the actor into outreach operations', () => {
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
    const actorId = 'actor';
    const input = { name: 'Demo' } as OpportunityInput;
    controller.list(actorId);
    controller.create(actorId, input);
    controller.edit(actorId, 3, input);
    controller.cancel(actorId, 3);
    controller.register(actorId, 3);
    controller.withdraw(actorId, 3);
    controller.participants(actorId, 3);
    controller.manageParticipant(actorId, 3, 'student', true);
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
  });
});
