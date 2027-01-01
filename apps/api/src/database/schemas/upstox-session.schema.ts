import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type UpstoxSessionDocument = HydratedDocument<UpstoxSession>;

/** The one Upstox login this server reads market data with. */
@Schema({ collection: 'upstoxSession' })
export class UpstoxSession {
  @Prop({ required: true, unique: true })
  key!: string;

  /** Access token, AES-256-GCM encrypted with MFA_ENCRYPTION_KEY. Never returned by the API. */
  @Prop()
  token?: string;

  @Prop()
  expiresAt?: Date;

  /** Random value that ties Upstox's redirect to the login this server started. */
  @Prop()
  state?: string;

  @Prop()
  stateExpiresAt?: Date;
}

export const UpstoxSessionSchema = SchemaFactory.createForClass(UpstoxSession);
