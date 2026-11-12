import mongoose from 'mongoose';
import { registerGlobalPlugins } from '../db.js';

registerGlobalPlugins();

/**
 * The 4-digit lock on the System Settings page (one document per school). Only a salted hash of
 * the PIN is kept, never the PIN itself. Wrong tries are counted so the PIN cannot be guessed.
 */
const lockSchema = new mongoose.Schema(
  {
    salt: { type: String, required: true },
    hash: { type: String, required: true },
    failedTries: { type: Number, default: 0 },
    lockedUntil: { type: Date },
    changedByName: String,
  },
  { timestamps: true },
);
lockSchema.index({ tenantId: 1 }, { unique: true });

export const SettingsLock =
  mongoose.models.SettingsLock ?? mongoose.model('SettingsLock', lockSchema);
