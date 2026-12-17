import jwt from "jsonwebtoken";
import User from "../models/User.js";

class AuthenticationConfigurationError extends Error {}

const isObjectBody = (body) =>
  body !== null && typeof body === "object" && !Array.isArray(body);

const isNonEmptyString = (value) =>
  typeof value === "string" && value.trim().length > 0;

const toSafeUser = (user) => ({
  id: user._id.toString(),
  name: user.name,
  email: user.email,
  role: user.role,
  university: user.university,
  division: user.division
});

const getValidationErrors = (error) =>
  Object.fromEntries(
    Object.entries(error.errors).map(([field, validationError]) => [
      field,
      validationError.message
    ])
  );

const signAccessToken = (user) => {
  const secret = process.env.JWT_SECRET;

  if (!secret) {
    throw new AuthenticationConfigurationError(
      "Authentication is not configured."
    );
  }

  return jwt.sign(
    { sub: user._id.toString() },
    secret,
    { expiresIn: "1d", algorithm: "HS256" }
  );
};

export const registerParticipant = async (req, res, next) => {
  if (!isObjectBody(req.body)) {
    return res.status(400).json({ message: "A JSON object is required." });
  }

  if (
    Object.prototype.hasOwnProperty.call(req.body, "role") &&
    req.body.role !== "participant"
  ) {
    return res.status(400).json({
      message: "Public registration is limited to participants."
    });
  }

  const { name, email, password, university, division } = req.body;
  const requiredFields = { name, email, password, university, division };
  const missingFields = Object.entries(requiredFields)
    .filter(([field, value]) =>
      field === "password"
        ? typeof value !== "string" || value.length === 0
        : !isNonEmptyString(value)
    )
    .map(([field]) => field);

  if (missingFields.length > 0) {
    return res.status(400).json({
      message: "All participant registration fields are required.",
      errors: Object.fromEntries(
        missingFields.map((field) => [field, "This field is required."])
      )
    });
  }

  try {
    const user = new User({
      name,
      email,
      password,
      university,
      division,
      role: "participant"
    });

    await user.validate();

    const existingUser = await User.findOne({ email: user.email }).select("_id");
    if (existingUser) {
      return res.status(409).json({
        message: "An account with this email already exists."
      });
    }

    await user.save();

    return res.status(201).json({ user: toSafeUser(user) });
  } catch (error) {
    if (error.name === "ValidationError") {
      return res.status(400).json({
        message: "Registration data is invalid.",
        errors: getValidationErrors(error)
      });
    }

    if (error.code === 11000) {
      return res.status(409).json({
        message: "An account with this email already exists."
      });
    }

    return next(error);
  }
};

export const signIn = async (req, res, next) => {
  if (!isObjectBody(req.body)) {
    return res.status(400).json({ message: "A JSON object is required." });
  }

  const { email, password } = req.body;
  if (!isNonEmptyString(email) || !isNonEmptyString(password)) {
    return res.status(400).json({
      message: "Email and password are required."
    });
  }

  try {
    const user = await User.findOne({
      email: email.trim().toLowerCase()
    });

    if (!user || !(await user.comparePassword(password))) {
      return res.status(401).json({ message: "Invalid email or password." });
    }

    const token = signAccessToken(user);
    return res.status(200).json({
      token,
      user: toSafeUser(user)
    });
  } catch (error) {
    if (error instanceof AuthenticationConfigurationError) {
      return res.status(500).json({ message: error.message });
    }

    return next(error);
  }
};

export const getCurrentUser = (req, res) =>
  res.status(200).json({ user: toSafeUser(req.user) });
