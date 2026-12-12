// frontend/js/items.js
// Listing pages (lost/found), the report form, and the item details page.
// All data comes from the real API; there is no mock data in this file.

(function () {
  const API = window.RefoundApi
  const UI = window.RefoundUI

  const PAGE_SIZE = 9

  document.addEventListener('DOMContentLoaded', () => {
    const listing = document.querySelector('[data-items-list]')
    if (listing) initListing(listing)

    const reportForm = document.getElementById('report-form')
    if (reportForm) initReportForm(reportForm)

    const details = document.querySelector('[data-item-details]')
    if (details) initItemDetails(details)
  })

  // -------------------------------------------------------------------------
  // Listing pages
  // -------------------------------------------------------------------------

  function initListing(container) {
    const type = container.dataset.type || 'lost'
    const form = document.getElementById('items-filter-form')
    const summary = document.querySelector('[data-result-summary]')
    const pagination = document.querySelector('[data-pagination]')
    const resetButton = document.querySelector('[data-reset-filters]')

    const params = new URLSearchParams(window.location.search)
    const state = {
      page: Number(params.get('page')) || 1,
      search: params.get('search') || '',
      category: params.get('category') || '',
      status: params.get('status') || 'active',
    }

    if (form) {
      form.search.value = state.search
      form.category.value = state.category
      form.status.value = state.status
    }

    function syncUrl() {
      const next = new URLSearchParams()
      if (state.search) next.set('search', state.search)
      if (state.category) next.set('category', state.category)
      if (state.status && state.status !== 'active') next.set('status', state.status)
      if (state.page > 1) next.set('page', String(state.page))
      const query = next.toString()
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${query ? `?${query}` : ''}`
      )
    }

    async function load(page) {
      state.page = Math.max(1, Number(page) || 1)
      syncUrl()
      container.innerHTML = '<p class="empty-state">Loading reports...</p>'
      if (summary) summary.textContent = ''

      try {
        const response = await API.items.list({
          type,
          status: state.status || undefined,
          category: state.category || undefined,
          search: state.search || undefined,
          page: state.page,
          limit: PAGE_SIZE,
        })

        const items = response.data
        const meta = response.pagination

        if (items.length === 0) {
          UI.emptyState(
            container,
            `No ${type} items found`,
            state.search
              ? 'Try a different search term or clear the filters.'
              : 'No reports match these filters yet.',
            `<a class="btn btn-primary" href="report-item.html?type=${type}">Report an item</a>`
          )
        } else {
          container.innerHTML = items.map(UI.renderItemCard).join('')
        }

        if (summary) {
          const start = (meta.page - 1) * meta.limit + 1
          const end = Math.min(meta.page * meta.limit, meta.totalItems)
          summary.textContent = `${start}-${end} of ${meta.totalItems} ${type} reports`
        }

        UI.renderPagination(pagination, meta, (nextPage) => load(nextPage))
      } catch (error) {
        container.innerHTML = `<p class="empty-state">${UI.escapeHtml(error.message)}</p>`
        if (error.status === 400) {
          UI.toast(error.message, 'error')
        }
      }
    }

    if (form) {
      form.addEventListener('submit', (event) => {
        event.preventDefault()
        state.search = form.search.value.trim()
        state.category = form.category.value
        state.status = form.status.value
        load(1)
      })
    }

    if (resetButton) {
      resetButton.addEventListener('click', () => {
        state.search = ''
        state.category = ''
        state.status = 'active'
        if (form) {
          form.search.value = ''
          form.category.value = ''
          form.status.value = 'active'
        }
        load(1)
      })
    }

    load(state.page)
  }

  // -------------------------------------------------------------------------
  // Report item form
  // -------------------------------------------------------------------------

  function initReportForm(form) {
    const message = form.querySelector('[data-form-message]')
    const submit = form.querySelector('button[type="submit"]')
    const dateInput = form.querySelector('input[name="date"]')
    const typeSelect = form.querySelector('select[name="type"]')

    const today = new Date().toISOString().slice(0, 10)
    if (dateInput) {
      dateInput.max = today
      if (!dateInput.value) dateInput.value = today
    }

    const requestedType = new URLSearchParams(window.location.search).get('type')
    if (typeSelect && ['lost', 'found'].includes(requestedType)) {
      typeSelect.value = requestedType
    }

    form.addEventListener('submit', async (event) => {
      event.preventDefault()
      UI.showFormMessage(message, '')

      const payload = {
        type: form.type.value,
        itemName: form.itemName.value.trim(),
        category: form.category.value,
        location: form.location.value.trim(),
        date: form.date.value,
        description: form.description.value.trim(),
        imageUrl: form.imageUrl.value.trim() || undefined,
      }

      if (payload.itemName.length < 3) {
        UI.showFormMessage(message, 'Enter an item name of at least 3 characters.')
        return
      }
      if (payload.description.length < 10) {
        UI.showFormMessage(message, 'Describe the item in at least 10 characters.')
        return
      }
      if (payload.location.length < 2) {
        UI.showFormMessage(message, 'Enter the location where it was lost or found.')
        return
      }

      UI.setBusy(submit, true, 'Submitting...')

      try {
        const response = await API.items.create(payload)
        UI.toast('Report submitted successfully', 'success')
        window.location.href = `item-details.html?id=${encodeURIComponent(
          response.data.item._id
        )}`
      } catch (error) {
        UI.showFormMessage(message, error.message)
      } finally {
        UI.setBusy(submit, false)
      }
    })
  }

  // -------------------------------------------------------------------------
  // Item details
  // -------------------------------------------------------------------------

  function initItemDetails(container) {
    const claimSection = document.querySelector('[data-claim-section]')
    const claimForm = document.getElementById('claim-form')
    const id = new URLSearchParams(window.location.search).get('id')
    let current = null

    if (!id) {
      UI.emptyState(
        container,
        'No item selected',
        'Open an item from the lost or found listings.',
        '<a class="btn btn-primary" href="found-items.html">Browse found items</a>'
      )
      return
    }

    async function load() {
      container.innerHTML = '<p class="empty-state">Loading item details...</p>'

      try {
        const response = await API.items.get(id)
        current = response.data
        render(response.data)
      } catch (error) {
        UI.emptyState(
          container,
          'Item not available',
          error.message,
          '<a class="btn btn-primary" href="found-items.html">Browse found items</a>'
        )
        if (claimSection) claimSection.hidden = true
      }
    }

    function render(data) {
      const { item, claims, viewer, claimCount } = data
      const isOwner = Boolean(viewer && viewer.isOwner)
      const isAdmin = Boolean(viewer && viewer.isAdmin)
      const myClaim = viewer && viewer.myClaim

      const claimsHtml =
        claims && claims.length > 0
          ? `
            <section class="detail-section">
              <h3>Claims on this item (${claims.length})</h3>
              <div class="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Claimant</th>
                      <th>Status</th>
                      <th>Submitted</th>
                      ${isAdmin ? '<th>Explanation</th>' : ''}
                    </tr>
                  </thead>
                  <tbody>
                    ${claims
                      .map(
                        (claim) => `
                          <tr>
                            <td>${UI.escapeHtml(
                              claim.claimant ? claim.claimant.name : 'Unknown student'
                            )}</td>
                            <td>${UI.statusBadge(claim.status)}</td>
                            <td>${UI.formatDate(claim.createdAt)}</td>
                            ${
                              isAdmin
                                ? `<td>${UI.escapeHtml(claim.explanation || '')}</td>`
                                : ''
                            }
                          </tr>
                        `
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>
              ${
                isAdmin
                  ? '<p class="form-note">Review and decide these claims from the <a href="admin-dashboard.html">admin dashboard</a>.</p>'
                  : ''
              }
            </section>
          `
          : ''

      const ownerActions =
        isOwner && ['active', 'recovered'].includes(item.status)
          ? `
            <div class="info-box">
              <h3>Your report</h3>
              <p class="form-note">You can mark this report as recovered, or reopen it if it was found again.</p>
              <button class="btn btn-secondary" type="button" data-owner-status="${
                item.status === 'active' ? 'recovered' : 'active'
              }">
                ${item.status === 'active' ? 'Mark as recovered' : 'Reopen report'}
              </button>
            </div>
          `
          : ''

      let claimHint = ''

      if (item.status !== 'active') {
        claimHint = `<p class="form-note">This item is ${UI.escapeHtml(
          item.status
        )}, so new claims are closed.</p>`
      } else if (!viewer) {
        claimHint = `<p class="form-note"><a href="${UI.loginUrl()}">Log in</a> to claim this item.</p>`
      } else if (isOwner) {
        claimHint = '<p class="form-note">This is your own report, so you cannot claim it.</p>'
      } else if (myClaim) {
        claimHint = `<p class="form-note">You already submitted a claim that is ${UI.escapeHtml(
          myClaim.status
        )}. <a href="my-claims.html">Track it in My Claims</a>.</p>`
      } else if (item.type !== 'found') {
        claimHint = '<p class="form-note">Only found items can be claimed.</p>'
      }

      container.innerHTML = `
        <article class="detail">
          <header class="detail-header">
            <div class="badge-row">
              ${UI.typeBadge(item.type)}
              ${UI.statusBadge(item.status)}
              <span class="badge badge-category">${UI.escapeHtml(
                UI.categoryLabel(item.category)
              )}</span>
            </div>
            <h1 class="detail-title">${UI.escapeHtml(item.itemName)}</h1>
            <p class="page-lead">${UI.escapeHtml(item.description)}</p>
          </header>

          <dl class="detail-meta">
            <div><dt>Location</dt><dd>${UI.escapeHtml(item.location)}</dd></div>
            <div><dt>Date</dt><dd>${UI.formatDate(item.date)}</dd></div>
            <div><dt>Reported by</dt><dd>${UI.escapeHtml(
              item.reporter ? item.reporter.name : 'Unknown student'
            )}</dd></div>
            <div><dt>Claims</dt><dd>${claimCount}</dd></div>
          </dl>

          ${item.imageUrl ? `<img class="detail-image" src="${UI.escapeHtml(item.imageUrl)}" alt="Photo of ${UI.escapeHtml(item.itemName)}" onerror="this.remove()" />` : ''}

          ${claimsHtml}
          ${ownerActions}

          <div class="detail-footer">
            <a class="btn btn-secondary" href="${item.type === 'lost' ? 'lost-items.html' : 'found-items.html'}">Back to listings</a>
            ${claimHint}
          </div>
        </article>
      `

      container.querySelectorAll('[data-owner-status]').forEach((button) => {
        button.addEventListener('click', async () => {
          UI.setBusy(button, true, 'Saving...')
          try {
            await API.items.update(item._id, { status: button.dataset.ownerStatus })
            UI.toast('Report updated', 'success')
            await load()
          } catch (error) {
            UI.toast(error.message, 'error')
          } finally {
            UI.setBusy(button, false)
          }
        })
      })

      if (claimSection) {
        const canClaim = Boolean(viewer && viewer.canClaim)
        claimSection.hidden = !canClaim
        if (canClaim && claimForm) {
          claimForm.reset()
          UI.showFormMessage(claimForm.querySelector('[data-form-message]'), '')
        }
      }
    }

    if (claimForm) {
      claimForm.addEventListener('submit', async (event) => {
        event.preventDefault()
        if (!current) return

        const message = claimForm.querySelector('[data-form-message]')
        const submit = claimForm.querySelector('button[type="submit"]')
        const explanation = claimForm.explanation.value.trim()

        if (explanation.length < 10) {
          UI.showFormMessage(
            message,
            'Explain in at least 10 characters why the item belongs to you.'
          )
          return
        }

        UI.setBusy(submit, true, 'Submitting claim...')

        try {
          await API.claims.create({ itemId: current.item._id, explanation })
          UI.toast('Claim submitted for administrator review', 'success')
          await load()
        } catch (error) {
          UI.showFormMessage(message, error.message)
        } finally {
          UI.setBusy(submit, false)
        }
      })
    }

    load()
  }
})()
