// frontend/js/claims.js
// The student's "My Claims" page: list, filter, paginate, and cancel pending
// claims. Every row comes from the claims API.

(function () {
  const API = window.RefoundApi
  const UI = window.RefoundUI

  const PAGE_SIZE = 8

  document.addEventListener('DOMContentLoaded', () => {
    const list = document.querySelector('[data-claims-list]')
    if (!list) return

    const statusSelect = document.querySelector('[data-claim-status]')
    const summary = document.querySelector('[data-result-summary]')
    const pagination = document.querySelector('[data-pagination]')

    const params = new URLSearchParams(window.location.search)
    const state = {
      page: Number(params.get('page')) || 1,
      status: params.get('status') || '',
    }

    if (statusSelect) statusSelect.value = state.status

    function syncUrl() {
      const next = new URLSearchParams()
      if (state.status) next.set('status', state.status)
      if (state.page > 1) next.set('page', String(state.page))
      const query = next.toString()
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${query ? `?${query}` : ''}`
      )
    }

    function renderClaim(claim) {
      const item = claim.item
      const pending = claim.status === 'pending'

      return `
        <article class="claim-card">
          <div class="claim-header">
            <div>
              ${
                item
                  ? `<a class="claim-item-link" href="item-details.html?id=${encodeURIComponent(
                      item._id
                    )}">${UI.escapeHtml(item.itemName)}</a>`
                  : '<strong>Item removed</strong>'
              }
              <p class="item-meta">${
                item
                  ? `${UI.escapeHtml(UI.categoryLabel(item.category))} &middot; ${UI.escapeHtml(
                      item.location
                    )} &middot; reported ${UI.formatDate(item.date)}`
                  : 'This item is no longer available.'
              }</p>
            </div>
            ${UI.statusBadge(claim.status)}
          </div>
          <p class="claim-explanation">${UI.escapeHtml(claim.explanation)}</p>
          <div class="claim-footer">
            <span class="muted">Submitted ${UI.formatDateTime(claim.createdAt)}</span>
            ${
              pending
                ? `<button class="btn btn-secondary btn-sm" type="button" data-cancel-claim="${claim._id}">Cancel claim</button>`
                : ''
            }
          </div>
        </article>
      `
    }

    async function load(page) {
      state.page = Math.max(1, Number(page) || 1)
      syncUrl()
      list.innerHTML = '<p class="empty-state">Loading your claims...</p>'
      if (summary) summary.textContent = ''

      try {
        const response = await API.claims.mine({
          status: state.status || undefined,
          page: state.page,
          limit: PAGE_SIZE,
        })

        if (response.data.length === 0) {
          UI.emptyState(
            list,
            'No claims yet',
            state.status
              ? `You have no ${state.status} claims.`
              : 'When you claim a found item, it will appear here.',
            '<a class="btn btn-primary" href="found-items.html">Browse found items</a>'
          )
        } else {
          list.innerHTML = response.data.map(renderClaim).join('')
        }

        if (summary) {
          summary.textContent = `${response.pagination.totalItems} claim${
            response.pagination.totalItems === 1 ? '' : 's'
          }${state.status ? ` (${state.status})` : ''}`
        }

        UI.renderPagination(pagination, response.pagination, (nextPage) => load(nextPage))
      } catch (error) {
        list.innerHTML = `<p class="empty-state">${UI.escapeHtml(error.message)}</p>`
      }
    }

    list.addEventListener('click', async (event) => {
      const button = event.target.closest('[data-cancel-claim]')
      if (!button) return

      const confirmed = window.confirm(
        'Cancel this claim? The item will become available to other students again.'
      )
      if (!confirmed) return

      UI.setBusy(button, true, 'Cancelling...')
      try {
        await API.claims.cancel(button.dataset.cancelClaim)
        UI.toast('Claim cancelled', 'success')
        await load(state.page)
      } catch (error) {
        UI.toast(error.message, 'error')
        UI.setBusy(button, false)
      }
    })

    if (statusSelect) {
      statusSelect.addEventListener('change', () => {
        state.status = statusSelect.value
        load(1)
      })
    }

    load(state.page)
  })
})()
