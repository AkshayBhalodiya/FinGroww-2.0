import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { LabSignalDto, LabStrategyResultDto } from '@atp/types';

export type StrategyLabReportDocument = HydratedDocument<StrategyLabReport>;

/** One document: the latest run of the strategy lab. */
@Schema({ collection: 'strategyLabReports' })
export class StrategyLabReport {
  @Prop({ required: true, unique: true }) key!: string;
  @Prop({ required: true }) ranAt!: Date;
  @Prop({ required: true }) symbols!: number;
  @Prop({ type: Array, default: [] }) results!: LabStrategyResultDto[];
  @Prop({ type: Array, default: [] }) signals!: LabSignalDto[];
}

export const StrategyLabReportSchema = SchemaFactory.createForClass(StrategyLabReport);
