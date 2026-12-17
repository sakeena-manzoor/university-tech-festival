import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import User from "../models/User.js";

const unauthorized = (res) =>
  res.status(401).json({ message: "A valid Bearer token is required." });

const authenticate = async (req, res, next) => {
  const authorization = req.get("authorization");
  const [scheme, token, ...extraParts] = authorization
    ? authorization.trim().split(/\s+/)
    : [];

  if (
    !scheme ||
    scheme.toLowerCase() !== "bearer" ||
    !token ||
    extraParts.length > 0
  ) {
    return unauthorized(res);
  }

  const secret = process.env.JWT_SECRET;
  if (!secret) {
    return res.status(500).json({
      message: "Authentication is not configured."
    });
  }

  let payload;
  try {
    payload = jwt.verify(token, secret, { algorithms: ["HS256"] });
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError) {
      return unauthorized(res);
    }
    return next(error);
  }

  if (
    typeof payload !== "object" ||
    typeof payload.sub !== "string" ||
    !mongoose.isValidObjectId(payload.sub)
  ) {
    return unauthorized(res);
  }

  try {
    const user = await User.findById(payload.sub).select(
      "name email role university division"
    );

    if (!user) {
      return unauthorized(res);
    }

    req.user = user;
    return next();
  } catch (error) {
    return next(error);
  }
};

export default authenticate;
