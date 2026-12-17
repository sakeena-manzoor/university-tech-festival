export const formatPakistanDateTime = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Time unavailable";

  return `${new Intl.DateTimeFormat("en-PK", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Karachi"
  }).format(date)} PKT`;
};

export const formatPakistanDate = (value) => {
  const date = new Date(`${value}T00:00:00+05:00`);
  if (Number.isNaN(date.getTime())) return "Date unavailable";

  return new Intl.DateTimeFormat("en-PK", {
    dateStyle: "long",
    timeZone: "Asia/Karachi"
  }).format(date);
};

export const formatPkrFee = (fee) => {
  if (!Number.isFinite(fee)) return "Fee unavailable";
  if (fee === 0) return "Free";
  return `PKR ${new Intl.NumberFormat("en-PK").format(fee)}`;
};
