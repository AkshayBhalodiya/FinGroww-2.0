import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { LogicalOperator, ScannerCondition } from '@atp/types';

export type ScannerDefinitionDocument = HydratedDocument<ScannerDefinition>;

@Schema({ collection: 'scannerDefinitions', timestamps: true })
export class ScannerDefinition {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  userId!: Types.ObjectId;

  @Prop({ required: true, trim: true })
  name!: string;

  @Prop({ default: 'NSE_CASH' })
  universe!: string;

  @Prop({ type: String, enum: Object.values(LogicalOperator), default: LogicalOperator.AND })
  operator!: LogicalOperator;

  @Prop({ type: Array, default: [] })
  conditions!: ScannerCondition[];

  @Prop({ default: 1 })
  version!: number;
}

export const ScannerDefinitionSchema = SchemaFactory.createForClass(ScannerDefinition);
