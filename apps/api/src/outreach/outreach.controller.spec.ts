import type { OpportunityInput } from '@repo/contracts/outreach';
import type { UserSession } from '@thallesp/nestjs-better-auth';
import { describe, expect, it, vi } from 'vitest';
import { OutreachController } from './outreach.controller.js';
import type { OutreachService } from './outreach.service.js';

describe('OutreachController', () => {
  it('passes the actor into outreach operations', () => {
    const service = {
      list: vi.fn(),
      saveReach: vi.fn(),
      save: vi.fn(),
      cancel: vi.fn(),
      register: vi.fn(),
      withdraw: vi.fn(),
      swapCandidates: vi.fn(),
      requestSwap: vi.fn(),
      resolveSwap: vi.fn(),
      participants: vi.fn(),
      manageParticipant: vi.fn(),
      eligibleParticipants: vi.fn(),
      credit: vi.fn(),
    };
    const controller = new OutreachController(service as unknown as OutreachService);
    const session = { user: { id: 'actor' }, session: {} } as UserSession;
    const input = { name: 'Demo' } as OpportunityInput;
    const credit = {
      checkedInAt: '2026-11-10T21:30:00.000Z',
      checkedOutAt: '2026-11-10T23:00:00.000Z',
      reason: 'Verified attendance',
    };
    controller.list(session);
    const reach = { previous: null, peopleReached: 37 };
    controller.reach(session, 3, reach);
    expect(service.saveReach).toHaveBeenCalledWith('actor', 3, reach);
    controller.create(session, input);
    controller.edit(session, 3, input);
    controller.cancel(session, 3);
    controller.register(session, 3);
    controller.withdraw(session, 3);
    controller.swapCandidates(session, 3);
    controller.requestSwap(session, 3, 'replacement');
    controller.resolveSwap(session, 3, 8, 'accept');
    controller.participants(session, 3);
    controller.manageParticipant(session, 3, 'student', true);
    controller.eligibleParticipants(session, 3);
    controller.approve(session, 3, 'student', credit);
    controller.correct(session, 3, 'student', credit);
    expect(service.list).toHaveBeenCalledWith('actor');
    expect(service.save.mock.calls).toEqual([
      ['actor', input],
      ['actor', input, 3],
    ]);
    for (const operation of [
      service.cancel,
      service.register,
      service.withdraw,
      service.swapCandidates,
      service.participants,
      service.eligibleParticipants,
    ]) {
      expect(operation).toHaveBeenCalledWith('actor', 3);
    }
    expect(service.requestSwap).toHaveBeenCalledWith('actor', 3, 'replacement');
    expect(service.resolveSwap).toHaveBeenCalledWith('actor', 3, 8, 'accept');
    expect(service.manageParticipant).toHaveBeenCalledWith('actor', 3, 'student', true);
    expect(service.credit.mock.calls).toEqual([
      ['actor', 3, 'student', credit, false],
      ['actor', 3, 'student', credit, true],
    ]);
  });
});
