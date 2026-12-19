import { expire } from "../utils/entries.js";
import Event from "../models/Event.js";
import Festival, {
  FESTIVAL_DURATION_DAYS,
  FESTIVAL_TIME_ZONE
} from "../models/Festival.js";

const localDateTimePattern =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const singletonKey = "university-technology-festival";

const isObjectBody = (body) =>
  body !== null && typeof body === "object" && !Array.isArray(body);

const isValidDate = (value) => {
  if (typeof value !== "string" || !datePattern.test(value)) return false;

  const date = new Date(`${value}T00:00:00.000Z`);
  return (
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  );
};

const parsePakistanDateTime = (value) => {
  if (typeof value !== "string") return null;

  const match = value.match(localDateTimePattern);
  if (!match) return null;

  const [, year, month, day, hour, minute] = match;
  const localDate = `${year}-${month}-${day}`;
  if (
    !isValidDate(localDate) ||
    Number(hour) > 23 ||
    Number(minute) > 59
  ) {
    return null;
  }

  const date = new Date(`${value}:00+05:00`);
  return Number.isNaN(date.getTime()) ? null : date;
};

const getLastFestivalDate = (firstDate) => {
  const date = new Date(`${firstDate}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + FESTIVAL_DURATION_DAYS - 1);
  return date.toISOString().slice(0, 10);
};

const toFestivalResponse = (festival) => ({
  id: festival._id.toString(),
  title: festival.title,
  firstDate: festival.firstDate,
  lastDate: getLastFestivalDate(festival.firstDate),
  durationDays: FESTIVAL_DURATION_DAYS,
  timeZone: FESTIVAL_TIME_ZONE,
  festivalClock: festival.festivalClock.toISOString(),
  datesLocked: festival.datesLocked
});

const toPublicFestivalResponse = (festival) => ({
  title: festival.title,
  firstDate: festival.firstDate,
  lastDate: getLastFestivalDate(festival.firstDate),
  durationDays: FESTIVAL_DURATION_DAYS,
  timeZone: FESTIVAL_TIME_ZONE,
  festivalClock: festival.festivalClock.toISOString()
});

const sendInvalidInput = (res, field, message) =>
  res.status(400).json({
    message: "Festival data is invalid.",
    errors: { [field]: message }
  });

const sendValidationError = (res, error) =>
  res.status(400).json({
    message: "Festival data is invalid.",
    errors: Object.fromEntries(
      Object.entries(error.errors).map(([field, validationError]) => [
        field,
        validationError.message
      ])
    )
  });

export const initializeFestival = async (req, res, next) => {
  if (!isObjectBody(req.body)) {
    return res.status(400).json({ message: "A JSON object is required." });
  }

  const allowedFields = new Set(["title", "firstDate", "festivalClock"]);
  const unknownFields = Object.keys(req.body).filter(
    (field) => !allowedFields.has(field)
  );
  if (unknownFields.length > 0) {
    return res.status(400).json({
      message: `Unsupported festival fields: ${unknownFields.join(", ")}.`
    });
  }

  const { title, firstDate, festivalClock } = req.body;
  if (typeof title !== "string" || title.trim().length === 0) {
    return sendInvalidInput(res, "title", "A non-empty title is required.");
  }
  if (!isValidDate(firstDate)) {
    return sendInvalidInput(
      res,
      "firstDate",
      "First festival date must be a valid YYYY-MM-DD date."
    );
  }

  const parsedClock = parsePakistanDateTime(festivalClock);
  if (!parsedClock) {
    return sendInvalidInput(
      res,
      "festivalClock",
      "Festival clock must be a valid Pakistan-local date-time in YYYY-MM-DDTHH:mm format."
    );
  }

  try {
    const existingFestival = await Festival.findOne();
    if (existingFestival) {
      if (
        existingFestival.datesLocked &&
        existingFestival.firstDate !== firstDate
      ) {
        return res.status(409).json({
          message: "Festival dates are permanently locked after publication."
        });
      }

      return res.status(409).json({
        message: "The festival has already been initialized."
      });
    }

    const festival = new Festival({
      singletonKey,
      title: title.trim(),
      firstDate,
      festivalClock: parsedClock,
      datesLocked: false
    });
    await festival.save();

    return res.status(201).json({
      festival: toFestivalResponse(festival)
    });
  } catch (error) {
    if (error.name === "ValidationError") {
      return sendValidationError(res, error);
    }
    if (error.code === 11000) {
      return res.status(409).json({
        message: "The festival has already been initialized."
      });
    }
    return next(error);
  }
};

export const getFestivalConfiguration = async (req, res, next) => {
  try {
    const festival = await Festival.findOne();
    if (!festival) {
      return res.status(404).json({
        message: "The festival has not been initialized."
      });
    }

    return res.status(200).json({
      festival: toPublicFestivalResponse(festival)
    });
  } catch (error) {
    return next(error);
  }
};

export const updateFestivalDates = async (req, res, next) => {
  if (!isObjectBody(req.body)) {
    return res.status(400).json({ message: "A JSON object is required." });
  }

  const unknownFields = Object.keys(req.body).filter(
    (field) => field !== "firstDate"
  );
  if (unknownFields.length > 0) {
    return res.status(400).json({
      message: `Unsupported festival fields: ${unknownFields.join(", ")}.`
    });
  }
  if (!isValidDate(req.body.firstDate)) {
    return sendInvalidInput(
      res,
      "firstDate",
      "First festival date must be a valid YYYY-MM-DD date."
    );
  }

  try {
    const festival = await Festival.findOne().select(
      "_id title firstDate festivalClock datesLocked"
    );
    if (!festival) {
      return res.status(404).json({
        message: "The festival has not been initialized."
      });
    }

    if (festival.datesLocked) {
      return res.status(409).json({
        message: "Festival dates are permanently locked after publication."
      });
    }

    const events = await Event.find({}).select(
      "openingAt closingAt isPublished"
    );
    if (events.some((event) => event.isPublished)) {
      return res.status(409).json({
        message: "Festival dates are permanently locked after publication."
      });
    }

    const firstDateMidnight = new Date(
      `${req.body.firstDate}T00:00:00+05:00`
    );
    const invalidatesEvent = events.some(
      (event) =>
        !event.closingAt ||
        new Date(event.closingAt) >= firstDateMidnight
    );
    if (invalidatesEvent) {
      return res.status(409).json({
        message:
          "This date change would make one or more existing events invalid."
      });
    }

    const updatedFestival = await Festival.findOneAndUpdate(
      { _id: festival._id, datesLocked: false },
      { $set: { firstDate: req.body.firstDate } },
      { new: true, runValidators: true }
    );
    if (!updatedFestival) {
      return res.status(409).json({
        message: "Festival dates are permanently locked after publication."
      });
    }

    return res.status(200).json({
      festival: toFestivalResponse(updatedFestival)
    });
  } catch (error) {
    if (error.name === "ValidationError") {
      return sendValidationError(res, error);
    }
    return next(error);
  }
};

export const advanceFestivalClock = async (req, res, next) => {
  if (!isObjectBody(req.body)) {
    return res.status(400).json({ message: "A JSON object is required." });
  }

  const unknownFields = Object.keys(req.body).filter(
    (field) => field !== "festivalClock"
  );
  if (unknownFields.length > 0) {
    return res.status(400).json({
      message: `Unsupported festival fields: ${unknownFields.join(", ")}.`
    });
  }

  const nextClock = parsePakistanDateTime(req.body.festivalClock);
  if (!nextClock) {
    return sendInvalidInput(
      res,
      "festivalClock",
      "Festival clock must be a valid Pakistan-local date-time in YYYY-MM-DDTHH:mm format."
    );
  }

  try {

    let updatedFestival;
    for (let attempt=0; attempt<20 && !updatedFestival; attempt++) {
      const festival = await Festival.findOne().select("_id festivalClock +book +revision");
      if (!festival) return res.status(404).json({message:"The festival has not been initialized."});
      if (nextClock <= festival.festivalClock) return res.status(409).json({message:"Festival clock can only be advanced to a later time."});
      const changes = {festivalClock:nextClock};
      if (festival.book) {
        expire(festival.book, await Event.find({isPublished:true}).lean(), nextClock);
        changes.book = festival.book;
      }
      updatedFestival = await Festival.findOneAndUpdate(
        {_id:festival._id, revision:festival.revision ?? null, festivalClock:{$lt:nextClock}},
        {$set:changes,$inc:{revision:1}},
        {returnDocument:"after",runValidators:true}
      );
    }
    if (!updatedFestival) {
      return res.status(503).json({
        message: "Festival is busy. Please retry."
      });
    }

    return res.status(200).json({
      festival: toFestivalResponse(updatedFestival)
    });
  } catch (error) {
    if (error.name === "ValidationError") {
      return sendValidationError(res, error);
    }
    return next(error);
  }
};
