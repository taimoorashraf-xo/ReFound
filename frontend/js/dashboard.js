// frontend/js/dashboard.js
// Student dashboard: counts from /items/mine and /claims/mine summaries, plus
// recent reports and claims.

(function () {
  const API = window.RefoundApi
  const UI = window.RefoundUI

  document.addEventListener('DOMContentLoaded', async () => {
    const statRoot = document.querySelector('[data-dashboard]')
    if (!statRoot) return

    if (new URLSearchParams(window.location.search).get('denied')) {
      UI.toast('Administrator access is required for that page.', 'error')
    }

    const reportsContainer = document.querySelector('[data-recent-reports]')
    const claimsContainer = document.querySelector('[data-recent-claims]')

    try {
      const [itemsResponse, claimsResponse] = await Promise.all([
        API.items.mine({ limit: 5 }),
        API.claims.mine({ limit: 5 }),
      ])

      const itemSummary = itemsResponse.summary
      const claimSummary = claimsResponse.summary

      setStat('lost', itemSummary.lost)
      setStat('found', itemSummary.found)
      setStat('pendingClaims', claimSummary.pending)
      setStat('recovered', itemSummary.recovered)
      setStat('totalReports', itemSummary.total)
      setStat('totalClaims', claimSummary.total)

      renderReports(reportsContainer, itemsResponse.data)
      renderClaims(claimsContainer, claimsResponse.data)
    } catch (error) {
      UI.toast(error.message, 'error')
      if (reportsContainer) {
        reportsContainer.innerHTML = `<p class="empty-state">${UI.escapeHtml(
          error.message
        )}</p>`
      }
    }

    function setStat(key, value) {
      document.querySelectorAll(`[data-stat-value="${key}"]`).forEach((element) => {
        element.textContent = value
      })
    }

    function renderReports(container, items) {
      if (!container) return

      if (items.length === 0) {
        UI.emptyState(
          container,
          'No reports yet',
          'Report a lost or found item to get started.',
          '<a class="btn btn-primary" href="report-item.html">Report an item</a>'
        )
        return
      }

      container.innerHTML = `
        <div class="table-wrap">
          <table>
            <thead>
              <tr><th>Item</th><th>Type</th><th>Status</th><th>Reported</th></tr>
            </thead>
            <tbody>
              ${items
                .map(
                  (item) => `
                    <tr>
                      <td><a href="item-details.html?id=${encodeURIComponent(item._id)}">${UI.escapeHtml(
                        item.itemName
                      )}</a></td>
                      <td>${UI.typeBadge(item.type)}</td>
                      <td>${UI.statusBadge(item.status)}</td>
                      <td>${UI.formatDate(item.date)}</td>
                    </tr>
                  `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      `
    }

    function renderClaims(container, claims) {
      if (!container) return

      if (claims.length === 0) {
        UI.emptyState(
          container,
          'No claims yet',
          'Claims you submit for found items will appear here.',
          '<a class="btn btn-secondary" href="found-items.html">Browse found items</a>'
        )
        return
      }

      container.innerHTML = `
        <div class="table-wrap">
          <table>
            <thead>
              <tr><th>Item</th><th>Status</th><th>Submitted</th></tr>
            </thead>
            <tbody>
              ${claims
                .map(
                  (claim) => `
                    <tr>
                      <td>${
                        claim.item
                          ? `<a href="item-details.html?id=${encodeURIComponent(
                              claim.item._id
                            )}">${UI.escapeHtml(claim.item.itemName)}</a>`
                          : 'Item removed'
                      }</td>
                      <td>${UI.statusBadge(claim.status)}</td>
                      <td>${UI.formatDate(claim.createdAt)}</td>
                    </tr>
                  `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      `
    }
  })
})()
