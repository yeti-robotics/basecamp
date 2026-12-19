import 'reflect-metadata';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import type { UserSession } from '@thallesp/nestjs-better-auth';
import { errAsync, okAsync } from 'neverthrow';
import { describe, expect, it, vi } from 'vitest';
import type { MemberContextService } from '../roster/member-context.service.js';
import { AttendanceController } from './attendance.controller.js';
import type { AttendanceService } from './attendance.service.js';
import type { AttendanceOverviewService } from './attendance-overview.service.js';

const session = { user: { id: 'member-a' }, session: {} } as UserSession;

describe('AttendanceController', () => {
  it('does not query attendance when enrollment fails', async () => {
    const ensureMembership = vi.fn().mockRejectedValue(new ForbiddenException());
    const overview = vi.fn();
    const controller = new AttendanceController(
      { ensureMembership } as unknown as MemberContextService,
      {} as never,
      { overview } as unknown as AttendanceOverviewService,
    );
    await expect(controller.overview(session)).rejects.toThrow(ForbiddenException);
    expect(overview).not.toHaveBeenCalled();
  });

  it('passes the authenticated session to enrollment before querying attendance', async () => {
    const ensureMembership = vi.fn().mockResolvedValue('member-a');
    const overview = vi.fn().mockResolvedValue({ hours: { total: 2.5 } });
    const controller = new AttendanceController(
      { ensureMembership } as unknown as MemberContextService,
      {} as never,
      { overview } as unknown as AttendanceOverviewService,
    );
    const result = await controller.overview(session);
    expect(overview).toHaveBeenCalledWith('member-a');
    expect(result.hours.total).toBe(2.5);
    expect(ensureMembership).toHaveBeenCalledWith(session);
  });

  it('passes the actor into web check-in and check-out', async () => {
    const signInForWebUser = vi.fn().mockReturnValue(okAsync(undefined));
    const signOutForWebUser = vi.fn().mockReturnValue(okAsync(undefined));
    const controller = new AttendanceController(
      {} as never,
      {
        signInForWebUser,
        signOutForWebUser,
      } as unknown as AttendanceService,
      {} as never,
    );
    const request = {
      is: () => true,
    } as never;

    await expect(controller.checkIn(session, request, { code: '0042' })).resolves.toEqual({
      message: 'Signed in successfully',
    });
    await expect(controller.checkOut(session, request, { code: '0042' })).resolves.toEqual({
      message: 'Signed out successfully',
    });
    expect(signInForWebUser).toHaveBeenCalledWith('member-a', '0042');
    expect(signOutForWebUser).toHaveBeenCalledWith('member-a', '0042');
  });

  it('requires JSON submissions and keeps internal errors private', async () => {
    const signInForWebUser = vi.fn().mockReturnValue(errAsync(new Error('secret database detail')));
    const controller = new AttendanceController(
      {} as never,
      {
        signInForWebUser,
      } as unknown as AttendanceService,
      {} as never,
    );

    const nonJsonRequest = { is: () => false } as never;
    await expect(controller.checkIn(session, nonJsonRequest, { code: '0042' })).rejects.toThrow(
      UnsupportedMediaTypeException,
    );
    expect(signInForWebUser).not.toHaveBeenCalled();
    await expect(
      controller.checkIn(session, { is: () => true } as never, { code: '0042' }),
    ).rejects.toThrow('Attendance could not be updated. Try again.');
  });

  it('maps invalid codes and duplicate transitions to useful client errors', async () => {
    const signInForWebUser = vi
      .fn()
      .mockReturnValueOnce(errAsync(new Error('Invalid attendance code')))
      .mockReturnValueOnce(errAsync(new Error('User is already signed in')));
    const controller = new AttendanceController(
      {} as never,
      {
        signInForWebUser,
      } as unknown as AttendanceService,
      {} as never,
    );
    const request = { is: () => true } as never;

    await expect(controller.checkIn(session, request, { code: '9999' })).rejects.toThrow(
      BadRequestException,
    );
    await expect(controller.checkIn(session, request, { code: '0042' })).rejects.toThrow(
      ConflictException,
    );
  });
});
