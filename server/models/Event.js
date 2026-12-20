
import mongoose from "mongoose";

const eventSchema = new mongoose.Schema(
  {
    code: {
      type: String,
      required: true,
      unique: true,
      immutable: true,
      uppercase: true,
      trim: true,
      match: /^[A-Z0-9]+$/
    },

    title: {
      type: String,
      required: true,
      trim: true,
      validate: {
        validator: (value) => value.trim().length > 0,
        message: "Title cannot be empty."
      }
    },

    description: {
      type: String,
      required: true,
      trim: true,
      validate: {
        validator: (value) => value.trim().length > 0,
        message: "Description cannot be empty."
      }
    },

    format: {
      type: String,
      enum: ["Workshop", "Competition"],
      required: true
    },

    capacity: {
      type: Number,
      required: true,
      min: 1,
      max: 26,
      validate: Number.isInteger
    },

    registrationCount: {
      type: Number,
      min: 0,
      default: 0,
      validate: Number.isInteger,
      select: false
    },

    fee: {
      type: Number,
      required: true,
      min: 0,
      max: 6000,
      validate: Number.isInteger
    },

    openingAt: {
      type: Date,
      required: true
    },

    closingAt: {
      type: Date,
      required: true
    },

    organizer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true
    },

    isPublished: {
      type: Boolean,
      default: false
    }
  },
  {
    timestamps: true,
    optimisticConcurrency: true,
    toJSON: {
      transform: (document, result) => {
        delete result.registrationCount;
        return result;
      }
    }
  }
);

// Opening must be before closing
eventSchema.pre("validate", function () {
  if (
    this.openingAt &&
    this.closingAt &&
    this.openingAt >= this.closingAt
  ) {
    this.invalidate(
      "closingAt",
      "Closing time must be after opening time."
    );
  }
});

eventSchema.index({ isPublished: 1, organizer: 1, format: 1 });
eventSchema.index({ organizer: 1, code: 1 });
const Event = mongoose.model("Event", eventSchema);

export default Event;
