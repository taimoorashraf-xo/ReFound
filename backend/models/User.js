const mongoose = require('mongoose')

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 100,
    },
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 254,
      match: [EMAIL_PATTERN, 'Email must be a valid address'],
    },
    passwordHash: {
      type: String,
      required: true,
      minlength: 20,
      maxlength: 100,
    },
    role: {
      type: String,
      required: true,
      enum: ['student', 'admin'],
      default: 'student',
    },
  },
  {
    timestamps: true,
    versionKey: false,
    collection: 'users',
  }
)

module.exports = mongoose.models.User || mongoose.model('User', userSchema)
