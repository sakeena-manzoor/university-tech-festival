const getStatusCode = (error) => {
  for (const statusCode of [error.statusCode, error.status]) {
    if (
      Number.isInteger(statusCode) &&
      statusCode >= 400 &&
      statusCode <= 599
    ) {
      return statusCode;
    }
  }
  return 500;
};

export const apiNotFoundHandler = (req, res) =>
  res.status(404).json({ message: "API endpoint not found." });

export const apiErrorHandler = (error, req, res, next) => {
  if (res.headersSent) return next(error);

  const statusCode = getStatusCode(error);
  let message = "Request could not be processed.";

  if (error.type === "entity.parse.failed") {
    message = "Request body must be valid JSON.";
  } else if (error.type === "entity.too.large") {
    message = "Request body is too large.";
  } else if (statusCode === 503) {
    message = "Service temporarily unavailable.";
  } else if (statusCode >= 500) {
    message = "Internal server error.";
    console.error("API request failed", {
      method: req.method,
      path: req.path,
      statusCode,
      errorName: typeof error.name === "string" ? error.name : "Error"
    });
  }

  return res.status(statusCode).json({ message });
};
