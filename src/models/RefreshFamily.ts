import mongoose, { Document, Model, Schema } from 'mongoose';

export interface IRefreshFamily extends Document {
  familyId: string;
  userId: mongoose.Types.ObjectId;
  accountVersion: number;
  currentJti: string;
  revokedAt: Date | null;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const RefreshFamilySchema = new Schema<IRefreshFamily>(
  {
    familyId: { type: String, required: true, unique: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    accountVersion: { type: Number, required: true, default: 0 },
    currentJti: { type: String, required: true },
    revokedAt: { type: Date, default: null },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
);

RefreshFamilySchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const RefreshFamily: Model<IRefreshFamily> =
  mongoose.models.RefreshFamily ||
  mongoose.model<IRefreshFamily>('RefreshFamily', RefreshFamilySchema);
