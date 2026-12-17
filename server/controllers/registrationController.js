import mongoose from "mongoose";
import Event from "../models/Event.js";
import Festival from "../models/Festival.js";
import Registration from "../models/Registration.js";

class RegistrationRequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const requireParticipant = (req, res) => {
  if (req.user.role === "participant") return true;

  res.status(403).json({
    message: "Only participants can manage event registrations."
  });
  return false;
};

const toRegistrationResponse = (registration, event) => ({
  id: registration._id.toString(),
  event: event
    ? {
        code: event.code,
        title: event.title,
        format: event.format,
        fee: event.fee,
        openingAt: event.openingAt,
        closingAt: event.closingAt
      }
    : null,
  createdAt: registration.createdAt
});

export const registerForEvent = async (req, res, next) => {
  if (!requireParticipant(req, res)) return;

  const code = req.params.code.trim().toUpperCase();
  let session;

  try {
    session = await mongoose.startSession();
    let registration;
    let eventForResponse;

    await session.withTransaction(async () => {
      const event = await Event.findOne({ code, isPublished: true })
        .select("code title format fee capacity openingAt closingAt")
        .session(session);

      if (!event) {
        throw new RegistrationRequestError(
          404,
          "Published event not found."
        );
      }

      const festival = await Festival.findOne()
        .select("festivalClock")
        .session(session);

      if (!festival) {
        throw new RegistrationRequestError(
          409,
          "Festival clock is not configured."
        );
      }

      if (festival.festivalClock < event.openingAt) {
        throw new RegistrationRequestError(
          409,
          "Registration has not opened yet."
        );
      }

      if (festival.festivalClock >= event.closingAt) {
        throw new RegistrationRequestError(
          409,
          "Registration is closed."
        );
      }

      const existingRegistration = await Registration.findOne({
        participant: req.user._id,
        event: event._id
      }).session(session);

      if (existingRegistration) {
        throw new RegistrationRequestError(
          409,
          "You are already registered for this event."
        );
      }

      const eventWithCapacity = await Event.findOneAndUpdate(
        {
          _id: event._id,
          isPublished: true,
          $or: [
            { registrationCount: { $lt: event.capacity } },
            { registrationCount: { $exists: false } }
          ]
        },
        { $inc: { registrationCount: 1 } },
        { new: true, session }
      );

      if (!eventWithCapacity) {
        throw new RegistrationRequestError(
          409,
          "This event has reached its capacity."
        );
      }

      [registration] = await Registration.create(
        [
          {
            participant: req.user._id,
            event: event._id
          }
        ],
        { session }
      );
      eventForResponse = event;
    });

    return res.status(201).json({
      registration: toRegistrationResponse(registration, eventForResponse)
    });
  } catch (error) {
    if (error instanceof RegistrationRequestError) {
      return res.status(error.status).json({ message: error.message });
    }

    if (error.code === 11000) {
      return res.status(409).json({
        message: "You are already registered for this event."
      });
    }

    return next(error);
  } finally {
    if (session) await session.endSession();
  }
};

export const getMyRegistrations = async (req, res, next) => {
  if (!requireParticipant(req, res)) return;

  try {
    const registrations = await Registration.find({
      participant: req.user._id
    })
      .sort({ createdAt: -1 })
      .populate(
        "event",
        "code title format fee openingAt closingAt"
      )
      .lean();

    return res.status(200).json({
      registrations: registrations.map((registration) =>
        toRegistrationResponse(registration, registration.event)
      )
    });
  } catch (error) {
    return next(error);
  }
};
