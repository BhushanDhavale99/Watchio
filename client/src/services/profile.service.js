import { apiRequest } from '@/lib/apiClient'

export const profileService = {
  getMyProfile: async () => (await apiRequest('/profile')).data,
  updateMyProfile: async (updates) =>
    (await apiRequest('/profile', { method: 'PATCH', body: JSON.stringify(updates) })).data
}
