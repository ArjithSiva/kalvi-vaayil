import mongoose, { Schema, type Model, type Types } from 'mongoose';

export interface Lesson {
  _id: Types.ObjectId;
  title: string;
  content: string;
  linkUrl: string;
  minutes: number;
}

export interface CourseModuleDoc {
  _id: Types.ObjectId;
  workshopId: Types.ObjectId;
  title: string;
  order: number;
  lessons: Lesson[];
}

const moduleSchema = new Schema<CourseModuleDoc>(
  {
    workshopId: { type: Schema.Types.ObjectId, ref: 'Workshop', required: true, index: true },
    title: { type: String, required: true },
    order: { type: Number, default: 0 },
    lessons: [
      {
        title: { type: String, required: true },
        content: { type: String, default: '' },
        linkUrl: { type: String, default: '' },
        minutes: { type: Number, default: 5 },
      },
    ],
  },
  { timestamps: true, versionKey: 'v' },
);

export const CourseModuleModel: Model<CourseModuleDoc> =
  mongoose.models.CourseModule ?? mongoose.model<CourseModuleDoc>('CourseModule', moduleSchema);

export interface LessonProgressDoc {
  userId: Types.ObjectId;
  workshopId: Types.ObjectId;
  lessonId: Types.ObjectId;
}

const progressSchema = new Schema<LessonProgressDoc>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    workshopId: { type: Schema.Types.ObjectId, ref: 'Workshop', required: true },
    lessonId: { type: Schema.Types.ObjectId, required: true },
  },
  { timestamps: true, versionKey: false },
);
progressSchema.index({ userId: 1, lessonId: 1 }, { unique: true });
progressSchema.index({ userId: 1, workshopId: 1 });

export const LessonProgressModel: Model<LessonProgressDoc> =
  mongoose.models.LessonProgress ??
  mongoose.model<LessonProgressDoc>('LessonProgress', progressSchema);

export interface LearningPathDoc {
  _id: Types.ObjectId;
  orgId: Types.ObjectId;
  title: string;
  description: string;
  workshopIds: Types.ObjectId[];
  createdBy: Types.ObjectId;
}

const pathSchema = new Schema<LearningPathDoc>(
  {
    orgId: { type: Schema.Types.ObjectId, ref: 'Org', required: true },
    title: { type: String, required: true },
    description: { type: String, default: '' },
    workshopIds: [{ type: Schema.Types.ObjectId, ref: 'Workshop' }],
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true, versionKey: 'v' },
);

export const LearningPathModel: Model<LearningPathDoc> =
  mongoose.models.LearningPath ?? mongoose.model<LearningPathDoc>('LearningPath', pathSchema);
