import bcrypt from "bcryptjs";
import User from "../models/User.js";

const allowedRoles = ["participant", "organizer", "judge", "admin"];
const creatableRoles = ["organizer", "judge"];
const safeUserFields = "name email role university division";

const isObjectBody = (body) =>
  body !== null && typeof body === "object" && !Array.isArray(body);

const isNonEmptyString = (value) =>
  typeof value === "string" && value.trim().length > 0;

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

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

export const createManagedUser = async (req, res, next) => {
  if (!isObjectBody(req.body)) {
    return res.status(400).json({ message: "A JSON object is required." });
  }

  const allowedFields = new Set(["name", "email", "password", "role"]);
  const unknownFields = Object.keys(req.body).filter(
    (field) => !allowedFields.has(field)
  );
  if (unknownFields.length > 0) {
    return res.status(400).json({
      message: `Unsupported user fields: ${unknownFields.join(", ")}.`
    });
  }

  const { name, email, password, role } = req.body;
  const missingFields = [];
  if (!isNonEmptyString(name)) missingFields.push("name");
  if (!isNonEmptyString(email)) missingFields.push("email");
  if (typeof password !== "string" || password.length === 0) {
    missingFields.push("password");
  }
  if (!creatableRoles.includes(role)) {
    return res.status(400).json({
      message: "Admins can create organizer or judge accounts only."
    });
  }
  if (missingFields.length > 0) {
    return res.status(400).json({
      message: "Name, email, and password are required.",
      errors: Object.fromEntries(
        missingFields.map((field) => [field, "This field is required."])
      )
    });
  }

  const normalizedEmail = email.trim().toLowerCase();

  try {
    const user = new User({
      name,
      email: normalizedEmail,
      password,
      role
    });

    await user.validate();

    const existingUser = await User.findOne({
      email: normalizedEmail
    }).select("_id");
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
        message: "User data is invalid.",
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

export const listUsers = async (req, res, next) => {
  const { search, role } = req.query;
  if (search !== undefined && typeof search !== "string") {
    return res.status(400).json({
      message: "Search must be a single text value."
    });
  }
  if (role !== undefined && !allowedRoles.includes(role)) {
    return res.status(400).json({
      message: "Role must be participant, organizer, judge, or admin."
    });
  }

  const filters = {};
  if (role !== undefined) filters.role = role;

  const searchText = search === undefined ? "" : search.trim();
  if (searchText.length > 0) {
    const searchPattern = new RegExp(escapeRegex(searchText), "i");
    filters.$or = [
      { name: searchPattern },
      { email: searchPattern }
    ];
  }

  try {
    const users = await User.find(filters)
      .select(safeUserFields)
      .sort({ name: 1, email: 1 })
      .lean();

    return res.status(200).json({
      users: users.map(toSafeUser)
    });
  } catch (error) {
    return next(error);
  }
};
