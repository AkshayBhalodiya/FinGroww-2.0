import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { AssistantCitation } from '@atp/types';

export type AssistantConversationDocument = HydratedDocument<AssistantConversation>;

@Schema({ _id: true })
export class AssistantMessageEmbedded {
  @Prop({ required: true, enum: ['user', 'assistant'] })
  role!: 'user' | 'assistant';

  @Prop({ required: true })
  content!: string;

  @Prop({ type: Array, default: [] })
  citations!: AssistantCitation[];

  @Prop({ default: () => new Date() })
  createdAt!: Date;
}

const AssistantMessageEmbeddedSchema = SchemaFactory.createForClass(AssistantMessageEmbedded);

@Schema({ collection: 'assistantConversations', timestamps: true })
export class AssistantConversation {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  userId!: Types.ObjectId;

  @Prop({ required: true })
  title!: string;

  @Prop({ type: [AssistantMessageEmbeddedSchema], default: [] })
  messages!: AssistantMessageEmbedded[];
}

export const AssistantConversationSchema = SchemaFactory.createForClass(AssistantConversation);
