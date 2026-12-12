import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthenticatedActorId } from '../access/authenticated-actor-id.decorator.js';
import { SessionGuard } from '../access/session.guard.js';
import {
  type AttendanceRecordFilter,
  type AttendanceRecordInput,
  AttendanceRecordsService,
  type AttendanceRecordUpdate,
} from './attendance-records.service.js';

@Controller('api/attendance/records')
@UseGuards(SessionGuard)
export class AttendanceRecordsController {
  constructor(private readonly records: AttendanceRecordsService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async list(@AuthenticatedActorId() actorId: string, @Query() filter: AttendanceRecordFilter) {
    return this.records.list(actorId, filter);
  }

  // Export matching attendance records beyond the normal page limit.
  // The service verifies mentor or Team Admin permissions.
  @Get('export')
  @Header('Cache-Control', 'private, no-store')
  async exportRecords(
    @AuthenticatedActorId() actorId: string,
    @Query() filter: AttendanceRecordFilter,
  ) {
    return this.records.exportRecords(actorId, filter);
  }

  @Post()
  @Header('Cache-Control', 'private, no-store')
  async create(@AuthenticatedActorId() actorId: string, @Body() input: AttendanceRecordInput) {
    return this.records.create(actorId, input);
  }

  @Patch(':id')
  @Header('Cache-Control', 'private, no-store')
  async update(
    @AuthenticatedActorId() actorId: string,
    @Param('id', ParseIntPipe) id: number,
    @Body() input: AttendanceRecordUpdate,
  ) {
    return this.records.update(actorId, id, input);
  }

  @Get(':id/history')
  @Header('Cache-Control', 'private, no-store')
  async history(@AuthenticatedActorId() actorId: string, @Param('id', ParseIntPipe) id: number) {
    return this.records.history(actorId, id);
  }
}
