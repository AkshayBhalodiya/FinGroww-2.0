import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type BrokerConnectionDocument = HydratedDocument<BrokerConnection>;

@Schema({ collection: 'brokerConnections', timestamps: true })
export class BrokerConnection {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  userId!: Types.ObjectId;

  @Prop({ required: true, uppercase: true })
  broker!: string;

  @Prop({ default: 'CONNECTED', enum: ['CONNECTED', 'DISCONNECTED', 'REVOKED'] })
  status!: 'CONNECTED' | 'DISCONNECTED' | 'REVOKED';

  @Prop({ type: [String], default: ['READ_HOLDINGS', 'READ_POSITIONS'] })
  scopes!: string[];

  @Prop({ required: true })
  consentAcceptedAt!: Date;

  @Prop()
  encryptedTokenRef?: string;

  @Prop()
  lastSyncedAt?: Date;
}

export const BrokerConnectionSchema = SchemaFactory.createForClass(BrokerConnection);
