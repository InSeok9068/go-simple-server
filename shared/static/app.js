const appFontFamilies = {
  pretendard:
    '"Pretendard Variable", Pretendard, "Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif',
  noto_sans_kr:
    '"Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif',
  nanum_square_round: '"NanumSquareRound", "Noto Sans KR", sans-serif',
  gowun_dodum: '"Gowun Dodum", "Noto Sans KR", sans-serif',
  gmarket_sans: '"GmarketSans", "Noto Sans KR", sans-serif',
  noto_serif_kr: '"Noto Serif KR", "AppleMyungjo", Batang, serif',
  gowun_batang: '"Gowun Batang", "Noto Serif KR", serif',
  hahmlet: '"Hahmlet", "Gowun Batang", serif',
}

const earlyAppearance = document.currentScript?.hasAttribute(
  "data-early-appearance",
)
const beerPaletteKey = "beerPalette:5.0.3"
let initialAppAppearance

function readAppAppearance() {
  const settings = { font: "pretendard", mode: "light", color: "#6200ee" }
  try {
    const font = localStorage.getItem("font")
    const mode = localStorage.getItem("theme")
    const color = localStorage.getItem("themeColor")
    if (Object.hasOwn(appFontFamilies, font)) settings.font = font
    if (mode === "light" || mode === "dark") settings.mode = mode
    if (/^#[0-9a-f]{6}$/i.test(color)) settings.color = color
  } catch {
    // 저장소 접근이 제한된 브라우저에서는 기본 모양을 사용합니다.
  }
  return settings
}

function applyAppFont(font) {
  const fontFamily = appFontFamilies[font] || appFontFamilies.pretendard
  const style = document.documentElement.style
  style.setProperty("--font-family", fontFamily)
  style.setProperty("--font", fontFamily)
}

function readBeerPalette(color) {
  try {
    const cached = JSON.parse(localStorage.getItem(beerPaletteKey))
    const isPalette = (value) =>
      typeof value === "string" &&
      /^(--[a-z0-9-]+:#[0-9a-f]{3,8};)+$/i.test(value)
    if (
      cached?.color === color &&
      isPalette(cached.light) &&
      isPalette(cached.dark)
    ) {
      return { light: cached.light, dark: cached.dark }
    }
  } catch {
    // 캐시를 읽을 수 없으면 팔레트를 다시 계산합니다.
  }
}

function applyBeerColor(color) {
  const ui = window.ui
  if (typeof ui !== "function") return
  if (!earlyAppearance) return ui("theme", color)

  const cached = readBeerPalette(color)
  if (cached) return ui("theme", cached)

  return Promise.resolve(ui("theme", color)).then((palette) => {
    if (!palette?.light || !palette.dark) return
    try {
      localStorage.setItem(
        beerPaletteKey,
        JSON.stringify({ color, ...palette }),
      )
    } catch {
      // 팔레트를 저장할 수 없어도 현재 화면에는 적용됩니다.
    }
  })
}

function applyBeerMode(mode) {
  if (earlyAppearance) document.documentElement.style.colorScheme = mode
  if (typeof window.ui === "function") {
    window.ui("mode", mode)
  } else if (earlyAppearance) {
    document.body.classList.toggle("dark", mode === "dark")
    document.body.classList.toggle("light", mode === "light")
  }
}

function initializeAppAppearance() {
  return applyBeerColor(initialAppAppearance.color)
}

if (earlyAppearance) {
  initialAppAppearance = readAppAppearance()
  applyAppFont(initialAppAppearance.font)
  applyBeerMode(initialAppAppearance.mode)
  const palette = readBeerPalette(initialAppAppearance.color)
  if (palette) document.body.style.cssText = palette[initialAppAppearance.mode]
}

document.addEventListener("alpine:init", () => {
  Alpine.store("auth", {
    isAuthed: false,
    user: null,

    login(user) {
      this.isAuthed = true
      this.user = user
      try {
        localStorage.setItem("authUser", JSON.stringify(user))
      } catch (e) {
        console.error("localStorage save error", e)
      }
    },
    logout() {
      this.isAuthed = false
      this.user = null
      try {
        localStorage.removeItem("authUser")
      } catch {
        // 저장소 접근 실패는 인증 상태에 영향을 주지 않습니다.
      }
    },
  })

  try {
    const saved = localStorage.getItem("authUser")
    if (saved) Alpine.store("auth").login(JSON.parse(saved))
  } catch {
    Alpine.store("auth").logout()
  }

  Alpine.store("notification", {
    permission: window.Notification?.permission === "granted",
  })

  Alpine.store("snackbar", {
    visible: false,
    message: "",
    type: "primary",
    queue: [],
    isShowing: false,
    hideTimer: null,
    show(msg, type = "primary", ms = 3000) {
      const duration = typeof ms === "number" && ms >= 0 ? Math.floor(ms) : 3000

      return new Promise((resolve) => {
        this.queue.push({
          message: msg,
          type,
          duration,
          resolve,
        })
        this.processQueue()
      })
    },
    async processQueue() {
      if (this.isShowing) {
        return
      }
      this.isShowing = true

      while (this.queue.length > 0) {
        const next = this.queue.shift()

        this.message = next.message
        this.type = next.type
        this.visible = true

        await new Promise((resolve) => {
          this.hideTimer = setTimeout(resolve, next.duration)
        })

        this.visible = false
        this.hideTimer = null
        next.resolve()

        await new Promise((resolve) => {
          setTimeout(resolve, 120)
        })
      }

      this.isShowing = false
    },
    info(msg, ms) {
      return this.show(msg, "primary", ms)
    },
    error(msg, ms) {
      return this.show(msg, "error", ms)
    },
  })

  const appearance = initialAppAppearance || readAppAppearance()
  Alpine.store("font", {
    value: appearance.font,
    init() {
      if (!initialAppAppearance) applyAppFont(this.value)
    },
    set(font) {
      this.value = font
      applyAppFont(font)
      try {
        localStorage.setItem("font", font)
      } catch (e) {
        console.error("localStorage save error", e)
      }
    },
  })

  Alpine.store("theme", {
    value: appearance.mode,
    color: appearance.color,
    init() {
      if (!initialAppAppearance) {
        applyBeerMode(this.value)
        applyBeerColor(this.color)
      }
      this.applyFlatpickrTheme(this.value)
    },
    set(theme) {
      this.value = theme
      applyBeerMode(theme)
      try {
        localStorage.setItem("theme", theme)
      } catch (e) {
        console.error("localStorage save error", e)
      }
      this.applyFlatpickrTheme(theme)
    },
    setColor(color) {
      this.color = color
      applyBeerColor(color)
      try {
        localStorage.setItem("themeColor", color)
      } catch (e) {
        console.error("set color error", e)
      }
    },
    toggle() {
      this.set(this.value === "dark" ? "light" : "dark")
    },
    applyFlatpickrTheme(theme) {
      const id = "flatpickr-dark"
      if (earlyAppearance && !document.getElementById("calendar-picker")) return
      const link = document.getElementById(id)
      if (theme === "dark") {
        if (!link) {
          const tag = document.createElement("link")
          tag.id = id
          tag.rel = "stylesheet"
          tag.href = "/shared/static/lib/dark.css"
          document.head.appendChild(tag)
        }
      } else if (link) {
        link.remove()
      }
    },
  })
})

document.addEventListener("htmx:afterRequest", (event) => {
  const contentType = (
    event.detail.xhr.getResponseHeader("Content-Type") || ""
  ).toLowerCase()
  if (!contentType.includes("application/json")) {
    return
  }

  const responseData = event.detail.xhr.responseText
  if (responseData === "") {
    return
  }

  const isResponseError = event.detail.xhr.status >= 400
  if (isResponseError) {
    if (
      event.detail.xhr.status === 401 &&
      typeof window.isUnauthorizedHandled === "function" &&
      window.isUnauthorizedHandled()
    ) {
      return
    }

    const parsedResponse = JSON.parse(responseData)
    if (parsedResponse.message === undefined || parsedResponse.message === "") {
      return
    }
    showError(parsedResponse.message)
  }
})

document.addEventListener("htmx:configRequest", (event) => {
  const match = getCookie("_csrf")
  if (match) {
    event.detail.headers["X-CSRF-Token"] = match
  }
})

function showInfo(msg, ms) {
  return Alpine.store("snackbar").info(msg, ms)
}

function showError(msg, ms) {
  return Alpine.store("snackbar").error(msg, ms)
}

function showModal(querySelector, isScrollTop = false) {
  const modal = document.querySelector(querySelector)
  modal?.showModal()

  if (isScrollTop) {
    modal.scrollTo({ top: 0, behavior: "auto" })
  }
}

function closeModal(querySelector, isScrollTop = false) {
  const modal = document.querySelector(querySelector)
  modal?.close()

  if (isScrollTop) {
    modal.scrollTo({ top: 0, behavior: "auto" })
  }
}

function getCookie(name) {
  return (
    document.cookie
      .split("; ")
      .find((v) => v.startsWith(name + "="))
      ?.split("=")[1] || ""
  )
}
