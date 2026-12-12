// api.js - all frontend requests to the ReFound backend.
// Endpoint-specific helpers (auth, items, claims, admin) will be added later.
// Nothing business-related is implemented at this setup stage.

const API_BASE_URL = window.REFOUND_API_URL || 'http://localhost:5000/api'

async function request(path, options = {}) {
  try {
    const response = await fetch(`${API_BASE_URL}${path}`, {
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
      ...options,
    })

    const data = await response.json().catch(() => null)

    if (!response.ok) {
      const message = (data && data.message) || `Request failed (${response.status})`
      throw new Error(message)
    }

    return data
  } catch (error) {
    throw new Error(error.message || 'Unable to reach the backend.')
  }
}

// Shared namespace used by auth.js, items.js, claims.js, and admin.js.
window.RefoundApi = {
  baseUrl: API_BASE_URL,
  request,
}
