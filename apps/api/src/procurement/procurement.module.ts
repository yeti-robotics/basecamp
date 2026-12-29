import { Module } from '@nestjs/common';
import { ProcurementCommands } from './procurement.commands.js';

@Module({
  providers: [ProcurementCommands],
})
export class ProcurementModule {}
