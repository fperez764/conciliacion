import { Module } from '@nestjs/common';
import { SigepController } from './sigep.controller';
import { SigepService } from './sigep.service';

@Module({
  controllers: [SigepController],
  providers: [SigepService],
})
export class SigepModule {}