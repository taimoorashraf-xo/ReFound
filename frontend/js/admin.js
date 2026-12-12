// frontend/js/admin.js
// Administrator dashboard: live aggregation statistics, claim review,
// report moderation, and the user list. All actions call the admin API.

(function () {
  const API = window.RefoundApi
  const UI = window.RefoundUI

  document.addEventListener('DOMContentLoaded', () => {
    const root = document.querySelector('[data-admin-dashboard]')
    if (!root) return

    const state = {
      claims: { page: 1, status: 'pending' },
      reports: { page: 1, status: '', search: '' },
      users: { page: 1 },
    }

    const elements = {
      claimsBody: document.querySelector('[data-admin-claims]'),
      claimsCount: document.querySelector('[data-admin-claims-count]'),
      claimsPagination: document.querySelector('[data-admin-claims-pagination]'),
      claimsFilter: document.querySelector('[data-admin-claim-status]'),
      reportsBody: document.querySelector('[data-admin-reports]'),
      reportsPagination: document.querySelector('[data-admin-reports-pagination]'),
      reportsFilter: document.querySelector('[data-admin-report-status]'),
      reportsSearch: document.querySelector('[data-admin-report-search]'),
      usersBody: document.querySelector('[data-admin-users]'),
      usersPagination: document.querySelector('[data-admin-users-pagination]'),
      categoryBody: document.querySelector('[data-category-stats]'),
      refresh: document.querySelector('[data-admin-refresh]'),
    }

    if (elements.claimsFilter) {
      elements.claimsFilter.value = state.claims.status
    }

    function setStat(key, value) {
      document.querySelectorAll(`[data-stat-value="${key}"]`).forEach((element) => {
        element.textContent = value
      })
    }

    function loadingRow(body, columns) {
      if (!body) return
      body.innerHTML = `<tr><td colspan="${columns}"><p class="empty-state">Loading...</p></td></tr>`
    }

    function errorRow(body, columns, message) {
      if (!body) return
      body.innerHTML = `<tr><td colspan="${columns}"><p class="empty-state">${UI.escapeHtml(
        message
      )}</p></td></tr>`
    }

    // -----------------------------------------------------------------------
    // Statistics
    // -----------------------------------------------------------------------

    async function loadStats() {
      try {
        const response = await API.admin.stats()
        const data = response.data

        setStat('totalReports', data.recovery.total)
        setStat('activeItems', data.recovery.active)
        setStat('claimedItems', data.recovery.claimed)
        setStat('recoveredItems', data.recovery.recovered)
        setStat('pendingClaims', data.pendingClaims)
        setStat('recoveryRate', `${(data.recovery.recoveryRate * 100).toFixed(1)}%`)
        setStat(
          'totalUsers',
          data.userCounts.reduce((sum, row) => sum + row.count, 0)
        )

        if (elements.categoryBody) {
          elements.categoryBody.innerHTML = data.categoryRecovery
            .map(
              (row) => `
                <tr>
                  <td>${UI.escapeHtml(UI.categoryLabel(row.category))}</td>
                  <td>${row.total}</td>
                  <td>${row.recovered}</td>
                  <td>${(row.recoveryRate * 100).toFixed(1)}%</td>
                </tr>
              `
            )
            .join('')
        }
      } catch (error) {
        UI.toast(error.message, 'error')
      }
    }

    // -----------------------------------------------------------------------
    // Claims
    // -----------------------------------------------------------------------

    async function loadClaims() {
      if (!elements.claimsBody) return
      loadingRow(elements.claimsBody, 5)

      try {
        const response = await API.admin.claims({
          status: state.claims.status || undefined,
          page: state.claims.page,
          limit: 10,
        })

        if (response.data.length === 0) {
          elements.claimsBody.innerHTML = `<tr><td colspan="5"><p class="empty-state">No ${
            state.claims.status || ''
          } claims.</p></td></tr>`
        } else {
          elements.claimsBody.innerHTML = response.data
            .map(
              (claim) => `
                <tr>
                  <td>
                    <a href="item-details.html?id=${encodeURIComponent(claim.item._id)}">${UI.escapeHtml(
                      claim.item.itemName
                    )}</a>
                    <div class="muted">${UI.escapeHtml(
                      UI.categoryLabel(claim.item.category)
                    )} &middot; ${UI.escapeHtml(claim.item.location)}</div>
                  </td>
                  <td>
                    ${UI.escapeHtml(claim.claimant.name)}
                    <div class="muted">${UI.escapeHtml(claim.claimant.email)}</div>
                  </td>
                  <td>${UI.statusBadge(claim.status)}</td>
                  <td>${UI.formatDate(claim.createdAt)}</td>
                  <td class="table-actions">
                    ${
                      claim.status === 'pending'
                        ? `<button class="btn btn-primary btn-sm" type="button" data-approve-claim="${claim._id}">Approve</button>
                           <button class="btn btn-secondary btn-sm" type="button" data-reject-claim="${claim._id}">Reject</button>`
                        : '&mdash;'
                    }
                  </td>
                </tr>
              `
            )
            .join('')
        }

        if (elements.claimsCount) {
          elements.claimsCount.textContent = `${response.pagination.totalItems} ${
            state.claims.status || ''
          } claim${response.pagination.totalItems === 1 ? '' : 's'}`
        }

        UI.renderPagination(elements.claimsPagination, response.pagination, (page) => {
          state.claims.page = page
          loadClaims()
        })
      } catch (error) {
        errorRow(elements.claimsBody, 5, error.message)
      }
    }

    if (elements.claimsBody) {
      elements.claimsBody.addEventListener('click', async (event) => {
        const approve = event.target.closest('[data-approve-claim]')
        const reject = event.target.closest('[data-reject-claim]')
        const button = approve || reject
        if (!button) return

        const claimId = approve
          ? approve.dataset.approveClaim
          : reject.dataset.rejectClaim

        const confirmed = window.confirm(
          approve
            ? 'Approve this claim? The item will be marked recovered and other pending claims rejected.'
            : 'Reject this claim? The item becomes available again if no other claim holds it.'
        )
        if (!confirmed) return

        UI.setBusy(button, true, approve ? 'Approving...' : 'Rejecting...')

        try {
          const response = approve
            ? await API.admin.approveClaim(claimId)
            : await API.admin.rejectClaim(claimId)
          UI.toast(response.message || 'Claim updated', 'success')
          await Promise.all([loadClaims(), loadStats(), loadReports()])
        } catch (error) {
          UI.toast(error.message, 'error')
        } finally {
          UI.setBusy(button, false)
        }
      })
    }

    if (elements.claimsFilter) {
      elements.claimsFilter.addEventListener('change', () => {
        state.claims.status = elements.claimsFilter.value
        state.claims.page = 1
        loadClaims()
      })
    }

    // -----------------------------------------------------------------------
    // Reports
    // -----------------------------------------------------------------------

    async function loadReports() {
      if (!elements.reportsBody) return
      loadingRow(elements.reportsBody, 6)

      try {
        const response = await API.admin.reports({
          status: state.reports.status || undefined,
          search: state.reports.search || undefined,
          page: state.reports.page,
          limit: 10,
        })

        if (response.data.length === 0) {
          elements.reportsBody.innerHTML =
            '<tr><td colspan="6"><p class="empty-state">No reports match these filters.</p></td></tr>'
        } else {
          elements.reportsBody.innerHTML = response.data
            .map(
              (item) => `
                <tr>
                  <td>
                    <a href="item-details.html?id=${encodeURIComponent(item._id)}">${UI.escapeHtml(
                      item.itemName
                    )}</a>
                    <div class="muted">${UI.escapeHtml(item.location)}</div>
                  </td>
                  <td>${UI.typeBadge(item.type)}</td>
                  <td>
                    <select class="input" data-report-status="${item._id}" aria-label="Status for ${UI.escapeHtml(
                      item.itemName
                    )}">
                      ${['active', 'claimed', 'recovered']
                        .map(
                          (status) =>
                            `<option value="${status}" ${
                              item.status === status ? 'selected' : ''
                            }>${status}</option>`
                        )
                        .join('')}
                    </select>
                  </td>
                  <td>${
                    item.reporter
                      ? `${UI.escapeHtml(item.reporter.name)}<div class="muted">${UI.escapeHtml(
                          item.reporter.email
                        )}</div>`
                      : 'Unknown'
                  }</td>
                  <td>${item.claimCount}</td>
                  <td class="table-actions">
                    <button class="btn btn-secondary btn-sm" type="button" data-save-report="${
                      item._id
                    }">Save</button>
                    <button class="btn btn-danger btn-sm" type="button" data-delete-report="${
                      item._id
                    }">Delete</button>
                  </td>
                </tr>
              `
            )
            .join('')
        }

        UI.renderPagination(elements.reportsPagination, response.pagination, (page) => {
          state.reports.page = page
          loadReports()
        })
      } catch (error) {
        errorRow(elements.reportsBody, 6, error.message)
      }
    }

    if (elements.reportsBody) {
      elements.reportsBody.addEventListener('click', async (event) => {
        const saveButton = event.target.closest('[data-save-report]')
        const deleteButton = event.target.closest('[data-delete-report]')

        if (saveButton) {
          const itemId = saveButton.dataset.saveReport
          const select = elements.reportsBody.querySelector(`[data-report-status="${itemId}"]`)
          if (!select) return

          UI.setBusy(saveButton, true, 'Saving...')
          try {
            const response = await API.admin.setReportStatus(itemId, select.value)
            UI.toast(response.message || 'Report updated', 'success')
            await Promise.all([loadReports(), loadStats()])
          } catch (error) {
            UI.toast(error.message, 'error')
            UI.setBusy(saveButton, false)
          }
          return
        }

        if (deleteButton) {
          const itemId = deleteButton.dataset.deleteReport
          const confirmed = window.confirm(
            'Delete this report and all of its claims? This cannot be undone.'
          )
          if (!confirmed) return

          UI.setBusy(deleteButton, true, 'Deleting...')
          try {
            const response = await API.admin.deleteReport(itemId)
            UI.toast(
              `Report deleted (${response.data.deletedClaims} claims removed)`,
              'success'
            )
            await Promise.all([loadReports(), loadStats(), loadClaims()])
          } catch (error) {
            UI.toast(error.message, 'error')
            UI.setBusy(deleteButton, false)
          }
        }
      })
    }

    if (elements.reportsFilter) {
      elements.reportsFilter.addEventListener('change', () => {
        state.reports.status = elements.reportsFilter.value
        state.reports.page = 1
        loadReports()
      })
    }

    if (elements.reportsSearch) {
      let timer = null
      elements.reportsSearch.addEventListener('input', () => {
        window.clearTimeout(timer)
        timer = window.setTimeout(() => {
          state.reports.search = elements.reportsSearch.value.trim()
          state.reports.page = 1
          loadReports()
        }, 350)
      })
    }

    // -----------------------------------------------------------------------
    // Users
    // -----------------------------------------------------------------------

    async function loadUsers() {
      if (!elements.usersBody) return
      loadingRow(elements.usersBody, 4)

      try {
        const response = await API.admin.users({
          page: state.users.page,
          limit: 10,
        })

        elements.usersBody.innerHTML = response.data
          .map(
            (user) => `
              <tr>
                <td>${UI.escapeHtml(user.name)}</td>
                <td>${UI.escapeHtml(user.email)}</td>
                <td><span class="badge badge-role-${user.role}">${user.role}</span></td>
                <td>${UI.formatDate(user.createdAt)}</td>
              </tr>
            `
          )
          .join('')

        UI.renderPagination(elements.usersPagination, response.pagination, (page) => {
          state.users.page = page
          loadUsers()
        })
      } catch (error) {
        errorRow(elements.usersBody, 4, error.message)
      }
    }

    // -----------------------------------------------------------------------
    // Refresh
    // -----------------------------------------------------------------------

    async function loadAll() {
      await Promise.all([loadStats(), loadClaims(), loadReports(), loadUsers()])
    }

    if (elements.refresh) {
      elements.refresh.addEventListener('click', async () => {
        const original = elements.refresh.textContent
        UI.setBusy(elements.refresh, true, 'Refreshing...')
        await loadAll()
        UI.setBusy(elements.refresh, false)
        elements.refresh.textContent = original
        UI.toast('Dashboard refreshed', 'success')
      })
    }

    loadAll()
  })
})()
