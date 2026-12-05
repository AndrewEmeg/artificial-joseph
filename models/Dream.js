import mongoose from 'mongoose';

const dreamSchema = new mongoose.Schema({
  dream_text: { type: String, required: true, maxlength: 5000 },
  interpretation: { type: String, default: null },
  created_at: { type: Date, default: Date.now },
  // Imported records retain their original public IDs.
  legacy_id: { type: Number, min: 1, validate: Number.isSafeInteger }
}, { versionKey: false, bufferCommands: false });

dreamSchema.index({ created_at: -1 });
dreamSchema.index({ legacy_id: 1 }, { unique: true, sparse: true });

dreamSchema.set('toJSON', {
  transform(doc, ret) {
    return {
      id: ret.legacy_id ?? ret._id.toString(),
      dream_text: ret.dream_text,
      interpretation: ret.interpretation,
      created_at: ret.created_at
    };
  }
});

// Only validated scalar IDs become query filters.
export function dreamIdFilter(id) {
  if (typeof id !== 'string') return null;
  if (/^[a-fA-F0-9]{24}$/.test(id)) return { _id: id };
  if (/^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id))) {
    return { legacy_id: Number(id) };
  }
  return null;
}

export default mongoose.model('Dream', dreamSchema);
