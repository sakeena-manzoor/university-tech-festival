import mongoose from "mongoose";

export const FESTIVAL_TIME_ZONE = "Asia/Karachi";
export const FESTIVAL_DURATION_DAYS = 3;

const festivalSchema = new mongoose.Schema({
  book: { type: mongoose.Schema.Types.Mixed, select: false },
  revision: { type: Number, select: false },
  singletonKey: {
    type: String,
    required: true,
    default: "university-technology-festival",
    enum: ["university-technology-festival"],
    immutable: true,
    unique: true
  },

  title: {
    type: String,
    required: true,
    trim: true
  },

  // Store the Pakistan-local calendar date without a timezone conversion.
  firstDate: {
    type: String,
    required: true,
    validate: {
      validator: (value) => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;

        const date = new Date(`${value}T00:00:00.000Z`);
        return (
          !Number.isNaN(date.getTime()) &&
          date.toISOString().slice(0, 10) === value
        );
      },
      message: "First festival date must be a valid YYYY-MM-DD date."
    }
  },

  // This Date represents an instant; display and interpret it in Asia/Karachi.
  festivalClock: {
    type: Date,
    required: true,
    validate: {
      validator: (value) =>
        value.getSeconds() === 0 && value.getMilliseconds() === 0,
      message: "Festival clock must have one-minute precision."
    }
  },

  datesLocked: {
    type: Boolean,
    required: true,
    default: false
  }
});

const Festival = mongoose.model("Festival", festivalSchema);

export default Festival;
