import Event from "../models/Event.js";
import Festival from "../models/Festival.js";
import { getEventState } from "../utils/eventState.js";

export const getAdminEventCounts = async (req, res, next) => {
  try {
    const festival = await Festival.findOne()
      .select("festivalClock")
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

    const events = await Event.find({})
      .select("openingAt closingAt isPublished")
      .lean();
    const counts = {
      Draft: 0,
      Upcoming: 0,
      Open: 0,
      Closed: 0
    };

    for (const event of events) {
      counts[getEventState(event, festivalClock)] += 1;
    }

    return res.status(200).json({
      counts,
      festivalClock: festivalClock.toISOString()
    });
  } catch (error) {
    return next(error);
  }
};
