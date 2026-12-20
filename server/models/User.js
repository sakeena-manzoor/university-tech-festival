
import mongoose from "mongoose";
import bcrypt from "bcryptjs";

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true
    },

    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      match: [
        /^[^.\s@]+(?:\.[^.\s@]+)*@[^\s@.]+(?:\.[^\s@.]+)+$/,
        "Please provide a valid email address."
      ]
    },

    password: {
      type: String,
      required: true,
      minlength: 8
    },

    university: {
      type: String,
      trim: true,
      required: function () {
        return this.role === "participant";
      }
    },

    division: {
      type: String,
      enum: ["A", "B", "C"],
      required: function () {
        return this.role === "participant";
      }
    },

    role: {
      type: String,
      enum: ["participant", "organizer", "judge", "admin"],
      default: "participant",
      required: true
    }
  },
  { timestamps: true }
);

// Hash password before saving
userSchema.pre("save", async function () {
  if (!this.isModified("password")) return;

  this.password = await bcrypt.hash(this.password, 10);
});

// Compare login password
userSchema.methods.comparePassword = async function (password) {
  return bcrypt.compare(password, this.password);
};

userSchema.index({ role: 1, name: 1 });
const User = mongoose.model("User", userSchema);

export default User;
