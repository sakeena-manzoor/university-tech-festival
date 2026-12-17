export const getEventState = (event, festivalClock) => {
  if (!event.isPublished) return "Draft";
  if (festivalClock < event.openingAt) return "Upcoming";
  if (festivalClock < event.closingAt) return "Open";
  return "Closed";
};
