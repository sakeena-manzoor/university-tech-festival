
import mongoose from "mongoose";

let connectionPromise;

// Driver errors may include connection details. Log only known failure categories.
function failureCategory(error) {
  for (let depth = 0; error && depth < 5; depth++, error = error.cause) {
    if (error.code === 18) return "authentication";
    if (["ENOTFOUND", "EAI_AGAIN", "ESERVFAIL"].includes(error.code)) return "dns";
    if (["ETIMEDOUT", "ECONNRESET", "ECONNREFUSED", "ENETUNREACH"].includes(error.code)) {
      return error.code;
    }
    if (/alert (number )?80|alert internal error/i.test(error.message)) return "tls-peer-alert-80";
    if (/certificate/i.test(error.message)) return "certificate";
    if (/timed out/i.test(error.message)) return "timeout";
    if (/TLS|SSL/i.test(error.code)) return "tls";
  }
  return "unknown";
}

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
      const servers = Array.from(error.reason?.servers?.values?.() ?? []);
      console.error("Database connection failed", {
        name: error.name,
        code: error.code,
        topology: error.reason?.type,
        failure: failureCategory(error),
        peers: servers.map(server => failureCategory(server.error))
      });
      connectionPromise = undefined;
      throw error;
    });

  return connectionPromise;
};

export default connectDB;
