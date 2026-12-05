import mongoose from 'mongoose';

// Driver errors may contain credentials: never print the error object.
mongoose.connection.on('error', () => {
  console.error('MongoDB connection error. Check database availability and configuration.');
});

export async function connectDatabase() {
  const uri = process.env.MONGODB_URI;
  if (!uri?.trim()) {
    throw new Error('Server misconfigured: MONGODB_URI is missing');
  }
  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
  } catch {
    throw new Error('Unable to connect to MongoDB. Check MONGODB_URI, database credentials, and network access.');
  }
}

export async function closeDatabase() {
  await mongoose.disconnect();
}
