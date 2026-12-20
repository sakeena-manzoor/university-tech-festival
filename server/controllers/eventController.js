import mongoose from "mongoose";
import Event from "../models/Event.js";
import Festival from "../models/Festival.js";
import { getEventState } from "../utils/eventState.js";

const publicEventFields =
  "code title description format capacity fee openingAt closingAt organizer isPublished";
const dateTimeWithZone =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})$/i;
const pageSize = 6;
const stateOrder = { Upcoming: 0, Closed: 1, Open: 2, Canceled: 3 };
const allowedFormats = ["Workshop", "Competition"];
const allowedStates = ["Upcoming", "Open", "Closed", "Canceled"];
const allowedSorts = ["fee-asc", "fee-desc", "closing-asc", "closing-desc"];

const isObjectBody = (body) =>
  body !== null && typeof body === "object" && !Array.isArray(body);

const getValidationErrors = (error) =>
  Object.fromEntries(
    Object.entries(error.errors).map(([field, validationError]) => [
      field,
      validationError.message
    ])
  );

const hasMinutePrecision = (date) =>
  date.getUTCSeconds() === 0 && date.getUTCMilliseconds() === 0;

const compareEventCodes = (first, second) =>
  first.code < second.code ? -1 : first.code > second.code ? 1 : 0;

const compareClosingTimes = (first, second) =>
  new Date(first.closingAt) - new Date(second.closingAt);

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const isValidDateTime = (value) => {
  const match = value.match(dateTimeWithZone);
  if (!match) return false;

  const [, year, month, day, hour, minute, second, , zone] = match;
  const dateOnly = `${year}-${month}-${day}`;
  const parsedDate = new Date(`${dateOnly}T00:00:00.000Z`);

  if (
    Number.isNaN(parsedDate.getTime()) ||
    parsedDate.toISOString().slice(0, 10) !== dateOnly ||
    Number(hour) > 23 ||
    Number(minute) > 59 ||
    Number(second || 0) > 59
  ) {
    return false;
  }

  if (zone.toUpperCase() !== "Z") {
    const [, offsetHour, offsetMinute] = zone.match(/[+-](\d{2}):(\d{2})/);
    if (Number(offsetHour) > 23 || Number(offsetMinute) > 59) return false;
  }

  return Number.isFinite(Date.parse(value));
};

const editableEventFields = [
  "title",
  "description",
  "format",
  "capacity",
  "fee",
  "openingAt",
  "closingAt"
];

const getFestivalMidnight = (festival) =>
  new Date(`${festival.firstDate}T00:00:00+05:00`);

const getFestivalRuleError = (event, festival) => {
  if (
    !hasMinutePrecision(event.openingAt) ||
    !hasMinutePrecision(event.closingAt)
  ) {
    return "Opening and closing times must use one-minute precision.";
  }

  const firstDateMidnight = getFestivalMidnight(festival);
  if (Number.isNaN(firstDateMidnight.getTime())) {
    return "The configured first festival date is invalid.";
  }

  if (event.closingAt >= firstDateMidnight) {
    return "Closing time must be before 00:00 on the first festival date.";
  }

  return null;
};

const getFestival = () =>
  Festival.findOne().select("firstDate festivalClock datesLocked +revision +book");

// Invalidate stale event edits when another organizer or the clock wins the race.
async function reserveRevision(festival, session) {
  const result = await Festival.updateOne(
    { _id: festival._id, revision: festival.revision ?? null,
      firstDate: festival.firstDate, festivalClock: festival.festivalClock },
    { $inc: { revision: 1 } }, { session }
  );
  if (!result.matchedCount) throw Object.assign(new Error("Refresh the festival and retry."), {status:409});
}

function allocationError(event, festival) {
  const record = festival.book?.program?.find(p => p.code === event.code);
  if (record?.canceled) return "Canceled events are permanent.";
  if (!record?.slot) return null;
  if (!event.isPublished || event.isModified("format")) {
    return "An allocated event must remain published in its scheduled format.";
  }
  const venue = festival.book.venues.find(v => v.id === record.slot.venue);
  if (event.capacity * (event.format === "Competition" ? 5 : 1) > venue.seats) {
    return "The current venue is too small for that capacity.";
  }
  return null;
}

async function saveEdit(event, festival) {
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      await reserveRevision(festival, session);
      await event.save({session});
    });
  } finally {
    await session.endSession();
  }
}

const isOwnedBy = (event, user) =>
  event.organizer.toString() === user._id.toString();

const getOwnedEvent = async (code, user, res) => {
  const event = await Event.findOne({ code: code.trim().toUpperCase() });

  if (!event) {
    res.status(404).json({ message: "Event not found." });
    return null;
  }

  if (!isOwnedBy(event, user)) {
    res.status(403).json({ message: "You can manage only your own events." });
    return null;
  }

  return event;
};

const hasTooManyPublishedCompetitions = async (candidate, festival) => {
  if (!candidate.isPublished || candidate.format !== "Competition") {
    return false;
  }

  const existingEvents = await Event.find({
    organizer: candidate.organizer,
    format: "Competition",
    isPublished: true,
    _id: { $ne: candidate._id }
  })
    .select("code openingAt closingAt")
    .lean();

  const timePoints = [...existingEvents.filter(e=>!festival.book?.program?.some(p=>p.code===e.code&&p.canceled)), candidate].flatMap((event) => [
    { time: event.openingAt.getTime(), change: 1 },
    { time: event.closingAt.getTime(), change: -1 }
  ]);

  timePoints.sort(
    (first, second) =>
      first.time - second.time || first.change - second.change
  );

  let openWindows = 0;
  for (const point of timePoints) {
    openWindows += point.change;
    if (openWindows > 2) return true;
  }

  return false;
};

const sendEventValidationError = (res, error) =>
  res.status(400).json({
    message: "Event data is invalid.",
    errors: getValidationErrors(error)
  });

export const getPublishedEvents = async (req, res, next) => {
  const query = req.query;
  const hasSearch = Object.prototype.hasOwnProperty.call(query, "search");
  const hasFormat = Object.prototype.hasOwnProperty.call(query, "format");
  const hasState = Object.prototype.hasOwnProperty.call(query, "state");
  const hasSort = Object.prototype.hasOwnProperty.call(query, "sort");
  const hasPage = Object.prototype.hasOwnProperty.call(query, "page");

  if (hasSearch && typeof query.search !== "string") {
    return res.status(400).json({ message: "Search must be a text value." });
  }

  if (
    hasFormat &&
    (typeof query.format !== "string" ||
      !allowedFormats.includes(query.format))
  ) {
    return res.status(400).json({
      message: "Format must be Workshop or Competition."
    });
  }

  if (
    hasState &&
    (typeof query.state !== "string" || !allowedStates.includes(query.state))
  ) {
    return res.status(400).json({
      message: "State must be Upcoming, Open, or Closed."
    });
  }

  if (
    hasSort &&
    (typeof query.sort !== "string" || !allowedSorts.includes(query.sort))
  ) {
    return res.status(400).json({
      message:
        "Sort must be fee-asc, fee-desc, closing-asc, or closing-desc."
    });
  }

  const page = hasPage && typeof query.page === "string"
    ? Number(query.page)
    : 1;
  if (
    (hasPage &&
      (typeof query.page !== "string" ||
        !/^\d+$/.test(query.page) ||
        page < 1)) ||
    !Number.isSafeInteger(page) ||
    !Number.isSafeInteger((page - 1) * pageSize)
  ) {
    return res.status(400).json({
      message: "Page must be a positive whole number."
    });
  }

  const search = hasSearch ? query.search.trim() : "";

  try {
    const festival = await Festival.findOne()
      .select("festivalClock +book")
      .lean();
    if (!festival) {
      return res.status(409).json({
        message: "Festival clock is not configured."
      });
    }

    const publishedEvents = await Event.find({ isPublished: true })
      .select(publicEventFields)
      .populate("organizer", "name")
      .lean();

    const festivalClock = new Date(festival.festivalClock);
    if (Number.isNaN(festivalClock.getTime())) {
      return res.status(500).json({
        message: "The configured festival clock is invalid."
      });
    }

    const searchPattern = search
      ? new RegExp(escapeRegex(search), "i")
      : null;
    const events = publishedEvents
      .filter(
        (event) =>
          (!searchPattern || searchPattern.test(event.title)) &&
          (!hasFormat || event.format === query.format)
      )
      .map((event) => ({
        ...event,
        state: festival.book?.program?.some(p=>p.code===event.code&&p.canceled)?"Canceled":getEventState(event, festivalClock)
      }))
      .filter((event) => !hasState || event.state === query.state);

    if (hasSort) {
      events.sort((first, second) => {
        let comparison;
        if (query.sort.startsWith("fee-")) {
          comparison = first.fee - second.fee;
        } else {
          comparison = compareClosingTimes(first, second);
        }

        if (query.sort.endsWith("-desc")) comparison *= -1;
        return comparison || compareEventCodes(first, second);
      });
    } else {
      events.sort(
        (first, second) =>
          stateOrder[first.state] - stateOrder[second.state] ||
          compareClosingTimes(first, second) ||
          compareEventCodes(first, second)
      );
    }

    const totalCount = events.length;
    const startIndex = (page - 1) * pageSize;

    return res.status(200).json({
      events: events.slice(startIndex, startIndex + pageSize),
      totalCount,
      page,
      pageSize,
      totalPages: Math.ceil(totalCount / pageSize)
    });
  } catch (error) {
    return next(error);
  }
};

export const getHomeData = async (req, res, next) => {
  try {
    const festival = await Festival.findOne()
      .select("festivalClock +book")
      .lean();
    if (!festival) {
      return res.status(409).json({
        message: "Festival clock is not configured."
      });
    }

    const festivalClock = new Date(festival.festivalClock);
    if (Number.isNaN(festivalClock.getTime())) {
      return res.status(500).json({
        message: "The configured festival clock is invalid."
      });
    }

    const publishedEvents = await Event.find({ isPublished: true })
      .select("code title closingAt")
      .lean();
    const nextDeadlines = publishedEvents
      .filter((event) => !festival.book?.program?.some(p=>p.code===event.code&&p.canceled)&&new Date(event.closingAt) > festivalClock)
      .sort(
        (first, second) =>
          compareClosingTimes(first, second) ||
          compareEventCodes(first, second)
      )
      .slice(0, 3);

    return res.status(200).json({
      totalPublishedEvents: publishedEvents.length,
      nextDeadlines
    });
  } catch (error) {
    return next(error);
  }
};

export const getPublishedEventByCode = async (req, res, next) => {
  const code = req.params.code.trim().toUpperCase();

  try {
    const event = await Event.findOne({ code, isPublished: true })
      .select(publicEventFields)
      .populate("organizer", "name")
      .lean();

    if (!event) {
      return res.status(404).json({ message: "Published event not found." });
    }

    return res.status(200).json({ event });
  } catch (error) {
    return next(error);
  }
};

export const createEvent = async (req, res, next) => {
  if (req.user.role !== "organizer") {
    return res.status(403).json({
      message: "Only organizers can create events."
    });
  }

  if (!isObjectBody(req.body)) {
    return res.status(400).json({ message: "A JSON object is required." });
  }

  const { openingAt, closingAt } = req.body;
  for (const [field, value] of Object.entries({ openingAt, closingAt })) {
    if (typeof value !== "string" || !isValidDateTime(value)) {
      return res.status(400).json({
        message: `${field} must be a valid ISO date-time with a timezone offset.`
      });
    }
  }

  const event = new Event({
    code: req.body.code,
    title: req.body.title,
    description: req.body.description,
    format: req.body.format,
    capacity: req.body.capacity,
    fee: req.body.fee,
    openingAt,
    closingAt,
    organizer: req.user._id,
    isPublished: false
  });

  try {
    await event.validate();
  } catch (error) {
    if (error.name === "ValidationError") {
      return res.status(400).json({
        message: "Event data is invalid.",
        errors: getValidationErrors(error)
      });
    }

    return next(error);
  }

  if (
    !hasMinutePrecision(event.openingAt) ||
    !hasMinutePrecision(event.closingAt)
  ) {
    return res.status(400).json({
      message: "Opening and closing times must use one-minute precision."
    });
  }

  try {
    const festival = await Festival.findOne().select("firstDate").lean();
    if (!festival) {
      return res.status(409).json({
        message: "Festival dates must be configured before creating events."
      });
    }

    const firstDateMidnight = new Date(
      `${festival.firstDate}T00:00:00+05:00`
    );
    if (Number.isNaN(firstDateMidnight.getTime())) {
      return res.status(500).json({
        message: "The configured first festival date is invalid."
      });
    }

    if (event.closingAt >= firstDateMidnight) {
      return res.status(400).json({
        message: "Closing time must be before 00:00 on the first festival date."
      });
    }

    await event.save();
    return res.status(201).json({ event });
  } catch (error) {
    if (error.name === "ValidationError") {
      return res.status(400).json({
        message: "Event data is invalid.",
        errors: getValidationErrors(error)
      });
    }

    if (error.code === 11000) {
      return res.status(409).json({
        message: "An event with this code already exists."
      });
    }

    return next(error);
  }
};

export const editEvent = async (req, res, next) => {
  if (req.user.role !== "organizer") {
    return res.status(403).json({
      message: "Only organizers can edit events."
    });
  }

  if (!isObjectBody(req.body)) {
    return res.status(400).json({ message: "A JSON object is required." });
  }

  try {
    const event = await getOwnedEvent(req.params.code, req.user, res);
    if (!event) return;

    if (
      Object.prototype.hasOwnProperty.call(req.body, "code") &&
      (typeof req.body.code !== "string" ||
        req.body.code.trim().toUpperCase() !== event.code)
    ) {
      return res.status(400).json({ message: "Event codes cannot be changed." });
    }

    if (
      Object.prototype.hasOwnProperty.call(req.body, "organizer") ||
      Object.prototype.hasOwnProperty.call(req.body, "isPublished")
    ) {
      return res.status(400).json({
        message: "Event owner and publication state cannot be changed here."
      });
    }

    const unknownFields = Object.keys(req.body).filter(
      (field) => field !== "code" && !editableEventFields.includes(field)
    );
    if (unknownFields.length > 0) {
      return res.status(400).json({
        message: `Unsupported event fields: ${unknownFields.join(", ")}.`
      });
    }

    const festival = await getFestival();
    if (!festival) {
      return res.status(409).json({
        message: "Festival dates and clock must be configured first."
      });
    }

    const hasOpened =
      event.isPublished && festival.festivalClock >= event.openingAt;
    const allowedFields = hasOpened
      ? ["title", "description"]
      : editableEventFields;
    const restrictedFields = Object.keys(req.body).filter(
      (field) => field !== "code" && !allowedFields.includes(field)
    );

    if (restrictedFields.length > 0) {
      return res.status(409).json({
        message:
          "After a published event opens, only its title and description can be edited."
      });
    }

    const changes = Object.fromEntries(
      Object.entries(req.body).filter(
        ([field]) => field !== "code" && allowedFields.includes(field)
      )
    );
    if (Object.keys(changes).length === 0) {
      return res.status(400).json({
        message: "Provide at least one editable event field."
      });
    }

    for (const field of ["openingAt", "closingAt"]) {
      if (
        Object.prototype.hasOwnProperty.call(changes, field) &&
        (typeof changes[field] !== "string" ||
          !isValidDateTime(changes[field]))
      ) {
        return res.status(400).json({
          message: `${field} must be a valid ISO date-time with a timezone offset.`
        });
      }
    }

    const candidate = new Event({
      ...event.toObject(),
      ...changes,
      code: event.code,
      organizer: event.organizer,
      isPublished: event.isPublished
    });

    try {
      await candidate.validate();
    } catch (error) {
      if (error.name === "ValidationError") {
        return sendEventValidationError(res, error);
      }
      return next(error);
    }

    const festivalRuleError = getFestivalRuleError(candidate, festival);
    if (festivalRuleError) {
      return res.status(400).json({ message: festivalRuleError });
    }

    if (await hasTooManyPublishedCompetitions(candidate, festival)) {
      return res.status(409).json({
        message:
          "This change would create more than two overlapping published competitions for the organizer."
      });
    }

    event.set(changes);
    const conflict = allocationError(event, festival);
    if (conflict) return res.status(409).json({message: conflict});
    await saveEdit(event, festival);
    return res.status(200).json({ event });
  } catch (error) {
    if (error.name === "ValidationError") {
      return sendEventValidationError(res, error);
    }
    if (error.code === 11000) {
      return res.status(409).json({
        message: "An event with this code already exists."
      });
    }
    return next(error);
  }
};

export const publishEvent = async (req, res, next) => {
  if (req.user.role !== "organizer") {
    return res.status(403).json({
      message: "Only organizers can publish events."
    });
  }

  try {
    const event = await getOwnedEvent(req.params.code, req.user, res);
    if (!event) return;

    if (event.isPublished) {
      return res.status(409).json({ message: "Event is already published." });
    }

    const festival = await getFestival();
    if (!festival) {
      return res.status(409).json({
        message: "Festival dates and clock must be configured first."
      });
    }

    if (festival.festivalClock >= event.openingAt) {
      return res.status(409).json({
        message: "An event can be published only before its opening time."
      });
    }

    try {
      await event.validate();
    } catch (error) {
      if (error.name === "ValidationError") {
        return sendEventValidationError(res, error);
      }
      return next(error);
    }

    const festivalRuleError = getFestivalRuleError(event, festival);
    if (festivalRuleError) {
      return res.status(400).json({ message: festivalRuleError });
    }

    const candidate = new Event({
      ...event.toObject(),
      isPublished: true
    });
    if (await hasTooManyPublishedCompetitions(candidate, festival)) {
      return res.status(409).json({
        message:
          "This publication would create more than two overlapping published competitions for the organizer."
      });
    }

    const datesWereLocked = festival.datesLocked;
    let session;
    try {
      session = await mongoose.startSession();
      await session.withTransaction(async () => {
        await reserveRevision(festival, session);
        event.isPublished = true;
        await event.save({ session });

        if (!datesWereLocked) {
          festival.datesLocked = true;
          await festival.save({ session });
        }
      });
    } catch (error) {
      event.isPublished = false;
      festival.datesLocked = datesWereLocked;
      throw error;
    } finally {
      if (session) await session.endSession();
    }

    return res.status(200).json({ event });
  } catch (error) {
    if (error.name === "ValidationError") {
      return sendEventValidationError(res, error);
    }
    if (error.code === 11000) {
      return res.status(409).json({
        message: "An event with this code already exists."
      });
    }
    return next(error);
  }
};

export const unpublishEvent = async (req, res, next) => {
  if (req.user.role !== "organizer") {
    return res.status(403).json({
      message: "Only organizers can unpublish events."
    });
  }

  try {
    const event = await getOwnedEvent(req.params.code, req.user, res);
    if (!event) return;

    if (!event.isPublished) {
      return res.status(409).json({ message: "Event is not published." });
    }

    const festival = await getFestival();
    if (!festival) {
      return res.status(409).json({
        message: "Festival clock must be configured first."
      });
    }

    if (festival.festivalClock >= event.openingAt) {
      return res.status(409).json({
        message: "An event can be unpublished only before its opening time."
      });
    }

    event.isPublished = false;
    const conflict = allocationError(event, festival);
    if (conflict) return res.status(409).json({message: conflict});
    await saveEdit(event, festival);
    return res.status(200).json({ event });
  } catch (error) {
    if (error.name === "ValidationError") {
      return sendEventValidationError(res, error);
    }
    return next(error);
  }
};
