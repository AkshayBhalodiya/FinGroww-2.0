import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Strategy, StrategySchema } from '../database/schemas/strategy.schema';
import { SignalEvaluation, SignalEvaluationSchema } from '../database/schemas/signal-evaluation.schema';
import { BreakoutStrategyService } from './breakout-strategy.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Strategy.name, schema: StrategySchema },
      { name: SignalEvaluation.name, schema: SignalEvaluationSchema },
    ]),
  ],
  providers: [BreakoutStrategyService],
  exports: [BreakoutStrategyService],
})
export class StrategyModule {}
