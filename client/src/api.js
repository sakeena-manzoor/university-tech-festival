export const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL?.replace(/\/+$/, "") ||
  (import.meta.env.DEV ? "http://localhost:5000" : "");
export const AUTH_TOKEN_KEY = "utf.auth.token";

export const getStoredToken = () => window.localStorage.getItem(AUTH_TOKEN_KEY);

export const getApiErrorMessage = (error) => {
  const fieldErrors = error.details
    ? Object.values(error.details).filter((message) => typeof message === "string")
    : [];

  return fieldErrors.length > 0
    ? `${error.message} ${fieldErrors.join(" ")}`
    : error.message;
};

export async function apiRequest(
  path,
  { method = "GET", body, token = getStoredToken(), signal } = {}
) {
  const headers = {
    Accept: "application/json",
    "Content-Type": "application/json"
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal
    });
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new Error(
      `Could not connect to the API at ${API_BASE_URL}. Make sure the server is running.`,
      { cause: error }
    );
  }

  let data;
  try {
    data = await response.json();
  } catch (error) {
    throw new Error("The API returned an invalid JSON response.", {
      cause: error
    });
  }

  if (!response.ok) {
    const error = new Error(
      typeof data.message === "string"
        ? data.message
        : `The request failed with status ${response.status}.`
    );
    error.status = response.status;
    error.details = data.errors;
    throw error;
  }

  return data;
}
