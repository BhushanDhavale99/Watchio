import { profileService } from '../services/profile.service.js'
import { validateProfileUpdatePayload } from '../validators/profile.validator.js'

export const profileController = {
  async getMe(req, res, next) {
    try {
      const profile = await profileService.getOwnProfile(req.supabase, req.user.id)
      res.status(200).json({ ok: true, data: profile })
    } catch (err) {
      next(err)
    }
  },

  async updateMe(req, res, next) {
    try {
      const updates = validateProfileUpdatePayload(req.body)
      const updated = await profileService.updateOwnProfile(
        req.supabase,
        req.user.id,
        updates
      )
      res.status(200).json({ ok: true, data: updated })
    } catch (err) {
      next(err)
    }
  }
}
