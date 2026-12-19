
import mongoose from "mongoose";

let connectionPromise;

const connectDB = async () => {
  if (!process.env.MONGO_URI) {
    console.error("Database connection configuration missing");
    throw new Error("MONGO_URI is not configured.");
  }

  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  if (mongoose.connection.readyState === 2 && connectionPromise) {
    return connectionPromise;
  }

  connectionPromise = mongoose
    .connect(process.env.MONGO_URI, {
      maxPoolSize: 5,
      serverSelectionTimeoutMS: 10000,
      ...(process.env.VERCEL === "1" ? { family: 4 } : {})
    })
    .catch((error) => {
      console.error("Database connection failed", {
        name: error.name,
        code: error.code,
        topology: error.reason?.type
      });
      connectionPromise = undefined;
      throw error;
    });

  return connectionPromise;
};

export default connectDB;
