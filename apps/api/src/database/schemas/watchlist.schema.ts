import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type WatchlistDocument = HydratedDocument<Watchlist>;

@Schema({ _id: true })
export class WatchlistEmbeddedItem {
  @Prop({ required: true, uppercase: true, trim: true })
  symbol!: string;

  @Prop({ default: 'NSE' })
  exchange!: string;

  @Prop()
  notes?: string;

  @Prop({ default: () => new Date() })
  addedAt!: Date;
}

const WatchlistEmbeddedItemSchema = SchemaFactory.createForClass(WatchlistEmbeddedItem);

@Schema({ collection: 'watchlists', timestamps: true })
export class Watchlist {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  userId!: Types.ObjectId;

  @Prop({ required: true, trim: true })
  name!: string;

  @Prop({ type: [WatchlistEmbeddedItemSchema], default: [] })
  items!: WatchlistEmbeddedItem[];
}

export const WatchlistSchema = SchemaFactory.createForClass(Watchlist);
