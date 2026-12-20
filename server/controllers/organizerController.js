import Event from "../models/Event.js";
import Festival from "../models/Festival.js";
import { getEventState } from "../utils/eventState.js";

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const getFestivalClock = async (res) => {
  const festival = await Festival.findOne()
    .select("festivalClock +book")
    .lean();

  if (!festival) {
    res.status(409).json({ message: "Festival clock is not configured." });
    return null;
  }

  const festivalClock = new Date(festival.festivalClock);
  if (Number.isNaN(festivalClock.getTime())) {
    res.status(500).json({ message: "The configured festival clock is invalid." });
    return null;
  }

  return { festivalClock, canceled: new Set(festival.book?.program?.filter(p=>p.canceled).map(p=>p.code)) };
};

const getOrganizerEvents = async (organizerId, search) => {
  const filter = { organizer: organizerId };
  if (search) {
    const searchPattern = new RegExp(escapeRegex(search), "i");
    filter.$or = [{ title: searchPattern }, { code: searchPattern }];
  }

  return Event.find(filter)
    .select(
      "code title description format capacity fee openingAt closingAt isPublished createdAt updatedAt"
    )
    .sort({ code: 1 })
    .lean();
};

const toManagedEvent = (event, festivalClock) => ({
  id: event._id.toString(),
  code: event.code,
  title: event.title,
  description: event.description,
  format: event.format,
  capacity: event.capacity,
  fee: event.fee,
  openingAt: event.openingAt,
  closingAt: event.closingAt,
  isPublished: event.isPublished,
  state: getEventState(event, festivalClock),
  createdAt: event.createdAt,
  updatedAt: event.updatedAt
});

export const getOrganizerDashboard = async (req, res, next) => {
  try {
    const info = await getFestivalClock(res);
    if (!info) return;
    const {festivalClock, canceled}=info;

    const events = await Event.find({ organizer: req.user._id })
      .select("code openingAt closingAt isPublished")
      .lean();
    const counts = {
      Draft: 0,
      Upcoming: 0,
      Open: 0,
      Closed: 0
    };

    for (const event of events) {
      counts[canceled.has(event.code)?"Closed":getEventState(event, festivalClock)] += 1;
    }

    return res.status(200).json({
      counts,
      festivalClock: festivalClock.toISOString()
    });
  } catch (error) {
    return next(error);
  }
};

export const listOrganizerEvents = async (req, res, next) => {
  if (
    Object.prototype.hasOwnProperty.call(req.query, "search") &&
    typeof req.query.search !== "string"
  ) {
    return res.status(400).json({ message: "Search must be a text value." });
  }

  try {
    const info = await getFestivalClock(res);
    if (!info) return;
    const {festivalClock, canceled}=info;

    const search =
      typeof req.query.search === "string" ? req.query.search.trim() : "";
    const events = await getOrganizerEvents(req.user._id, search);

    return res.status(200).json({
      events: events.map((event) => ({...toManagedEvent(event, festivalClock),...(canceled.has(event.code)?{state:"Canceled"}:{})}))
    });
  } catch (error) {
    return next(error);
  }
};
