import mongoose, { Schema, type Model } from 'mongoose';

export interface AppSettingsDoc {
  _id: string;
  minAttendancePercent: number;
  aiPrimaryProvider: 'groq' | 'gemini';
  aiSmartModels: Record<string, string>;
  aiFastModels: Record<string, string>;
  aiAllowList: string[];
  aiDailyRealLimit: number;
  aiDailyDemoLimit: number;
}

const appSettingsSchema = new Schema<AppSettingsDoc>(
  {
    _id: { type: String, default: 'global' },
    minAttendancePercent: { type: Number, default: 80, min: 0, max: 100 },
    aiPrimaryProvider: { type: String, enum: ['groq', 'gemini'], default: 'groq' },
    aiSmartModels: { type: Schema.Types.Mixed, default: {} },
    aiFastModels: { type: Schema.Types.Mixed, default: {} },
    aiAllowList: [{ type: String }],
    aiDailyRealLimit: { type: Number, default: 200 },
    aiDailyDemoLimit: { type: Number, default: 20 },
  },
  { timestamps: true, versionKey: 'v' },
);

export const AppSettingsModel: Model<AppSettingsDoc> =
  mongoose.models.AppSettings ?? mongoose.model<AppSettingsDoc>('AppSettings', appSettingsSchema);
