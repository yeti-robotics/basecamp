import {
  Body,
  Controller,
  DefaultValuePipe,
  Get,
  Header,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { ActiveAccountGuard } from '../access/active-account.guard.js';
import {
  type AttendanceRecordFilter,
  AttendanceRecordReadsService,
} from './attendance-record-reads.service.js';
import {
  type AttendanceRecordInput,
  AttendanceRecordsService,
  type AttendanceRecordUpdate,
} from './attendance-records.service.js';

@Controller('api/attendance/records')
@UseGuards(ActiveAccountGuard)
export class AttendanceRecordsController {
  constructor(
    private readonly records: AttendanceRecordsService,
    private readonly reads: AttendanceRecordReadsService,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async list(@Session() session: UserSession, @Query() filter: AttendanceRecordFilter) {
    return this.reads.list(session.user.id, filter);
  }

  // Export matching attendance records beyond the normal page limit.
  // The service verifies mentor or Team Admin permissions.
  @Get('export')
  @Header('Cache-Control', 'private, no-store')
  async exportRecords(@Session() session: UserSession, @Query() filter: AttendanceRecordFilter) {
    return this.reads.exportRecords(session.user.id, filter);
  }

  @Get('current-meeting')
  @Header('Cache-Control', 'private, no-store')
  async currentMeeting(@Session() session: UserSession) {
    return this.records.currentMeeting(session.user.id);
  }

  @Get('present')
  @Header('Cache-Control', 'private, no-store')
  async present(@Session() session: UserSession, @Query('at') at?: string) {
    return this.records.present(session.user.id, at);
  }

  @Get('mine')
  @Header('Cache-Control', 'private, no-store')
  async own(
    @Session() session: UserSession,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query('category') category?: string,
  ) {
    return this.records.own(session.user.id, page, category);
  }

  @Post()
  @Header('Cache-Control', 'private, no-store')
  async create(@Session() session: UserSession, @Body() input: AttendanceRecordInput) {
    return this.records.create(session.user.id, input);
  }

  @Patch(':id')
  @Header('Cache-Control', 'private, no-store')
  async update(
    @Session() session: UserSession,
    @Param('id', ParseIntPipe) id: number,
    @Body() input: AttendanceRecordUpdate,
  ) {
    return this.records.update(session.user.id, id, input);
  }

  @Get(':id/history')
  @Header('Cache-Control', 'private, no-store')
  async history(@Session() session: UserSession, @Param('id', ParseIntPipe) id: number) {
    return this.records.history(session.user.id, id);
  }
}
