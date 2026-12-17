import User from "../models/User.js";

const safeUserFields = "name email role university division";

const isObjectBody = (body) =>
  body !== null && typeof body === "object" && !Array.isArray(body);

const toSafeUser = (user) => ({
  id: user._id.toString(),
  name: user.name,
  email: user.email,
  role: user.role,
  university: user.university,
  division: user.division
});

export const updateParticipantProfile = async (req, res, next) => {
  if (req.user.role !== "participant") {
    return res.status(403).json({
      message: "Only participants can update their profiles."
    });
  }

  if (!isObjectBody(req.body)) {
    return res.status(400).json({ message: "A JSON object is required." });
  }

  const allowedFields = new Set(["name", "university"]);
  const unknownFields = Object.keys(req.body).filter(
    (field) => !allowedFields.has(field)
  );
  if (unknownFields.length > 0) {
    return res.status(400).json({
      message: `Only name and university can be updated. Unsupported fields: ${unknownFields.join(", ")}.`
    });
  }

  const changes = {};
  for (const field of allowedFields) {
    if (!Object.prototype.hasOwnProperty.call(req.body, field)) continue;

    const value = req.body[field];
    if (typeof value !== "string" || value.trim().length === 0) {
      return res.status(400).json({
        message: `${field} must be a non-empty string.`
      });
    }

    changes[field] = value.trim();
  }

  if (Object.keys(changes).length === 0) {
    return res.status(400).json({
      message: "Provide a name or university to update."
    });
  }

  try {
    const updatedUser = await User.findByIdAndUpdate(
      req.user._id,
      { $set: changes },
      { new: true, runValidators: true }
    ).select(safeUserFields);

    if (!updatedUser) {
      return res.status(404).json({ message: "Participant account not found." });
    }

    return res.status(200).json({ user: toSafeUser(updatedUser) });
  } catch (error) {
    if (error.name === "ValidationError") {
      return res.status(400).json({
        message: "Profile data is invalid.",
        errors: Object.fromEntries(
          Object.entries(error.errors).map(([field, validationError]) => [
            field,
            validationError.message
          ])
        )
      });
    }
    return next(error);
  }
};
