const requireOrganizer = (req, res, next) => {
  if (req.user && req.user.role === "organizer") {
    return next();
  }

  return res.status(403).json({
    message: "Only organizers can access these endpoints."
  });
};

export default requireOrganizer;
