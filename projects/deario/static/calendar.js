;(function () {
  let calendar
  document.addEventListener("DOMContentLoaded", initCalendar)
  document.addEventListener("htmx:afterSwap", (event) => {
    if (!calendar || event.detail.target?.id !== "diary-main") return
    calendar.setDate(selectedDate())
    loadDiaryDates(calendar)
  })

  function initCalendar() {
    const el = document.getElementById("calendar-picker")
    if (!el) return

    calendar = flatpickr(el, {
      inline: true,
      dateFormat: "Ymd",
      appendTo: el,
      locale: "ko",
      defaultDate: selectedDate(),
      onChange: (_selectedDates, dateStr) => {
        if (!dateStr) return
        const target = document.getElementById("diary-main")
        const url = `/?date=${dateStr}`
        if (!target || !window.htmx) {
          location.href = url
          return
        }
        htmx.ajax("GET", url, { source: el, target, swap: "outerHTML" })
      },
      onMonthChange: (_selectedDates, _dateStr, instance) => {
        loadDiaryDates(instance)
      },
      onReady: (_selectedDates, _dateStr, instance) => {
        loadDiaryDates(instance)
      },
    })
  }

  function selectedDate() {
    return document.getElementById("diary-main")?.dataset.dearioDate || "today"
  }

  async function loadDiaryDates(instance) {
    const year = instance.currentYear
    const month = String(instance.currentMonth + 1).padStart(2, "0")

    try {
      const response = await fetch(`/diary/month?month=${year}${month}`)
      if (!response.ok) return
      const dates = await response.json()
      if (
        year === instance.currentYear &&
        month === String(instance.currentMonth + 1).padStart(2, "0")
      ) {
        highlightDates(instance, dates)
      }
    } catch (err) {
      console.error(err)
    }
  }

  function highlightDates(instance, dates) {
    const diaryDates = new Set(dates)

    instance.days.querySelectorAll(".flatpickr-day").forEach((dayEl) => {
      const date = dayEl.dateObj
      if (!date) return

      dayEl.classList.toggle("has-diary", diaryDates.has(formatDate(date)))
    })
  }

  function formatDate(date) {
    const year = date.getFullYear()
    const month = String(date.getMonth() + 1).padStart(2, "0")
    const day = String(date.getDate()).padStart(2, "0")
    return `${year}${month}${day}`
  }
})()
