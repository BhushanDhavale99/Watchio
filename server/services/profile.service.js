import { notFoundError } from '../utils/httpError.js'

export const profileService = {
  async getOwnProfile(supabase, userId) {
    const { data, error } = await supabase
      .from('profiles')
      .select('id, username, avatar_url, created_at, updated_at')
      .eq('id', userId)
      .maybeSingle()

    if (error) throw error
    if (!data) throw notFoundError('User profile not found.')
    return data
  },

  async updateOwnProfile(supabase, userId, updates) {
    const { data, error } = await supabase
      .from('profiles')
      .update(updates)
      .eq('id', userId)
      .select('id, username, avatar_url, created_at, updated_at')
      .single()

    if (error) throw error
    return data
  }
}
