import 'reflect-metadata';
import {
  BadRequestException,
  ConflictException,
  UnauthorizedException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import type { Request } from 'express';
import { errAsync, okAsync } from 'neverthrow';
import { describe, expect, it, vi } from 'vitest';
import type { MemberContextService } from '../roster/member-context.service.js';
import { AttendanceController } from './attendance.controller.js';
import type { AttendanceService } from './attendance.service.js';

describe('AttendanceController', () => {
  it('rejects unauthenticated requests before querying attendance', async () => {
    const authenticateAndEnsureMembership = vi.fn().mockRejectedValue(new UnauthorizedException());
    const overview = vi.fn();
    const controller = new AttendanceController(
      { authenticateAndEnsureMembership } as unknown as MemberContextService,
      { overview } as unknown as AttendanceService,
    );
    await expect(controller.overview({ headers: {} } as Request)).rejects.toThrow(
      UnauthorizedException,
    );
    expect(overview).not.toHaveBeenCalled();
  });

  it('uses the authenticated user even if another user ID is supplied', async () => {
    const authenticateAndEnsureMembership = vi.fn().mockResolvedValue('member-a');
    const overview = vi.fn().mockResolvedValue({ hours: { total: 2.5 } });
    const controller = new AttendanceController(
      { authenticateAndEnsureMembership } as unknown as MemberContextService,
      { overview } as unknown as AttendanceService,
    );
    const result = await controller.overview({
      headers: { cookie: 'session=test' },
      query: { userId: 'member-b' },
    } as unknown as Request);
    expect(overview).toHaveBeenCalledWith('member-a');
    expect(result.hours.total).toBe(2.5);
    expect(authenticateAndEnsureMembership).toHaveBeenCalledWith({ cookie: 'session=test' });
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
    );
    const request = {
      is: () => true,
    } as never;

    await expect(controller.checkIn('member-a', request, { code: '0042' })).resolves.toEqual({
      message: 'Signed in successfully',
    });
    await expect(controller.checkOut('member-a', request, { code: '0042' })).resolves.toEqual({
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
    );

    const nonJsonRequest = { is: () => false } as never;
    await expect(controller.checkIn('member-a', nonJsonRequest, { code: '0042' })).rejects.toThrow(
      UnsupportedMediaTypeException,
    );
    expect(signInForWebUser).not.toHaveBeenCalled();
    await expect(
      controller.checkIn('member-a', { is: () => true } as never, { code: '0042' }),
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
    );
    const request = { is: () => true } as never;

    await expect(controller.checkIn('member-a', request, { code: '9999' })).rejects.toThrow(
      BadRequestException,
    );
    await expect(controller.checkIn('member-a', request, { code: '0042' })).rejects.toThrow(
      ConflictException,
    );
  });
});
