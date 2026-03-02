import { Module } from '@nestjs/common';
import { OptimizationService } from './optimization.service';
import { ProvidersModule } from '../providers/providers.module';

@Module({
  imports: [ProvidersModule],
  providers: [OptimizationService],
  exports: [OptimizationService],
})
export class OptimizationModule {}
