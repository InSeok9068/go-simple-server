;(function () {
  const DIARY_INPUT = "[data-deario-diary-input]"
  const saveRequests = new WeakMap()
  let diaryRevision = 0
  let displayedDiaryDate
  let swipeNavigation

  const DATA_DOT_CLASS = "diary-data-dot"
  const AI_FEEDBACK_DIALOG = "#ai-feedback-dialog"
  const EMPTY_AI_FEEDBACK_HTML =
    '<div id="ai-feedback-markdown"></div><textarea name="ai-feedback" hidden></textarea>'

  const htmxAfterHandlers = {
    "ai-feedback:show": showAiFeedback,
    "ai-feedback:saved": onAiFeedbackSaved,
    "ai-feedback:deleted": onAiFeedbackDeleted,
    toast: showToastFromElement,
  }

  document.addEventListener("alpine:init", registerSaveStore)
  document.addEventListener("click", handleLogoutClick)

  document.addEventListener("click", handleDiaryDateClick)
  document.addEventListener("input", handleDiaryInput)
  document.addEventListener("htmx:beforeRequest", trackDiarySaveRequest)
  document.addEventListener("htmx:beforeRequest", preserveUnsavedDiary)
  document.addEventListener("htmx:beforeSwap", preserveUnsavedDiary)
  document.addEventListener("htmx:afterRequest", handleDiarySaveRequest)
  document.addEventListener("htmx:afterRequest", handleImageLoadFailure)
  document.addEventListener("htmx:afterOnLoad", handleHtmxAfterOnLoad)
  document.addEventListener("htmx:afterSwap", handleHtmxAfterSwap)
  document.addEventListener("htmx:afterSettle", handleDiaryDaySettled)
  document.addEventListener("DOMContentLoaded", () => {
    displayedDiaryDate =
      document.getElementById("diary-main")?.dataset.dearioDate
    initSwipeNavigation()
  })
  document.addEventListener("DOMContentLoaded", initDialogLoading)

  function registerSaveStore() {
    const indicators = {
      saved: ["check", "저장됨"],
      pending: ["sync", "저장 대기 중"],
      error: ["error", "저장 실패"],
    }
    Alpine.store("save", {
      status: "saved",
      get icon() {
        return indicators[this.status][0]
      },
      get label() {
        return indicators[this.status][1]
      },
    })
  }

  function handleLogoutClick(event) {
    const trigger = event.target.closest?.("[data-deario-logout]")
    if (!trigger) return

    event.preventDefault()
    if (typeof window.logoutUser === "function") {
      window.logoutUser()
    } else {
      showError(
        "로그아웃 기능을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.",
      )
    }
  }

  function handleDiaryDateClick(event) {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey
    )
      return
    const link = event.target.closest?.("[data-deario-date-link]")
    const target = document.getElementById("diary-main")
    if (!link || !target || !window.htmx) return

    event.preventDefault()
    htmx.ajax("GET", link.href, { source: link, target, swap: "outerHTML" })
  }

  function handleDiaryInput(event) {
    if (!event.target.matches?.(DIARY_INPUT)) return
    diaryRevision++
    setDiarySaveStatus("pending")
  }

  function trackDiarySaveRequest(event) {
    if (htmxSourceElement(event).matches?.(DIARY_INPUT)) {
      saveRequests.set(event.detail.xhr, diaryRevision)
    }
  }

  function handleDiarySaveRequest(event) {
    const { xhr } = event.detail
    const revision = saveRequests.get(xhr)
    if (revision === undefined || revision !== diaryRevision) return

    const saved =
      xhr.status === 204 &&
      isHtmxSuccessful(event) &&
      !xhr.getResponseHeader("HX-Redirect")
    setDiarySaveStatus(saved ? "saved" : "error")
  }

  function setDiarySaveStatus(status) {
    const store = window.Alpine?.store("save")
    if (store) store.status = status
  }

  function preserveUnsavedDiary(event) {
    if (event.detail.target?.id !== "diary-main") return
    const status = window.Alpine?.store("save")?.status
    if (!status || status === "saved") return
    event.preventDefault()
    showInfo(
      status === "error"
        ? "일기 저장에 실패했습니다."
        : "일기가 저장될 때까지 기다려 주세요.",
    )
  }

  const dialogObserver = new MutationObserver((changes) => {
    for (const { target: dialog } of changes) {
      if (!dialog.open) continue
      const loader = dialog.querySelector("[data-deario-initial-load]")
      if (loader) htmx.trigger(loader, "deario:dialog-open")
    }
  })

  function initDialogLoading() {
    dialogObserver.disconnect()
    for (const dialog of document.querySelectorAll(
      "dialog[data-deario-load-on-open]",
    )) {
      dialogObserver.observe(dialog, {
        attributes: true,
        attributeFilter: ["open"],
      })
    }
  }

  function handleImageLoadFailure(event) {
    const source = htmxSourceElement(event)
    if (
      !source.matches?.("#diary-image-content[data-deario-initial-load]") ||
      isHtmxSuccessful(event)
    )
      return

    source.querySelector("p").textContent =
      "이미지를 불러오지 못했습니다. 닫았다가 다시 열어 주세요."
  }

  function handleHtmxAfterOnLoad(event) {
    if (!isHtmxSuccessful(event)) return

    const actionEl = htmxActionElement(event, "dearioAfter")
    const action = actionEl?.dataset.dearioAfter
    const handler = htmxAfterHandlers[action]

    if (handler) {
      handler(actionEl, event)
    }
  }

  function handleDiaryDaySettled(event) {
    if (event.target.id !== "diary-main") return

    const date = event.target.dataset.dearioDate
    const dateChanged =
      displayedDiaryDate && date && date !== displayedDiaryDate
    displayedDiaryDate = date
    if (
      dateChanged &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      const chip = event.target.querySelector("[data-deario-date-chip]")
      chip?.animate?.(
        [
          { backgroundColor: "var(--primary-container)" },
          { backgroundColor: getComputedStyle(chip).backgroundColor },
        ],
        { duration: 320, easing: "ease-out" },
      )
    }

    diaryRevision++
    // HTMX가 교체된 요소의 속성을 반영한 뒤 Hammer의 터치 스타일을 설정합니다.
    initSwipeNavigation()
    initDialogLoading()
    for (const id of [
      "calendar-dialog",
      "diary-list-dialog",
      "search-dialog",
    ]) {
      if (document.getElementById(id)?.open) window.ui?.(`#${id}`)
    }
  }

  function handleHtmxAfterSwap(event) {
    const target = event.detail.target
    if (target?.id === "diary-main") return
    if (
      target?.id === "diary-image-content" ||
      target?.querySelector?.("#diary-image-content")
    ) {
      syncDiaryImageState()
      const content = document.getElementById("diary-image-content")
      if (!content || content.hasAttribute("data-deario-initial-load")) return
      const dialog = content.closest("dialog")
      for (const control of dialog.querySelectorAll(
        "[data-deario-image-preview], [data-deario-image-upload]",
      )) {
        control.disabled = false
      }
    }
  }

  function isHtmxSuccessful(event) {
    if (typeof event.detail.successful === "boolean") {
      return event.detail.successful
    }

    const status = event.detail.xhr?.status || 0
    return status >= 200 && status < 400
  }

  function htmxActionElement(event, datasetKey) {
    const elt = htmxSourceElement(event)
    if (!(elt instanceof Element)) return null

    if (elt.dataset?.[datasetKey]) {
      return elt
    }

    return elt.closest(`[data-${kebabCase(datasetKey)}]`)
  }

  function htmxSourceElement(event) {
    return event.detail.elt || event.detail.requestConfig?.elt || event.target
  }

  function kebabCase(value) {
    return value.replace(/[A-Z]/g, (ch) => `-${ch.toLowerCase()}`)
  }

  function showToastFromElement(el) {
    showInfo(el.dataset.dearioMessage || "저장되었습니다.")
  }

  function showAiFeedback() {
    const mdEl = document.getElementById("ai-feedback-markdown")
    if (mdEl && mdEl.textContent && window.marked) {
      mdEl.innerHTML = marked.parse(mdEl.textContent)
    }
    showModal(AI_FEEDBACK_DIALOG)
  }

  function onAiFeedbackSaved() {
    setAiFeedbackDataState(true)
    closeModal(AI_FEEDBACK_DIALOG)
    showInfo("저장 되었습니다.")
  }

  function onAiFeedbackDeleted() {
    setAiFeedbackDataState(false)
    resetAiFeedbackContent()
    closeModal(AI_FEEDBACK_DIALOG)
    showInfo("삭제되었습니다.")
  }

  function setAiFeedbackDataState(hasData) {
    setDiaryDataDot("#ai-feedback-action", hasData)

    const deleteAction = document.getElementById("ai-feedback-delete-action")
    if (deleteAction) {
      deleteAction.hidden = !hasData
    }
  }

  function resetAiFeedbackContent() {
    const content = document.getElementById("ai-feedback-content")
    if (!content) return

    content.innerHTML = EMPTY_AI_FEEDBACK_HTML
  }

  function syncDiaryImageState() {
    const content = document.getElementById("diary-image-content")
    if (!content) return

    setDiaryDataDot(
      "#diary-image-action",
      Boolean(content.querySelector("img")),
    )
  }

  function setDiaryDataDot(selector, hasData) {
    const action = document.querySelector(selector)
    if (!action) return

    action.classList.toggle(DATA_DOT_CLASS, hasData)
  }

  function initSwipeNavigation() {
    const mainEl = document.getElementById("diary-editor")
    if (!mainEl || !window.Hammer) return

    const prev = document.getElementById("prev-day")
    const next = document.getElementById("next-day")

    swipeNavigation?.destroy()
    swipeNavigation = new Hammer(mainEl)
    swipeNavigation
      .get("swipe")
      .set({ direction: Hammer.DIRECTION_HORIZONTAL, threshold: 60 })

    swipeNavigation.on("swipeleft", () => {
      next?.click()
    })

    swipeNavigation.on("swiperight", () => {
      prev?.click()
    })
  }
})()
