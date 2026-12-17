const requireAdmin = (req, res, next) => {
  if (req.user && req.user.role === "admin") {
    return next();
  }

  return res.status(403).json({
    message: "Only admins can access this endpoint."
  });
};

export default requireAdmin;
